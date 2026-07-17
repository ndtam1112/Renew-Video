import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PipelineError } from './errors.js';

const nonEmptyString = z.string().trim().min(1);
const nullableNonEmptyString = nonEmptyString.nullable();

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export const transcriptWordSchema = z.object({
  word: nonEmptyString,
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  probability: z.number().min(0).max(1).optional(),
}).superRefine((word, context) => {
  if (word.endMs < word.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Transcript word endMs must be greater than or equal to startMs.',
      path: ['endMs'],
    });
  }
});
export type TranscriptWordContract = z.infer<typeof transcriptWordSchema>;

export const transcriptSegmentSchema = z.object({
  id: z.number().int().nonnegative(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  text: z.string(),
  words: z.array(transcriptWordSchema),
}).superRefine((segment, context) => {
  if (segment.endMs <= segment.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Transcript segment endMs must be greater than startMs.',
      path: ['endMs'],
    });
  }

  for (const [index, word] of segment.words.entries()) {
    if (word.startMs < segment.startMs || word.endMs > segment.endMs) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Transcript word must stay inside its parent segment bounds.',
        path: ['words', index],
      });
    }
  }
});
export type TranscriptSegmentContract = z.infer<typeof transcriptSegmentSchema>;

export const transcriptResultSchema = z.object({
  language: z.string().trim().min(1),
  text: z.string(),
  segments: z.array(transcriptSegmentSchema),
  engine: z.string().trim().min(1),
}).superRefine((transcript, context) => {
  let previousEnd = -1;

  for (const [index, segment] of transcript.segments.entries()) {
    if (segment.startMs < previousEnd) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Transcript segments must be ordered without overlap.',
        path: ['segments', index, 'startMs'],
      });
    }
    previousEnd = segment.endMs;
  }
});
export type TranscriptResultContract = z.infer<typeof transcriptResultSchema>;

export const subtitleWordSchema = z.object({
  word: nonEmptyString,
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
}).superRefine((word, context) => {
  if (word.endMs < word.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Subtitle word endMs must be greater than or equal to startMs.',
      path: ['endMs'],
    });
  }
});
export type SubtitleWordContract = z.infer<typeof subtitleWordSchema>;

export const subtitleCueSchema = z.object({
  index: z.number().int().positive(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  text: z.string(),
  words: z.array(subtitleWordSchema).optional(),
}).superRefine((cue, context) => {
  if (cue.endMs <= cue.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Subtitle cue endMs must be greater than startMs.',
      path: ['endMs'],
    });
  }

  for (const [index, word] of (cue.words ?? []).entries()) {
    if (word.startMs < cue.startMs || word.endMs > cue.endMs) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Subtitle word must stay inside its cue bounds.',
        path: ['words', index],
      });
    }
  }
});
export type SubtitleCueContract = z.infer<typeof subtitleCueSchema>;

export const subtitleTrackSchema = z.object({
  cues: z.array(subtitleCueSchema),
  srt: z.string(),
  vtt: z.string(),
  ass: z.string(),
}).superRefine((track, context) => {
  let previousEnd = -1;
  let previousIndex = 0;

  for (const [index, cue] of track.cues.entries()) {
    if (cue.index <= previousIndex) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Subtitle cue indexes must increase strictly.',
        path: ['cues', index, 'index'],
      });
    }

    if (cue.startMs < previousEnd) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Subtitle cues must be ordered without overlap.',
        path: ['cues', index, 'startMs'],
      });
    }

    previousEnd = cue.endMs;
    previousIndex = cue.index;
  }
});
export type SubtitleTrackContract = z.infer<typeof subtitleTrackSchema>;

export const scenePromptBundleSchema = z.object({
  recreationPrompt: z.string(),
  videoPrompt: z.string(),
  imagePrompt: z.string(),
  voiceScript: z.string(),
});
export type ScenePromptBundleContract = z.infer<typeof scenePromptBundleSchema>;

export const sceneVisionAnalysisSchema = z.object({
  ocrText: z.string(),
  objects: z.array(z.string()),
  faces: z.array(z.object({
    count: z.number().int().nonnegative(),
    summary: z.string(),
    boundingBoxes: z.array(z.object({
      x: z.number().finite(),
      y: z.number().finite(),
      width: z.number().finite(),
      height: z.number().finite(),
    })),
  })),
  motionSummary: z.string(),
});
export type SceneVisionAnalysisContract = z.infer<typeof sceneVisionAnalysisSchema>;

export const sceneAnalysisSchema = z.object({
  sceneId: nonEmptyString,
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  summary: z.string(),
  detailedDescription: z.string(),
  camera: z.object({
    shot: z.string(),
    movement: z.string(),
    lens: z.string(),
    lighting: z.string(),
  }),
  environment: z.object({
    setting: z.string(),
    weather: z.string(),
  }),
  characters: z.array(z.object({
    name: z.string().optional(),
    age: z.string().optional(),
    gender: z.string().optional(),
    emotion: z.string().optional(),
    pose: z.string().optional(),
    clothing: z.string().optional(),
  })),
  objects: z.array(z.string()),
  actions: z.array(z.string()),
  speech: z.string(),
  subtitle: z.string(),
  backgroundMusic: z.string(),
  soundEffects: z.array(z.string()),
  transition: z.string(),
  prompts: scenePromptBundleSchema,
  vision: sceneVisionAnalysisSchema.optional(),
}).superRefine((analysis, context) => {
  if (analysis.endMs <= analysis.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Scene analysis endMs must be greater than startMs.',
      path: ['endMs'],
    });
  }

  if (analysis.durationMs !== analysis.endMs - analysis.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Scene analysis durationMs must equal endMs - startMs.',
      path: ['durationMs'],
    });
  }
});
export type SceneAnalysisContract = z.infer<typeof sceneAnalysisSchema>;

export const storyboardItemSchema = z.object({
  sceneId: nonEmptyString,
  title: z.string(),
  visualBeat: z.string(),
  audioBeat: z.string(),
});
export type StoryboardItemContract = z.infer<typeof storyboardItemSchema>;

export const sceneScriptItemSchema = z.object({
  sceneId: nonEmptyString,
  narration: z.string(),
  recreationPrompt: z.string(),
  videoPrompt: z.string(),
  imagePrompt: z.string(),
});
export type SceneScriptItemContract = z.infer<typeof sceneScriptItemSchema>;

export const narrationItemSchema = z.object({
  sceneId: nonEmptyString,
  text: z.string(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
}).superRefine((item, context) => {
  if (item.endMs <= item.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Narration endMs must be greater than startMs.',
      path: ['endMs'],
    });
  }
});
export type NarrationItemContract = z.infer<typeof narrationItemSchema>;

export const renderTimelineItemSchema = z.object({
  sceneId: nonEmptyString,
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  transition: z.string(),
}).superRefine((item, context) => {
  if (item.endMs <= item.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Render timeline endMs must be greater than startMs.',
      path: ['endMs'],
    });
  }
});
export type RenderTimelineItemContract = z.infer<typeof renderTimelineItemSchema>;

export const scriptBlueprintSchema = z.object({
  highLevelSummary: z.string(),
  storyboard: z.array(storyboardItemSchema),
  sceneScript: z.array(sceneScriptItemSchema),
  narration: z.array(narrationItemSchema),
  subtitles: subtitleTrackSchema,
  renderTimeline: z.array(renderTimelineItemSchema),
  outputJson: z.record(z.string(), z.unknown()),
});
export type ScriptBlueprintContract = z.infer<typeof scriptBlueprintSchema>;

export const videoMetadataSchema = z.object({
  durationMs: z.number().int().nonnegative(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  fps: z.number().positive(),
  codec: z.string(),
  bitrate: z.number().int().nullable(),
  audioCodec: z.string().nullable(),
  audioChannels: z.number().int().nullable(),
  audioSampleRate: z.number().int().nullable(),
  format: z.string(),
  sizeBytes: z.number().int().nullable(),
});
export type VideoMetadataContract = z.infer<typeof videoMetadataSchema>;

export const sceneBoundarySchema = z.object({
  index: z.number().int().nonnegative(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  confidence: z.number().min(0).max(1),
}).superRefine((boundary, context) => {
  if (boundary.endMs <= boundary.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Scene boundary endMs must be greater than startMs.',
      path: ['endMs'],
    });
  }
});
export type SceneBoundaryContract = z.infer<typeof sceneBoundarySchema>;

export const timelineRenderProfileSchema = z.object({
  resolution: z.enum(['1080p', '1440p', '4k']),
  fps: z.number().int().positive(),
  bitrate: nonEmptyString,
  outputFormat: z.enum(['mp4', 'mov', 'webm']),
  compositionId: nonEmptyString,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type TimelineRenderProfileContract = z.infer<typeof timelineRenderProfileSchema>;

export interface TimelineRenderSettingsInput {
  resolution: '1080p' | '1440p' | '4k';
  fps: number;
  bitrate: string;
  outputFormat: 'mp4' | 'mov' | 'webm';
}

export const narrationMetadataSchema = z.object({
  engine: nonEmptyString,
  voiceRef: nullableNonEmptyString,
  audioPath: nullableNonEmptyString,
  segments: z.array(narrationItemSchema),
});
export type NarrationMetadataContract = z.infer<typeof narrationMetadataSchema>;

export const authoritativeTimelineSceneSchema = z.object({
  sceneId: nonEmptyString,
  sceneRecordId: nullableNonEmptyString,
  sceneIndex: z.number().int().nonnegative(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  summary: z.string(),
  detailedDescription: z.string(),
  transition: z.string(),
  framePath: nonEmptyString,
  analysis: sceneAnalysisSchema,
  narration: narrationItemSchema,
  subtitles: z.array(subtitleCueSchema),
}).superRefine((scene, context) => {
  if (scene.endMs <= scene.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Timeline scene endMs must be greater than startMs.',
      path: ['endMs'],
    });
  }

  if (scene.durationMs !== scene.endMs - scene.startMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Timeline scene durationMs must equal endMs - startMs.',
      path: ['durationMs'],
    });
  }

  if (scene.analysis.sceneId !== scene.sceneId) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Timeline scene analysis sceneId must match the sceneId.',
      path: ['analysis', 'sceneId'],
    });
  }

  if (scene.narration.sceneId !== scene.sceneId) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Timeline scene narration sceneId must match the sceneId.',
      path: ['narration', 'sceneId'],
    });
  }
});
export type AuthoritativeTimelineScene = z.infer<typeof authoritativeTimelineSceneSchema>;

export const authoritativeTimelineSchema = z.object({
  projectId: nonEmptyString,
  videoId: nonEmptyString,
  sourcePath: nonEmptyString,
  normalizedPath: nullableNonEmptyString,
  transcriptAudioPath: nonEmptyString,
  metadata: videoMetadataSchema,
  transcript: transcriptResultSchema,
  subtitles: subtitleTrackSchema,
  renderProfile: timelineRenderProfileSchema,
  narration: narrationMetadataSchema,
  scenes: z.array(authoritativeTimelineSceneSchema).min(1),
}).superRefine((timeline, context) => {
  let previousEnd = -1;
  const lastSceneEnd = timeline.scenes[timeline.scenes.length - 1]?.endMs ?? 0;

  for (const [index, scene] of timeline.scenes.entries()) {
    if (scene.startMs < previousEnd) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Timeline scenes must be ordered without overlap.',
        path: ['scenes', index, 'startMs'],
      });
    }

    if (scene.narration.startMs < scene.startMs || scene.narration.endMs > scene.endMs) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Scene narration must stay inside the scene bounds.',
        path: ['scenes', index, 'narration'],
      });
    }

    for (const [cueIndex, cue] of scene.subtitles.entries()) {
      if (cue.startMs < scene.startMs || cue.endMs > scene.endMs) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Scene subtitle cue must stay inside the scene bounds.',
          path: ['scenes', index, 'subtitles', cueIndex],
        });
      }
    }

    previousEnd = scene.endMs;
  }

  const timelineSceneIds = new Set(timeline.scenes.map((scene) => scene.sceneId));

  for (const [index, segment] of timeline.narration.segments.entries()) {
    const scene = timeline.scenes.find((candidate) => candidate.sceneId === segment.sceneId);
    if (!scene) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Every narration segment must map to a timeline scene.',
        path: ['narration', 'segments', index, 'sceneId'],
      });
      continue;
    }

    if (segment.startMs < scene.startMs || segment.endMs > scene.endMs) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Narration segment must stay inside its mapped timeline scene.',
        path: ['narration', 'segments', index],
      });
    }
  }

  for (const [index, cue] of timeline.subtitles.cues.entries()) {
    if (cue.endMs > lastSceneEnd || cue.startMs < 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Subtitle cue must stay inside the overall timeline bounds.',
        path: ['subtitles', 'cues', index],
      });
    }

    const contained = timeline.scenes.some((scene) => cue.startMs >= scene.startMs && cue.endMs <= scene.endMs);
    if (!contained) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Subtitle cue must map fully into a timeline scene.',
        path: ['subtitles', 'cues', index],
      });
    }
  }

  if (timeline.metadata.durationMs > 0 && lastSceneEnd > timeline.metadata.durationMs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Timeline scenes cannot exceed video metadata duration.',
      path: ['scenes'],
    });
  }

  if (timeline.narration.segments.length !== timeline.scenes.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Narration segments must align one-to-one with timeline scenes.',
      path: ['narration', 'segments'],
    });
  }

  if (timelineSceneIds.size !== timeline.scenes.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Timeline scene IDs must be unique.',
      path: ['scenes'],
    });
  }
});
export type AuthoritativeTimeline = z.infer<typeof authoritativeTimelineSchema>;

export const pipelineArtifactKindSchema = z.enum([
  'transcript',
  'scene-analysis',
  'script-blueprint',
  'subtitle-track',
  'narration-metadata',
  'timeline',
]);
export type PipelineArtifactKind = z.infer<typeof pipelineArtifactKindSchema>;

export function parseAiJson<T>(
  raw: string,
  schema: z.ZodType<T>,
  context: string,
): T {
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new PipelineError(`${context} returned invalid JSON: ${message}`);
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new PipelineError(`${context} failed schema validation: ${result.error.issues.map((issue) => issue.message).join('; ')}`);
  }

  return result.data;
}

function resolveRenderDimensions(settings: Pick<TimelineRenderSettingsInput, 'resolution'>): { width: number; height: number } {
  if (settings.resolution === '4k') {
    return { width: 3840, height: 2160 };
  }

  if (settings.resolution === '1440p') {
    return { width: 2560, height: 1440 };
  }

  return { width: 1920, height: 1080 };
}

export function createTimelineRenderProfile(
  settings: TimelineRenderSettingsInput,
  compositionId: string,
): TimelineRenderProfileContract {
  return timelineRenderProfileSchema.parse({
    ...settings,
    compositionId,
    ...resolveRenderDimensions(settings),
  });
}

export function alignSubtitleTrackToScenes(
  track: SubtitleTrackContract,
  scenes: Array<Pick<AuthoritativeTimelineScene, 'sceneId' | 'startMs' | 'endMs'>>,
): SubtitleTrackContract {
  const normalizedCues = track.cues.map((cue) => {
    const owningScene = scenes.find((scene) => cue.startMs >= scene.startMs && cue.endMs <= scene.endMs);
    if (!owningScene) {
      throw new PipelineError(`Subtitle cue ${cue.index} does not fit inside any timeline scene.`);
    }
    return cue;
  });

  return subtitleTrackSchema.parse({
    ...track,
    cues: normalizedCues,
  });
}

export interface BuildAuthoritativeTimelineInput {
  projectId: string;
  videoId: string;
  sourcePath: string;
  normalizedPath: string | null;
  transcriptAudioPath: string;
  metadata: VideoMetadataContract;
  transcript: TranscriptResultContract;
  subtitles: SubtitleTrackContract;
  renderProfile: TimelineRenderProfileContract;
  narration: NarrationMetadataContract;
  sceneAnalyses: SceneAnalysisContract[];
  renderTimeline: RenderTimelineItemContract[];
  framePaths: string[];
  sceneRecordIdsBySceneId?: Record<string, string>;
}

function collectSubtitlesForScene(
  scene: Pick<RenderTimelineItemContract, 'startMs' | 'endMs'>,
  track: SubtitleTrackContract,
): SubtitleCueContract[] {
  return track.cues.filter((cue) => cue.startMs >= scene.startMs && cue.endMs <= scene.endMs);
}

export function buildAuthoritativeTimeline(input: BuildAuthoritativeTimelineInput): AuthoritativeTimeline {
  const analysesBySceneId = new Map(input.sceneAnalyses.map((analysis) => [analysis.sceneId, sceneAnalysisSchema.parse(analysis)]));
  const narrationBySceneId = new Map(input.narration.segments.map((segment) => [segment.sceneId, narrationItemSchema.parse(segment)]));
  const sortedRenderTimeline = [...input.renderTimeline]
    .map((item) => renderTimelineItemSchema.parse(item))
    .sort((left, right) => left.startMs - right.startMs);

  if (sortedRenderTimeline.length !== input.sceneAnalyses.length) {
    throw new PipelineError('Render timeline and scene analysis counts must match.');
  }

  if (input.framePaths.length !== input.sceneAnalyses.length) {
    throw new PipelineError('Frame path count must match the scene analysis count.');
  }

  const scenes = sortedRenderTimeline.map((renderItem, index) => {
    const analysis = analysesBySceneId.get(renderItem.sceneId);
    if (!analysis) {
      throw new PipelineError(`Render timeline scene ${renderItem.sceneId} does not have matching analysis.`);
    }

    const narration = narrationBySceneId.get(renderItem.sceneId);
    if (!narration) {
      throw new PipelineError(`Render timeline scene ${renderItem.sceneId} does not have matching narration.`);
    }

    const framePath = input.framePaths[index];
    if (!framePath) {
      throw new PipelineError(`Render timeline scene ${renderItem.sceneId} is missing a frame path.`);
    }

    return authoritativeTimelineSceneSchema.parse({
      sceneId: renderItem.sceneId,
      sceneRecordId: input.sceneRecordIdsBySceneId?.[renderItem.sceneId] ?? null,
      sceneIndex: index,
      startMs: renderItem.startMs,
      endMs: renderItem.endMs,
      durationMs: renderItem.endMs - renderItem.startMs,
      summary: analysis.summary,
      detailedDescription: analysis.detailedDescription,
      transition: renderItem.transition || analysis.transition || 'cut',
      framePath,
      analysis,
      narration,
      subtitles: collectSubtitlesForScene(renderItem, input.subtitles),
    });
  });

  const alignedSubtitles = alignSubtitleTrackToScenes(input.subtitles, scenes);

  return authoritativeTimelineSchema.parse({
    projectId: input.projectId,
    videoId: input.videoId,
    sourcePath: input.sourcePath,
    normalizedPath: input.normalizedPath,
    transcriptAudioPath: input.transcriptAudioPath,
    metadata: input.metadata,
    transcript: input.transcript,
    subtitles: alignedSubtitles,
    renderProfile: input.renderProfile,
    narration: input.narration,
    scenes,
  });
}

export interface ValidateTimelineAssetOptions {
  requireVoiceAudio?: boolean;
}

export function validateTimelineAssets(
  timeline: AuthoritativeTimeline,
  options: ValidateTimelineAssetOptions = {},
): void {
  const requiredPaths = [
    timeline.sourcePath,
    timeline.transcriptAudioPath,
    ...timeline.scenes.map((scene) => scene.framePath),
  ];

  if (timeline.normalizedPath) {
    requiredPaths.push(timeline.normalizedPath);
  }

  if (options.requireVoiceAudio) {
    if (!timeline.narration.audioPath) {
      throw new PipelineError('Timeline narration audioPath is required before render.');
    }
    requiredPaths.push(timeline.narration.audioPath);
  } else if (timeline.narration.audioPath) {
    requiredPaths.push(timeline.narration.audioPath);
  }

  for (const candidate of requiredPaths) {
    const resolved = path.resolve(candidate);
    if (!existsSync(resolved)) {
      throw new PipelineError(`Required pipeline asset is missing: ${resolved}`);
    }
  }
}

export function parseStoredArtifact<T>(
  value: unknown,
  schema: z.ZodType<T>,
  context: string,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new PipelineError(`${context} is invalid: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`);
  }
  return parsed.data;
}

export function asJsonRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}
