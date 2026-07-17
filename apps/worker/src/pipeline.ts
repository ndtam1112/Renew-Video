import { createWriteStream } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline as streamPipeline } from 'node:stream/promises';
import { z } from 'zod';
import { env, settingsStore, defaultRuntimeSettings, type RuntimeSettings } from '@studio/config';
import { GeminiProvider, type AIProvider } from '@studio/ai';
import { ffmpeg } from '@studio/ffmpeg';
import { OmniVoiceAdapter, type TtsProvider } from '@studio/tts';
import { LocalSpeechRecognizer, type SpeechRecognizer } from '@studio/speech';
import { buildSubtitleTrack, distributeWordTiming } from '@studio/subtitle';
import {
  alignSubtitleTrackToScenes,
  buildAuthoritativeTimeline,
  createTimelineRenderProfile,
  narrationItemSchema,
  narrationMetadataSchema,
  parseAiJson,
  renderTimelineItemSchema,
  sceneAnalysisSchema,
  sceneBoundarySchema,
  sceneScriptItemSchema,
  scriptBlueprintSchema,
  storyboardItemSchema,
  subtitleTrackSchema,
  transcriptResultSchema,
  type AuthoritativeTimeline,
  type NarrationItemContract,
  type NarrationMetadataContract,
  type PipelineArtifactKind,
  type RenderTimelineItemContract,
  type SceneAnalysisContract,
  type SceneBoundaryContract,
  type SceneScriptItemContract,
  type ScriptBlueprintContract,
  type StoryboardItemContract,
  type SubtitleCueContract,
  type SubtitleTrackContract,
  type TranscriptResultContract,
  type VideoMetadataContract,
  validateTimelineAssets,
  videoMetadataSchema,
  PipelineError,
} from '@studio/shared';
import {
  analyzeScene,
  detectSceneVision,
  detectScenes,
  extractAudioTrack,
  extractKeyframes,
  extractMetadata,
  normalizeVideo,
} from '@studio/video-analysis';
import { renderComposition } from '@studio/renderer';

export type SourceType = 'youtube' | 'direct' | 'upload';

export interface AccumulatedPayload {
  projectId: string;
  videoId?: string | null;
  sourceType?: SourceType;
  sourceUrl?: string;
  sourcePath?: string;
  normalizedPath?: string;
  metadata?: VideoMetadataContract;
  sceneBoundaries?: SceneBoundaryContract[];
  framePaths?: string[];
  transcript?: TranscriptResultContract;
  transcriptAudioPath?: string;
  sceneAnalyses?: SceneAnalysisContract[];
  scriptBlueprint?: ScriptBlueprintContract;
  subtitleTrack?: SubtitleTrackContract;
  narrationMetadata?: NarrationMetadataContract;
  authoritativeTimeline?: AuthoritativeTimeline;
  voiceAudioPath?: string;
  renderOutputPath?: string;
}

export interface PipelineRuntime {
  aiProvider: AIProvider;
  speechRecognizer: SpeechRecognizer;
  ttsProvider: TtsProvider;
  loadSettings: () => Promise<RuntimeSettings>;
}

const scriptBlueprintAiSchema = z.object({
  highLevelSummary: z.string(),
  storyboard: z.array(storyboardItemSchema),
  sceneScript: z.array(sceneScriptItemSchema),
  narration: z.array(narrationItemSchema),
  renderTimeline: z.array(renderTimelineItemSchema),
  outputJson: z.record(z.string(), z.unknown()),
});

const scriptBlueprintResponseSchema = {
  type: 'object',
  properties: {
    highLevelSummary: { type: 'string' },
    storyboard: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sceneId: { type: 'string' },
          title: { type: 'string' },
          visualBeat: { type: 'string' },
          audioBeat: { type: 'string' },
        },
        required: ['sceneId', 'title', 'visualBeat', 'audioBeat'],
      },
    },
    sceneScript: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sceneId: { type: 'string' },
          narration: { type: 'string' },
          recreationPrompt: { type: 'string' },
          videoPrompt: { type: 'string' },
          imagePrompt: { type: 'string' },
        },
        required: ['sceneId', 'narration', 'recreationPrompt', 'videoPrompt', 'imagePrompt'],
      },
    },
    narration: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sceneId: { type: 'string' },
          text: { type: 'string' },
          startMs: { type: 'number' },
          endMs: { type: 'number' },
        },
        required: ['sceneId', 'text', 'startMs', 'endMs'],
      },
    },
    renderTimeline: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sceneId: { type: 'string' },
          startMs: { type: 'number' },
          endMs: { type: 'number' },
          transition: { type: 'string' },
        },
        required: ['sceneId', 'startMs', 'endMs', 'transition'],
      },
    },
    outputJson: { type: 'object' },
  },
  required: ['highLevelSummary', 'storyboard', 'sceneScript', 'narration', 'renderTimeline', 'outputJson'],
} as const;

const defaultRuntime: PipelineRuntime = {
  aiProvider: new GeminiProvider(),
  speechRecognizer: new LocalSpeechRecognizer(),
  ttsProvider: new OmniVoiceAdapter(),
  loadSettings: () => settingsStore.load().catch(() => defaultRuntimeSettings()),
};

function requireVideoId(payload: AccumulatedPayload): string {
  if (!payload.videoId) {
    throw new PipelineError('videoId is required for the pipeline stage.');
  }
  return payload.videoId;
}

function inferSourceExtension(source: string): string {
  try {
    const url = new URL(source);
    const ext = path.extname(url.pathname);
    return ext || '.mp4';
  } catch {
    return path.extname(source) || '.mp4';
  }
}

function resolvePipelinePaths(payload: AccumulatedPayload): {
  sourcePath: string;
  normalizedPath: string;
  transcriptAudioPath: string;
  frameDir: string;
  voiceAudioPath: string;
  renderIntermediatePath: string;
  finalRenderPath: string;
} {
  const videoId = requireVideoId(payload);
  const downloadDir = path.join(env.DOWNLOAD_DIR, payload.projectId, videoId);
  const tempDir = path.join(env.TEMP_DIR, payload.projectId, videoId);
  const renderDir = path.join(env.REMOTION_OUTDIR, payload.projectId, videoId);
  const outputDir = path.join(env.OUTPUT_DIR, payload.projectId, videoId);
  const extension = inferSourceExtension(payload.sourceUrl ?? payload.sourcePath ?? 'source.mp4');

  return {
    sourcePath: path.join(downloadDir, `source${extension}`),
    normalizedPath: path.join(tempDir, 'normalized.mp4'),
    transcriptAudioPath: path.join(tempDir, 'transcript.wav'),
    frameDir: path.join(tempDir, 'frames'),
    voiceAudioPath: path.join(tempDir, 'voice.wav'),
    renderIntermediatePath: path.join(renderDir, 'remotion.mp4'),
    finalRenderPath: path.join(outputDir, 'final.mp4'),
  };
}

async function ensurePipelineDirectories(payload: AccumulatedPayload): Promise<void> {
  const paths = resolvePipelinePaths(payload);
  await mkdir(path.dirname(paths.sourcePath), { recursive: true });
  await mkdir(path.dirname(paths.normalizedPath), { recursive: true });
  await mkdir(paths.frameDir, { recursive: true });
  await mkdir(path.dirname(paths.renderIntermediatePath), { recursive: true });
  await mkdir(path.dirname(paths.finalRenderPath), { recursive: true });
}

async function spawnProcess(command: string, args: string[], cwd?: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(stderr || `Command failed with code ${code ?? -1}`));
    });
  });
}

async function downloadDirectUrl(url: string, destinationPath: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new PipelineError(`Failed to download direct video URL (${response.status}).`);
  }

  const fileStream = createWriteStream(destinationPath);
  await streamPipeline(Readable.fromWeb(response.body as never), fileStream);
}

async function downloadYouTubeUrl(url: string, destinationPath: string): Promise<void> {
  await spawnProcess('yt-dlp', ['-f', 'mp4/bestvideo+bestaudio/best', '-o', destinationPath, url]);
}

async function copyLocalSource(sourcePath: string, destinationPath: string): Promise<void> {
  await copyFile(sourcePath, destinationPath);
}

function buildSubtitleTrackFromTranscript(transcript: TranscriptResultContract): SubtitleTrackContract {
  const cues: SubtitleCueContract[] = transcript.segments.map((segment, index) => ({
    index: index + 1,
    startMs: segment.startMs,
    endMs: segment.endMs,
    text: segment.text,
    words: segment.words.length > 0 ? segment.words : distributeWordTiming(segment.text, segment.startMs, segment.endMs),
  }));

  return subtitleTrackSchema.parse(buildSubtitleTrack(cues));
}

function requireSceneCoverage<T extends { sceneId: string }>(
  label: string,
  items: T[],
  expectedSceneIds: string[],
): void {
  const actualSceneIds = items.map((item) => item.sceneId);
  const missing = expectedSceneIds.filter((sceneId) => !actualSceneIds.includes(sceneId));
  const unexpected = actualSceneIds.filter((sceneId) => !expectedSceneIds.includes(sceneId));

  if (items.length !== expectedSceneIds.length || missing.length > 0 || unexpected.length > 0) {
    throw new PipelineError(`${label} must map one-to-one with analyzed scenes.`);
  }
}

function validateScriptBlueprintAlignment(
  blueprint: {
    storyboard: StoryboardItemContract[];
    sceneScript: SceneScriptItemContract[];
    narration: NarrationItemContract[];
    renderTimeline: RenderTimelineItemContract[];
  },
  sceneAnalyses: SceneAnalysisContract[],
): void {
  const expectedSceneIds = sceneAnalyses.map((scene) => scene.sceneId);
  requireSceneCoverage('Storyboard', blueprint.storyboard, expectedSceneIds);
  requireSceneCoverage('Scene script', blueprint.sceneScript, expectedSceneIds);
  requireSceneCoverage('Narration', blueprint.narration, expectedSceneIds);
  requireSceneCoverage('Render timeline', blueprint.renderTimeline, expectedSceneIds);
}

function resolveTranscriptForScene(
  transcript: TranscriptResultContract | undefined,
  boundary: SceneBoundaryContract,
): string | undefined {
  if (!transcript) {
    return undefined;
  }

  const scopedText = transcript.segments
    .filter((segment) => segment.endMs > boundary.startMs && segment.startMs < boundary.endMs)
    .map((segment) => segment.text)
    .join(' ')
    .trim();

  return scopedText || transcript.text;
}

function createNarrationMetadata(
  blueprint: ScriptBlueprintContract,
  voiceAudioPath: string | null,
): NarrationMetadataContract {
  return narrationMetadataSchema.parse({
    engine: 'omnivoice',
    voiceRef: env.OMNIVOICE_REFERENCE_VOICE || null,
    audioPath: voiceAudioPath,
    segments: blueprint.narration,
  });
}

function updateTimelineNarrationAudio(
  timeline: AuthoritativeTimeline,
  voiceAudioPath: string,
): AuthoritativeTimeline {
  return {
    ...timeline,
    narration: narrationMetadataSchema.parse({
      ...timeline.narration,
      audioPath: voiceAudioPath,
    }),
  };
}

export function createPipelineRuntime(overrides: Partial<PipelineRuntime> = {}): PipelineRuntime {
  return {
    ...defaultRuntime,
    ...overrides,
    loadSettings: overrides.loadSettings ?? defaultRuntime.loadSettings,
  };
}

export async function importSourceVideo(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  void runtime;
  if (!payload.sourceType || !payload.sourceUrl) {
    throw new PipelineError('Source type and source URL are required for import.');
  }

  await ensurePipelineDirectories(payload);
  const paths = resolvePipelinePaths(payload);

  if (payload.sourceType === 'youtube') {
    await downloadYouTubeUrl(payload.sourceUrl, paths.sourcePath);
  } else if (payload.sourceType === 'direct') {
    await downloadDirectUrl(payload.sourceUrl, paths.sourcePath);
  } else {
    await copyLocalSource(payload.sourceUrl, paths.sourcePath);
  }

  return { ...payload, sourcePath: paths.sourcePath };
}

export async function normalizeImportedVideo(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  void runtime;
  if (!payload.sourcePath) {
    throw new PipelineError('sourcePath is required before normalization.');
  }

  await ensurePipelineDirectories(payload);
  const paths = resolvePipelinePaths(payload);
  await normalizeVideo(payload.sourcePath, paths.normalizedPath);
  return { ...payload, normalizedPath: paths.normalizedPath };
}

export async function extractVideoMetadata(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  void runtime;
  const videoPath = payload.normalizedPath ?? payload.sourcePath;
  if (!videoPath) {
    throw new PipelineError('video path is required before metadata extraction.');
  }

  const metadata = videoMetadataSchema.parse(await extractMetadata(videoPath));
  return { ...payload, metadata };
}

export async function detectVideoScenes(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  void runtime;
  const videoPath = payload.normalizedPath ?? payload.sourcePath;
  if (!videoPath) {
    throw new PipelineError('video path is required before scene detection.');
  }

  const sceneBoundaries = z.array(sceneBoundarySchema).parse(await detectScenes(videoPath));
  return { ...payload, sceneBoundaries };
}

export async function extractSceneFrames(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  void runtime;
  const videoPath = payload.normalizedPath ?? payload.sourcePath;
  if (!videoPath || !payload.sceneBoundaries) {
    throw new PipelineError('scene boundaries and video path are required before frame extraction.');
  }

  await ensurePipelineDirectories(payload);
  const paths = resolvePipelinePaths(payload);
  const framePaths = await extractKeyframes({
    outputDir: paths.frameDir,
    sceneBoundaries: payload.sceneBoundaries,
    sourceVideoPath: videoPath,
  });

  return { ...payload, framePaths };
}

export async function transcribeSpeech(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  const videoPath = payload.normalizedPath ?? payload.sourcePath;
  if (!videoPath) {
    throw new PipelineError('video path is required before speech transcription.');
  }

  await ensurePipelineDirectories(payload);
  const paths = resolvePipelinePaths(payload);
  await extractAudioTrack(videoPath, paths.transcriptAudioPath);
  const transcript = transcriptResultSchema.parse(await runtime.speechRecognizer.transcribe(paths.transcriptAudioPath));
  return { ...payload, transcript, transcriptAudioPath: paths.transcriptAudioPath };
}

export async function analyzeScenes(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  if (!payload.metadata || !payload.sceneBoundaries) {
    throw new PipelineError('metadata and scene boundaries are required before scene analysis.');
  }

  const videoPath = payload.normalizedPath ?? payload.sourcePath;
  if (!videoPath) {
    throw new PipelineError('video path is required before scene analysis.');
  }

  const analyses: SceneAnalysisContract[] = [];
  for (const boundary of payload.sceneBoundaries) {
    const keyframePath = payload.framePaths?.[boundary.index] ?? null;
    const vision = await detectSceneVision({
      videoPath,
      keyframePath,
      startMs: boundary.startMs,
      endMs: boundary.endMs,
      provider: runtime.aiProvider,
    });

    const analysis = sceneAnalysisSchema.parse(await analyzeScene({
      videoPath,
      sceneId: `${payload.projectId}-${boundary.index}`,
      startMs: boundary.startMs,
      endMs: boundary.endMs,
      metadata: payload.metadata,
      keyframePath,
      transcript: resolveTranscriptForScene(payload.transcript, boundary),
      ocrText: vision.ocrText,
      objectSummary: vision.objects.join(', '),
      faceDetection: vision.faceDetection,
      motionSummary: vision.motionSummary,
    }, runtime.aiProvider));

    analyses.push(analysis);
  }

  return { ...payload, sceneAnalyses: analyses };
}

export async function buildScript(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  if (!payload.sceneAnalyses || payload.sceneAnalyses.length === 0) {
    throw new PipelineError('scene analyses are required before script generation.');
  }

  if (!payload.transcript) {
    throw new PipelineError('transcript is required before script generation.');
  }

  const prompt = [
    'Create a structured recreation script for a video.',
    'Return strict JSON with fields: highLevelSummary, storyboard, sceneScript, narration, renderTimeline, outputJson.',
    'Storyboard entries must include sceneId, title, visualBeat, audioBeat.',
    'Scene script entries must include sceneId, narration, recreationPrompt, videoPrompt, imagePrompt.',
    'Narration entries must include sceneId, text, startMs, endMs.',
    'Render timeline entries must include sceneId, startMs, endMs, transition.',
    `Scene analyses: ${JSON.stringify(payload.sceneAnalyses)}`,
    `Transcript: ${JSON.stringify(payload.transcript)}`,
    'Return valid JSON only. Do not wrap the response in markdown fences.',
  ].join('\n');

  const raw = await runtime.aiProvider.generateText({
    systemPrompt: 'You are a meticulous video script director.',
    prompt,
    json: true,
    maxTokens: 4096,
    responseSchema: scriptBlueprintResponseSchema,
  });

  const aiBlueprint = parseAiJson(raw, scriptBlueprintAiSchema, `Script blueprint for ${payload.projectId}`);
  const subtitles = buildSubtitleTrackFromTranscript(payload.transcript);
  validateScriptBlueprintAlignment(aiBlueprint, payload.sceneAnalyses);

  const scriptBlueprint = scriptBlueprintSchema.parse({
    ...aiBlueprint,
    subtitles,
  });

  return {
    ...payload,
    scriptBlueprint,
  };
}

export async function buildSubtitles(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  void runtime;
  if (!payload.transcript) {
    throw new PipelineError('transcript is required before subtitle generation.');
  }

  const subtitleTrack = buildSubtitleTrackFromTranscript(payload.transcript);
  return { ...payload, subtitleTrack };
}

export async function buildTimelineContract(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  if (!payload.videoId || !payload.sceneAnalyses || !payload.scriptBlueprint || !payload.subtitleTrack || !payload.transcript || !payload.transcriptAudioPath || !payload.metadata) {
    throw new PipelineError('scene analyses, script blueprint, subtitle track, transcript, transcript audio, metadata, and videoId are required before timeline construction.');
  }

  const sourcePath = payload.normalizedPath ?? payload.sourcePath;
  if (!sourcePath) {
    throw new PipelineError('video path is required before timeline construction.');
  }

  if (!payload.framePaths || payload.framePaths.length === 0) {
    throw new PipelineError('frame paths are required before timeline construction.');
  }

  const settings = await runtime.loadSettings();
  const renderProfile = createTimelineRenderProfile(settings, env.REMOTION_COMPOSITION_ID);
  const narrationMetadata = createNarrationMetadata(payload.scriptBlueprint, payload.voiceAudioPath ?? null);
  const subtitleTrack = alignSubtitleTrackToScenes(
    subtitleTrackSchema.parse(payload.subtitleTrack),
    payload.scriptBlueprint.renderTimeline,
  );

  const authoritativeTimeline = buildAuthoritativeTimeline({
    projectId: payload.projectId,
    videoId: payload.videoId,
    sourcePath,
    normalizedPath: payload.normalizedPath ?? null,
    transcriptAudioPath: payload.transcriptAudioPath,
    metadata: payload.metadata,
    transcript: payload.transcript,
    subtitles: subtitleTrack,
    renderProfile,
    narration: narrationMetadata,
    sceneAnalyses: payload.sceneAnalyses,
    renderTimeline: payload.scriptBlueprint.renderTimeline,
    framePaths: payload.framePaths,
  });

  validateTimelineAssets(authoritativeTimeline);

  return {
    ...payload,
    subtitleTrack,
    narrationMetadata,
    authoritativeTimeline,
  };
}

export async function synthesizeVoice(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  if (!payload.authoritativeTimeline) {
    throw new PipelineError('authoritative timeline is required before voice synthesis.');
  }

  await ensurePipelineDirectories(payload);
  const paths = resolvePipelinePaths(payload);
  const text = payload.authoritativeTimeline.narration.segments.map((segment) => segment.text).join(' ').trim();
  if (!text) {
    throw new PipelineError('Narration text is empty; voice synthesis cannot continue.');
  }

  const synthesis = await runtime.ttsProvider.synthesize({
    text,
    voiceRef: payload.authoritativeTimeline.narration.voiceRef,
  });

  await writeFile(paths.voiceAudioPath, synthesis.audioBuffer);
  const authoritativeTimeline = updateTimelineNarrationAudio(payload.authoritativeTimeline, paths.voiceAudioPath);
  validateTimelineAssets(authoritativeTimeline);

  return {
    ...payload,
    voiceAudioPath: paths.voiceAudioPath,
    narrationMetadata: authoritativeTimeline.narration,
    authoritativeTimeline,
  };
}

export async function renderVideo(
  payload: AccumulatedPayload,
  runtime: PipelineRuntime = defaultRuntime,
): Promise<AccumulatedPayload> {
  void runtime;
  if (!payload.authoritativeTimeline) {
    throw new PipelineError('authoritative timeline is required before rendering.');
  }

  validateTimelineAssets(payload.authoritativeTimeline, { requireVoiceAudio: true });
  await ensurePipelineDirectories(payload);
  const paths = resolvePipelinePaths(payload);

  await renderComposition({
    bundleLocation: env.REMOTION_BUNDLE_LOCATION,
    compositionId: env.REMOTION_COMPOSITION_ID,
    serveUrl: env.REMOTION_SERVE_URL,
    outputLocation: paths.renderIntermediatePath,
    codec: 'h264',
    inputProps: {
      timeline: payload.authoritativeTimeline,
    },
    fps: payload.authoritativeTimeline.renderProfile.fps,
    width: payload.authoritativeTimeline.renderProfile.width,
    height: payload.authoritativeTimeline.renderProfile.height,
  });

  await ffmpeg.compress(paths.renderIntermediatePath, paths.finalRenderPath, {
    crf: 20,
    preset: 'medium',
  });

  return { ...payload, renderOutputPath: paths.finalRenderPath };
}

export function artifactPayloadForStage(
  stage: PipelineArtifactKind,
  payload: AccumulatedPayload,
): Record<string, unknown> {
  switch (stage) {
    case 'transcript':
      return {
        transcriptAudioPath: payload.transcriptAudioPath ?? null,
        transcript: payload.transcript ?? null,
      };
    case 'scene-analysis':
      return {
        sceneAnalyses: payload.sceneAnalyses ?? [],
      };
    case 'script-blueprint':
      return {
        scriptBlueprint: payload.scriptBlueprint ?? null,
      };
    case 'subtitle-track':
      return {
        subtitleTrack: payload.subtitleTrack ?? null,
      };
    case 'narration-metadata':
      return {
        narrationMetadata: payload.narrationMetadata ?? null,
      };
    case 'timeline':
      return {
        authoritativeTimeline: payload.authoritativeTimeline ?? null,
      };
    default:
      return {};
  }
}
