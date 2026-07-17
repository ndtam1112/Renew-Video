import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AIProvider } from '@studio/ai';
import type { SpeechRecognizer } from '@studio/speech';
import type { TtsProvider } from '@studio/tts';

vi.mock('@studio/renderer', () => ({
  renderComposition: vi.fn(async ({ outputLocation }: { outputLocation: string }) => {
    await mkdir(path.dirname(outputLocation), { recursive: true });
    await writeFile(outputLocation, 'rendered-video');
    return { outputLocation };
  }),
}));

vi.mock('@studio/ffmpeg', () => ({
  ffmpeg: {
    compress: vi.fn(async (inputPath: string, outputPath: string) => {
      await mkdir(path.dirname(outputPath), { recursive: true });
      const body = await readFile(inputPath);
      await writeFile(outputPath, body);
    }),
  },
}));

import {
  buildScript,
  buildSubtitles,
  buildTimelineContract,
  createPipelineRuntime,
  renderVideo,
  synthesizeVoice,
  type AccumulatedPayload,
} from './pipeline.js';

const fixedSettings = {
  aiModel: 'gemini-test',
  whisperModel: 'small',
  resolution: '1080p' as const,
  fps: 30,
  bitrate: '12M',
  voiceEngine: 'omnivoice',
  subtitleStyle: 'bold-gradient',
  outputFormat: 'mp4' as const,
};

function createAnalysis(sceneId: string, startMs: number, endMs: number) {
  return {
    sceneId,
    startMs,
    endMs,
    durationMs: endMs - startMs,
    summary: `Summary ${sceneId}`,
    detailedDescription: `Description ${sceneId}`,
    camera: { shot: 'wide', movement: 'static', lens: '35mm', lighting: 'daylight' },
    environment: { setting: 'studio', weather: 'clear' },
    characters: [],
    objects: ['camera'],
    actions: ['pan'],
    speech: `speech ${sceneId}`,
    subtitle: `subtitle ${sceneId}`,
    backgroundMusic: 'none',
    soundEffects: [],
    transition: 'cut',
    prompts: {
      recreationPrompt: `Recreate ${sceneId}`,
      videoPrompt: `Video ${sceneId}`,
      imagePrompt: `Image ${sceneId}`,
      voiceScript: `Narration ${sceneId}`,
    },
    vision: {
      ocrText: '',
      objects: ['camera'],
      faces: [],
      motionSummary: 'Low motion',
    },
  };
}

describe('pipeline contract flow', () => {
  let tempDir: string;
  let runtime: ReturnType<typeof createPipelineRuntime>;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'renew-video-'));

    const validBlueprint = JSON.stringify({
      highLevelSummary: 'Summary',
      storyboard: [
        { sceneId: 'scene-1', title: 'One', visualBeat: 'Beat one', audioBeat: 'Audio one' },
        { sceneId: 'scene-2', title: 'Two', visualBeat: 'Beat two', audioBeat: 'Audio two' },
      ],
      sceneScript: [
        { sceneId: 'scene-1', narration: 'Narration scene-1', recreationPrompt: 'R1', videoPrompt: 'V1', imagePrompt: 'I1' },
        { sceneId: 'scene-2', narration: 'Narration scene-2', recreationPrompt: 'R2', videoPrompt: 'V2', imagePrompt: 'I2' },
      ],
      narration: [
        { sceneId: 'scene-1', text: 'Narration scene-1', startMs: 0, endMs: 1000 },
        { sceneId: 'scene-2', text: 'Narration scene-2', startMs: 1000, endMs: 2000 },
      ],
      renderTimeline: [
        { sceneId: 'scene-1', startMs: 0, endMs: 1000, transition: 'cut' },
        { sceneId: 'scene-2', startMs: 1000, endMs: 2000, transition: 'cut' },
      ],
      outputJson: {},
    });

    const aiProvider: AIProvider = {
      name: 'test-ai',
      model: 'test-model',
      capabilities: { vision: true, structuredJson: true },
      generateText: vi.fn(async () => validBlueprint),
      analyzeImage: vi.fn(async () => '{"objects":["camera"]}'),
    };

    const speechRecognizer: SpeechRecognizer = {
      transcribe: vi.fn(async () => ({
        language: 'en',
        text: 'Hello world',
        engine: 'faster-whisper' as const,
        segments: [
          { id: 0, startMs: 0, endMs: 1000, text: 'Hello', words: [{ word: 'Hello', startMs: 0, endMs: 1000 }] },
          { id: 1, startMs: 1000, endMs: 2000, text: 'World', words: [{ word: 'World', startMs: 1000, endMs: 2000 }] },
        ],
      })),
      healthCheck: vi.fn(async () => true),
    };

    const ttsProvider: TtsProvider = {
      name: 'test-tts',
      synthesize: vi.fn(async () => ({
        audioBuffer: Buffer.from('voice-audio'),
        sampleRate: 24_000,
        mimeType: 'audio/wav',
        provider: 'test-tts',
      })),
      healthCheck: vi.fn(async () => true),
    };

    runtime = createPipelineRuntime({
      aiProvider,
      speechRecognizer,
      ttsProvider,
      loadSettings: async () => fixedSettings,
    });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  async function createBasePayload(): Promise<AccumulatedPayload> {
    const sourcePath = path.join(tempDir, 'source.mp4');
    const transcriptAudioPath = path.join(tempDir, 'transcript.wav');
    const frameOne = path.join(tempDir, 'frame-1.jpg');
    const frameTwo = path.join(tempDir, 'frame-2.jpg');

    await writeFile(sourcePath, 'source-video');
    await writeFile(transcriptAudioPath, 'transcript-audio');
    await writeFile(frameOne, 'frame-one');
    await writeFile(frameTwo, 'frame-two');

    return {
      projectId: 'project-1',
      videoId: 'video-1',
      sourceType: 'upload',
      sourceUrl: sourcePath,
      sourcePath,
      transcriptAudioPath,
      metadata: {
        durationMs: 2000,
        width: 1920,
        height: 1080,
        fps: 30,
        codec: 'h264',
        bitrate: 12_000_000,
        audioCodec: 'aac',
        audioChannels: 2,
        audioSampleRate: 48_000,
        format: 'mp4',
        sizeBytes: 1,
      },
      transcript: {
        language: 'en',
        text: 'Hello world',
        engine: 'faster-whisper',
        segments: [
          { id: 0, startMs: 0, endMs: 1000, text: 'Hello', words: [{ word: 'Hello', startMs: 0, endMs: 1000 }] },
          { id: 1, startMs: 1000, endMs: 2000, text: 'World', words: [{ word: 'World', startMs: 1000, endMs: 2000 }] },
        ],
      },
      sceneBoundaries: [
        { index: 0, startMs: 0, endMs: 1000, confidence: 1 },
        { index: 1, startMs: 1000, endMs: 2000, confidence: 1 },
      ],
      framePaths: [frameOne, frameTwo],
      sceneAnalyses: [
        createAnalysis('scene-1', 0, 1000),
        createAnalysis('scene-2', 1000, 2000),
      ],
    };
  }

  it('fails fast on invalid AI blueprint output', async () => {
    const invalidRuntime = createPipelineRuntime({
      ...runtime,
      aiProvider: {
        ...runtime.aiProvider,
        generateText: vi.fn(async () => 'not-json'),
      },
    });

    await expect(buildScript(await createBasePayload(), invalidRuntime)).rejects.toThrow(/invalid JSON/i);
  });

  it('builds the same timeline contract on repeated runs', async () => {
    const basePayload = await createBasePayload();
    const withScript = await buildScript(basePayload, runtime);
    const withSubtitles = await buildSubtitles(withScript, runtime);
    const first = await buildTimelineContract(withSubtitles, runtime);
    const second = await buildTimelineContract(withSubtitles, runtime);

    expect(second.authoritativeTimeline).toEqual(first.authoritativeTimeline);
  });

  it('runs a mocked smoke path from script through render', async () => {
    const basePayload = await createBasePayload();
    const withScript = await buildScript(basePayload, runtime);
    const withSubtitles = await buildSubtitles(withScript, runtime);
    const withTimeline = await buildTimelineContract(withSubtitles, runtime);
    const withVoice = await synthesizeVoice(withTimeline, runtime);
    const withRender = await renderVideo(withVoice, runtime);

    expect(withRender.authoritativeTimeline?.narration.audioPath).toBeTruthy();
    expect(withRender.renderOutputPath).toBeTruthy();
    expect(existsSync(withRender.renderOutputPath as string)).toBe(true);
  });
});
