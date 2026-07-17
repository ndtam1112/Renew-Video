export const QUEUE_NAMES = {
  pipeline: 'pipeline',
  download: 'download',
  normalize: 'normalize',
  metadata: 'metadata',
  scenes: 'scenes',
  frames: 'frames',
  analysis: 'analysis',
  speech: 'speech',
  script: 'script',
  subtitle: 'subtitle',
  timeline: 'timeline',
  voice: 'voice',
  render: 'render',
  finalize: 'finalize',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export interface PipelineJobPayload {
  projectId: string;
  videoId?: string | null;
  sourceType?: 'youtube' | 'direct' | 'upload';
  sourceUrl?: string;
  sourcePath?: string;
  normalizedPath?: string;
  metadata?: Record<string, unknown>;
  sceneBoundaries?: Array<{ index: number; startMs: number; endMs: number; confidence?: number }>;
  framePaths?: string[];
  transcript?: {
    language: string;
    text: string;
    segments: Array<{
      id: number;
      startMs: number;
      endMs: number;
      text: string;
      words: Array<{
        word: string;
        startMs: number;
        endMs: number;
        probability?: number | undefined;
      }>;
    }>;
    engine: string;
  };
  sceneAnalyses?: Array<Record<string, unknown>>;
  subtitleTrack?: Record<string, unknown>;
  transcriptAudioPath?: string;
  narrationMetadata?: Record<string, unknown>;
  authoritativeTimeline?: Record<string, unknown>;
  voiceAudioPath?: string;
  renderOutputPath?: string;
}

export interface DownloadJobPayload extends PipelineJobPayload {
  sourceUrl: string;
  sourceType: 'youtube' | 'direct' | 'upload';
}

export interface RenderJobPayload extends PipelineJobPayload {
  sceneIds: string[];
}
