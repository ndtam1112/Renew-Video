export interface TimedSequenceInput {
  startMs: number;
  endMs: number;
  title: string;
  subtitle: string;
  backgroundVideo?: string | null;
  backgroundImage?: string | null;
}

export function buildTimedSequence(input: TimedSequenceInput) {
  return {
    durationInFrames: Math.max(1, Math.round((input.endMs - input.startMs) / 1000 * 30)),
    title: input.title,
    subtitle: input.subtitle,
    backgroundVideo: input.backgroundVideo ?? null,
    backgroundImage: input.backgroundImage ?? null,
  };
}
