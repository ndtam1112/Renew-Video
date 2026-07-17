import { mkdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import type { AIProvider } from '@studio/ai';
import { ffmpeg } from '@studio/ffmpeg';
import {
  parseAiJson,
  sceneAnalysisSchema,
  type SceneAnalysis,
  type SceneBoundary,
  type ScenePromptBundle,
  type SceneVisionAnalysis,
  type VideoMetadata,
} from '@studio/shared';
import {
  detectFacesFromImage,
  detectObjectsFromImage,
  extractOcrTextFromImage,
  fallbackSceneMotionSummary,
  summarizeMotionFromScene,
} from './vision.js';

export interface AnalyzeSceneInput {
  videoPath: string;
  sceneId: string;
  startMs: number;
  endMs: number;
  metadata: VideoMetadata;
  keyframePath?: string | null;
  transcript?: string | undefined;
  ocrText?: string;
  objectSummary?: string;
  faceDetection?: {
    count: number;
    summary: string;
    boundingBoxes: Array<{
      x: number;
      y: number;
      width: number;
      height: number;
    }>;
  };
  motionSummary?: string;
  faceSummary?: string;
}

export interface ExtractKeyframesOptions {
  outputDir: string;
  sceneBoundaries: SceneBoundary[];
  sourceVideoPath: string;
}

const sceneAnalysisResponseSchema = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    detailedDescription: { type: 'string' },
    camera: {
      type: 'object',
      properties: {
        shot: { type: 'string' },
        movement: { type: 'string' },
        lens: { type: 'string' },
        lighting: { type: 'string' },
      },
      required: ['shot', 'movement', 'lens', 'lighting'],
    },
    environment: {
      type: 'object',
      properties: {
        setting: { type: 'string' },
        weather: { type: 'string' },
      },
      required: ['setting', 'weather'],
    },
    characters: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          age: { type: 'string' },
          gender: { type: 'string' },
          emotion: { type: 'string' },
          pose: { type: 'string' },
          clothing: { type: 'string' },
        },
      },
    },
    objects: { type: 'array', items: { type: 'string' } },
    actions: { type: 'array', items: { type: 'string' } },
    speech: { type: 'string' },
    subtitle: { type: 'string' },
    backgroundMusic: { type: 'string' },
    soundEffects: { type: 'array', items: { type: 'string' } },
    transition: { type: 'string' },
    prompts: {
      type: 'object',
      properties: {
        recreationPrompt: { type: 'string' },
        videoPrompt: { type: 'string' },
        imagePrompt: { type: 'string' },
        voiceScript: { type: 'string' },
      },
      required: ['recreationPrompt', 'videoPrompt', 'imagePrompt', 'voiceScript'],
    },
  },
  required: ['summary', 'detailedDescription', 'camera', 'environment', 'characters', 'objects', 'actions', 'speech', 'subtitle', 'backgroundMusic', 'soundEffects', 'transition', 'prompts'],
} as const;

function spawnPython(code: string, args: string[]): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn('python', ['-c', code, ...args], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', reject);
    child.on('close', (exitCode) => {
      if (exitCode === 0) {
        resolve({ stdout, stderr, exitCode: 0 });
        return;
      }
      reject(new Error(stderr || `Python process failed with exit code ${exitCode ?? -1}`));
    });
  });
}

export async function extractMetadata(videoPath: string): Promise<VideoMetadata> {
  return ffmpeg.readMetadata(videoPath);
}

export async function detectScenes(videoPath: string): Promise<SceneBoundary[]> {
  const python = String.raw`
import json
import sys

path = sys.argv[1]
try:
    from scenedetect import detect, open_video
    from scenedetect.detectors import ContentDetector
    video = open_video(path)
    scenes = detect(video, ContentDetector())
    out = []
    for index, (start, end) in enumerate(scenes):
        out.append({
            "index": index,
            "startMs": int(start.get_seconds() * 1000),
            "endMs": int(end.get_seconds() * 1000),
            "confidence": 1.0
        })
    print(json.dumps(out))
except Exception:
    sys.exit(1)
`;

  try {
    const result = await spawnPython(python, [videoPath]);
    return JSON.parse(result.stdout) as SceneBoundary[];
  } catch {
    const metadata = await extractMetadata(videoPath);
    const approxSceneLength = Math.max(5_000, Math.min(30_000, Math.floor(metadata.durationMs / 10) || 10_000));
    const scenes: SceneBoundary[] = [];
    let cursor = 0;
    let index = 0;
    while (cursor < metadata.durationMs) {
      const endMs = Math.min(metadata.durationMs, cursor + approxSceneLength);
      scenes.push({ index, startMs: cursor, endMs, confidence: 0.5 });
      cursor = endMs;
      index += 1;
    }
    return scenes;
  }
}

export async function extractKeyframes({ outputDir, sceneBoundaries, sourceVideoPath }: ExtractKeyframesOptions): Promise<string[]> {
  await mkdir(outputDir, { recursive: true });

  const frames: string[] = [];
  for (const scene of sceneBoundaries) {
    const framePath = `${outputDir}/scene_${String(scene.index).padStart(4, '0')}.jpg`;
    const timestampSeconds = Math.max(scene.startMs, scene.endMs - 500) / 1000;
    await ffmpeg.render(
      sourceVideoPath,
      framePath,
      ['-ss', String(timestampSeconds), '-vframes', '1', '-q:v', '2', '-f', 'image2']
    );
    frames.push(framePath);
  }
  return frames;
}

export async function extractAudioTrack(videoPath: string, outputPath: string): Promise<void> {
  await ffmpeg.extractAudio(videoPath, outputPath, 'pcm_s16le');
}

export async function normalizeVideo(inputPath: string, outputPath: string): Promise<void> {
  await ffmpeg.normalize(inputPath, outputPath);
}

export async function analyzeScene(
  input: AnalyzeSceneInput,
  provider: AIProvider,
): Promise<SceneAnalysis> {
  const frameBase64 = input.keyframePath ? await readFile(input.keyframePath, { encoding: 'base64' }) : '';
  const prompt = [
    'Analyze this video scene for recreation.',
    `Scene ID: ${input.sceneId}`,
    `Start: ${input.startMs}ms`,
    `End: ${input.endMs}ms`,
    `Duration: ${input.endMs - input.startMs}ms`,
    `Video metadata: ${JSON.stringify(input.metadata)}`,
    input.transcript ? `Transcript: ${input.transcript}` : '',
    input.ocrText ? `OCR: ${input.ocrText}` : '',
    input.objectSummary ? `Objects: ${input.objectSummary}` : '',
    input.motionSummary ? `Motion: ${input.motionSummary}` : '',
    input.faceSummary ? `Faces: ${input.faceSummary}` : '',
    'Return strict JSON with fields: summary, detailedDescription, camera, environment, characters, objects, actions, speech, subtitle, backgroundMusic, soundEffects, transition, prompts.',
    'Prompts must include recreationPrompt, videoPrompt, imagePrompt, voiceScript.',
  ]
    .filter(Boolean)
    .join('\n');

  const raw = frameBase64
    ? await provider.analyzeImage({
        systemPrompt: 'You are a meticulous local video analysis engine.',
        prompt,
        imageBase64: frameBase64,
        json: true,
        responseSchema: sceneAnalysisResponseSchema,
      })
    : await provider.generateText({
        systemPrompt: 'You are a meticulous local video analysis engine.',
        prompt,
        json: true,
        responseSchema: sceneAnalysisResponseSchema,
      });

  const parsed = parseAiJson(
    raw,
    sceneAnalysisSchema.omit({
      sceneId: true,
      startMs: true,
      endMs: true,
      durationMs: true,
    }),
    `Scene analysis for ${input.sceneId}`,
  );
  const ocrText = input.ocrText ?? '';
  const detectedObjects = input.objectSummary
    ? input.objectSummary.split(',').map((item) => item.trim()).filter(Boolean)
    : parsed.objects;
  const faceSummary = input.faceSummary ?? input.faceDetection?.summary ?? 'No face summary available';
  const faceDetection = input.faceDetection
    ? input.faceDetection
    : {
        count: faceSummary.toLowerCase().includes('no face') ? 0 : 1,
        summary: faceSummary,
        boundingBoxes: [],
      };
  const motionSummary = input.motionSummary ?? await fallbackSceneMotionSummary(input.videoPath);
  return {
    sceneId: input.sceneId,
    startMs: input.startMs,
    endMs: input.endMs,
    durationMs: input.endMs - input.startMs,
    summary: parsed.summary,
    detailedDescription: parsed.detailedDescription,
    camera: parsed.camera,
    environment: parsed.environment,
    characters: parsed.characters,
    objects: parsed.objects,
    actions: parsed.actions,
    speech: parsed.speech,
    subtitle: parsed.subtitle,
    backgroundMusic: parsed.backgroundMusic,
    soundEffects: parsed.soundEffects,
    transition: parsed.transition,
    prompts: parsed.prompts,
    vision: {
      ocrText,
      objects: detectedObjects,
      faces: [faceDetection],
      motionSummary,
    },
  };
}

export function buildScenePromptBundle(scene: SceneAnalysis): ScenePromptBundle {
  return scene.prompts;
}

export async function motionSummaryFromVideo(videoPath: string): Promise<string> {
  return fallbackSceneMotionSummary(videoPath);
}

export async function detectSceneVision(input: {
  videoPath: string;
  keyframePath?: string | null;
  startMs: number;
  endMs: number;
  provider: AIProvider;
}): Promise<{
  ocrText: string;
  objects: string[];
  faceDetection: SceneVisionAnalysis['faces'][number];
  motionSummary: string;
}> {
  const [ocrText, objects, faceDetection, motionSummary] = await Promise.all([
    input.keyframePath ? extractOcrTextFromImage(input.keyframePath) : Promise.resolve(''),
    input.keyframePath ? detectObjectsFromImage(input.keyframePath, input.provider) : Promise.resolve([]),
    input.keyframePath ? detectFacesFromImage(input.keyframePath) : Promise.resolve({ count: 0, summary: 'Face detection unavailable', boundingBoxes: [] }),
    summarizeMotionFromScene(input.videoPath, input.startMs, input.endMs).catch(async () => fallbackSceneMotionSummary(input.videoPath)),
  ]);

  return {
    ocrText,
    objects,
    faceDetection,
    motionSummary,
  };
}
