import type {
  FrameRecord,
  RenderTimelineItem,
  SceneAnalysis,
  SceneRecord,
  SubtitleCue,
  TimelineScene,
} from './types.js';

interface BuildTimelineScenesInput {
  sceneAnalyses: SceneAnalysis[];
  renderTimeline?: RenderTimelineItem[];
  subtitles?: SubtitleCue[];
  framePaths?: Array<string | null | undefined>;
  frames?: FrameRecord[];
  sceneRecords?: SceneRecord[];
}

function overlaps(startMs: number, endMs: number, cue: SubtitleCue): boolean {
  return cue.endMs > startMs && cue.startMs < endMs;
}

export function buildTimelineScenes(input: BuildTimelineScenesInput): TimelineScene[] {
  const subtitles = input.subtitles ?? [];

  return input.sceneAnalyses.map((analysis, index) => {
    const planned = input.renderTimeline?.[index];
    const sceneRecord = input.sceneRecords?.[index];
    const frameRecord = input.frames?.[index];
    const startMs = planned?.startMs ?? analysis.startMs;
    const endMs = planned?.endMs ?? analysis.endMs;
    const sceneId = planned?.sceneId ?? analysis.sceneId;

    return {
      id: sceneId,
      recordId: sceneRecord?.id ?? null,
      sceneIndex: sceneRecord?.sceneIndex ?? index,
      startMs,
      endMs,
      durationMs: Math.max(0, endMs - startMs),
      summary: analysis.summary,
      detailedDescription: analysis.detailedDescription,
      transition: planned?.transition ?? analysis.transition ?? 'cut',
      framePath: input.framePaths?.[index] ?? frameRecord?.path ?? null,
      analysis,
      subtitles: subtitles.filter((cue) => overlaps(startMs, endMs, cue)),
    };
  });
}
