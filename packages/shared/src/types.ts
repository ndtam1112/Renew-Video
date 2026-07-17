import { z } from 'zod';

export const sourceTypeSchema = z.enum(['youtube', 'direct', 'upload']);
export type SourceType = z.infer<typeof sourceTypeSchema>;

export const projectStatusSchema = z.enum([
  'draft',
  'queued',
  'processing',
  'analyzing',
  'rendering',
  'complete',
  'failed',
]);
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

export const jobTypeSchema = z.enum([
  'pipeline',
  'download',
  'normalize',
  'metadata',
  'scenes',
  'frames',
  'analysis',
  'speech',
  'script',
  'subtitle',
  'timeline',
  'voice',
  'render',
  'finalize',
]);
export type JobType = z.infer<typeof jobTypeSchema>;

export const jobStatusSchema = z.enum([
  'queued',
  'active',
  'succeeded',
  'failed',
  'delayed',
  'canceled',
]);
export type JobStatus = z.infer<typeof jobStatusSchema>;

export interface ProjectRecord {
  id: string;
  name: string;
  sourceType: SourceType;
  sourceUrl: string | null;
  status: ProjectStatus;
  settings: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface VideoRecord {
  id: string;
  projectId: string;
  sourceUri: string;
  localPath: string | null;
  normalizedPath: string | null;
  metadata: Record<string, unknown>;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
}

export interface JobRecord {
  id: string;
  projectId: string;
  videoId: string | null;
  type: JobType;
  status: JobStatus;
  progress: number;
  attempts: number;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FrameRecord {
  id: string;
  videoId: string;
  sceneId: string | null;
  frameIndex: number;
  timestampMs: number;
  path: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface SceneRecord {
  id: string;
  videoId: string;
  sceneIndex: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  summary: string;
  detailedDescription: string;
  camera: Record<string, unknown>;
  characters: Record<string, unknown>;
  speech: Record<string, unknown>;
  prompts: Record<string, unknown>;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AnalysisRecord {
  id: string;
  sceneId: string | null;
  videoId: string;
  provider: string;
  model: string;
  kind: string;
  output: Record<string, unknown>;
  createdAt: string;
}

export interface ScriptRecord {
  id: string;
  projectId: string;
  videoId: string | null;
  highLevelSummary: string;
  storyboard: Record<string, unknown>;
  sceneScript: Record<string, unknown>;
  narration: Record<string, unknown>;
  subtitles: Record<string, unknown>;
  renderTimeline: Record<string, unknown>;
  outputJson: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceRecord {
  id: string;
  projectId: string;
  videoId: string | null;
  engine: string;
  voiceRef: string | null;
  settings: Record<string, unknown>;
  waveformPath: string | null;
  scriptJson: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface RenderRecord {
  id: string;
  projectId: string;
  videoId: string | null;
  composition: string;
  outputPath: string;
  resolution: string;
  fps: number;
  bitrate: string;
  status: ProjectStatus;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AssetRecord {
  id: string;
  ownerType: string;
  ownerId: string;
  kind: string;
  path: string;
  mimeType: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface PipelineArtifactRecord {
  id: string;
  projectId: string;
  videoId: string;
  kind: 'transcript' | 'scene-analysis' | 'script-blueprint' | 'subtitle-track' | 'narration-metadata' | 'timeline';
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface LogRecord {
  id: string;
  scope: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  context: Record<string, unknown>;
  createdAt: string;
}

export interface SubtitleWord {
  word: string;
  startMs: number;
  endMs: number;
}

export interface SubtitleCue {
  index: number;
  startMs: number;
  endMs: number;
  text: string;
  words?: SubtitleWord[] | undefined;
}

export interface SubtitleTrack {
  cues: SubtitleCue[];
  srt: string;
  vtt: string;
  ass: string;
}

export interface ScenePromptBundle {
  recreationPrompt: string;
  videoPrompt: string;
  imagePrompt: string;
  voiceScript: string;
}

export interface SceneVisionAnalysis {
  ocrText: string;
  objects: string[];
  faces: Array<{
    count: number;
    summary: string;
    boundingBoxes: Array<{
      x: number;
      y: number;
      width: number;
      height: number;
    }>;
  }>;
  motionSummary: string;
}

export interface StoryboardItem {
  sceneId: string;
  title: string;
  visualBeat: string;
  audioBeat: string;
}

export interface SceneScriptItem {
  sceneId: string;
  narration: string;
  recreationPrompt: string;
  videoPrompt: string;
  imagePrompt: string;
}

export interface NarrationItem {
  sceneId: string;
  text: string;
  startMs: number;
  endMs: number;
}

export interface RenderTimelineItem {
  sceneId: string;
  startMs: number;
  endMs: number;
  transition: string;
}

export interface SceneAnalysis {
  sceneId: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  summary: string;
  detailedDescription: string;
  camera: {
    shot: string;
    movement: string;
    lens: string;
    lighting: string;
  };
  environment: {
    setting: string;
    weather: string;
  };
  characters: Array<{
    name?: string | undefined;
    age?: string | undefined;
    gender?: string | undefined;
    emotion?: string | undefined;
    pose?: string | undefined;
    clothing?: string | undefined;
  }>;
  objects: string[];
  actions: string[];
  speech: string;
  subtitle: string;
  backgroundMusic: string;
  soundEffects: string[];
  transition: string;
  prompts: ScenePromptBundle;
  vision?: SceneVisionAnalysis;
}

export interface VideoMetadata {
  durationMs: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  bitrate: number | null;
  audioCodec: string | null;
  audioChannels: number | null;
  audioSampleRate: number | null;
  format: string;
  sizeBytes: number | null;
}

export interface SceneBoundary {
  index: number;
  startMs: number;
  endMs: number;
  confidence: number;
}

export interface TimelineScene {
  id: string;
  recordId: string | null;
  sceneIndex: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  summary: string;
  detailedDescription: string;
  transition: string;
  framePath: string | null;
  analysis: SceneAnalysis | null;
  subtitles: SubtitleCue[];
}

export interface ScriptBlueprint {
  highLevelSummary: string;
  storyboard: StoryboardItem[];
  sceneScript: SceneScriptItem[];
  narration: NarrationItem[];
  subtitles: SubtitleTrack;
  renderTimeline: RenderTimelineItem[];
  outputJson: Record<string, unknown>;
}
