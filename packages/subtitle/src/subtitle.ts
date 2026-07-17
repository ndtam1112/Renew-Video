import type { SubtitleCue, SubtitleTrack, SubtitleWord } from '@studio/shared';

export interface AssStyleOptions {
  playResX?: number;
  playResY?: number;
  fontName?: string;
  fontSize?: number;
  primaryColor?: string;
  outlineColor?: string;
}

function pad(number: number, length: number): string {
  return String(Math.trunc(number)).padStart(length, '0');
}

export function formatSrtTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const milliseconds = total % 1000;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(milliseconds, 3)}`;
}

export function formatVttTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const milliseconds = total % 1000;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(milliseconds, 3)}`;
}

export function formatAssTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const centiseconds = Math.floor((total % 1000) / 10);
  return `${hours}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(centiseconds, 2)}`;
}

export function buildSrt(cues: SubtitleCue[]): string {
  return cues
    .map((cue) => `${cue.index}\n${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}\n${cue.text}\n`)
    .join('\n');
}

export function buildVtt(cues: SubtitleCue[]): string {
  const body = cues
    .map((cue) => `${formatVttTime(cue.startMs)} --> ${formatVttTime(cue.endMs)}\n${cue.text}\n`)
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N');
}

export function buildAss(cues: SubtitleCue[], options: AssStyleOptions = {}): string {
  const playResX = options.playResX ?? 1920;
  const playResY = options.playResY ?? 1080;
  const fontName = options.fontName ?? 'Arial';
  const fontSize = options.fontSize ?? 54;
  const primaryColor = options.primaryColor ?? '&H00FFFFFF';
  const outlineColor = options.outlineColor ?? '&H00000000';

  const header = [
    '[Script Info]',
    `PlayResX: ${playResX}`,
    `PlayResY: ${playResY}`,
    '',
    '[V4+ Styles]',
    'Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding',
    `Style: Default,${fontName},${fontSize},${primaryColor},&H000000FF,${outlineColor},&H64000000,0,0,0,0,100,100,0,0,1,3,1,2,40,40,50,1`,
    '',
    '[Events]',
    'Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text',
  ];

  const events = cues.map((cue) => {
    const text = escapeAssText(cue.text);
    return `Dialogue: 0,${formatAssTime(cue.startMs)},${formatAssTime(cue.endMs)},Default,,0,0,0,,${text}`;
  });

  return [...header, ...events].join('\n');
}

export function distributeWordTiming(text: string, startMs: number, endMs: number): SubtitleWord[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0 || endMs <= startMs) {
    return [];
  }

  const duration = endMs - startMs;
  const segment = duration / words.length;

  return words.map((word, index) => {
    const wordStart = startMs + index * segment;
    const wordEnd = index === words.length - 1 ? endMs : startMs + (index + 1) * segment;
    return {
      word,
      startMs: Math.round(wordStart),
      endMs: Math.round(wordEnd),
    };
  });
}

export function buildSubtitleTrack(cues: SubtitleCue[]): SubtitleTrack {
  return {
    cues,
    srt: buildSrt(cues),
    vtt: buildVtt(cues),
    ass: buildAss(cues),
  };
}
