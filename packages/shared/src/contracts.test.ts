import { describe, expect, it } from 'vitest';
import {
  alignSubtitleTrackToScenes,
  authoritativeTimelineSchema,
  buildAuthoritativeTimeline,
  createTimelineRenderProfile,
  subtitleTrackSchema,
} from './contracts.js';

function createSubtitleTrack() {
  return subtitleTrackSchema.parse({
    srt: '1\n00:00:00,000 --> 00:00:01,000\nHello\n',
    vtt: 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHello\n',
    ass: '[Events]',
    cues: [
      {
        index: 1,
        startMs: 0,
        endMs: 1000,
        text: 'Hello',
        words: [{ word: 'Hello', startMs: 0, endMs: 1000 }],
      },
      {
        index: 2,
        startMs: 1000,
        endMs: 2000,
        text: 'World',
        words: [{ word: 'World', startMs: 1000, endMs: 2000 }],
      },
    ],
  });
}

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
    speech: `${sceneId} speech`,
    subtitle: `${sceneId} subtitle`,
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

describe('timeline contracts', () => {
  it('builds an authoritative timeline with aligned scenes, subtitles, and narration', () => {
    const timeline = buildAuthoritativeTimeline({
      projectId: 'project-1',
      videoId: 'video-1',
      sourcePath: 'C:/tmp/source.mp4',
      normalizedPath: 'C:/tmp/normalized.mp4',
      transcriptAudioPath: 'C:/tmp/transcript.wav',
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
        text: 'Hello World',
        engine: 'test',
        segments: [
          { id: 0, startMs: 0, endMs: 1000, text: 'Hello', words: [{ word: 'Hello', startMs: 0, endMs: 1000 }] },
          { id: 1, startMs: 1000, endMs: 2000, text: 'World', words: [{ word: 'World', startMs: 1000, endMs: 2000 }] },
        ],
      },
      subtitles: createSubtitleTrack(),
      renderProfile: createTimelineRenderProfile({
        resolution: '1080p',
        fps: 30,
        bitrate: '12M',
        outputFormat: 'mp4',
      }, 'SceneSequence'),
      narration: {
        engine: 'omnivoice',
        voiceRef: null,
        audioPath: null,
        segments: [
          { sceneId: 'scene-1', text: 'Narration scene-1', startMs: 0, endMs: 1000 },
          { sceneId: 'scene-2', text: 'Narration scene-2', startMs: 1000, endMs: 2000 },
        ],
      },
      sceneAnalyses: [
        createAnalysis('scene-1', 0, 1000),
        createAnalysis('scene-2', 1000, 2000),
      ],
      renderTimeline: [
        { sceneId: 'scene-1', startMs: 0, endMs: 1000, transition: 'cut' },
        { sceneId: 'scene-2', startMs: 1000, endMs: 2000, transition: 'cut' },
      ],
      framePaths: ['C:/tmp/frame-1.jpg', 'C:/tmp/frame-2.jpg'],
    });

    expect(authoritativeTimelineSchema.parse(timeline)).toEqual(timeline);
    expect(timeline.scenes).toHaveLength(2);
    expect(timeline.scenes[0]?.subtitles[0]?.text).toBe('Hello');
    expect(timeline.scenes[1]?.narration.text).toBe('Narration scene-2');
  });

  it('rejects subtitle cues that fall outside scene bounds', () => {
    const track = subtitleTrackSchema.parse({
      srt: '',
      vtt: '',
      ass: '',
      cues: [
        {
          index: 1,
          startMs: 0,
          endMs: 1500,
          text: 'Out of bounds',
          words: [{ word: 'Out', startMs: 0, endMs: 500 }],
        },
      ],
    });

    expect(() => alignSubtitleTrackToScenes(track, [
      { sceneId: 'scene-1', startMs: 0, endMs: 1000 },
    ])).toThrow(/Subtitle cue 1 does not fit inside any timeline scene/);
  });

  it('rejects overlapping timeline scenes at schema level', () => {
    const result = authoritativeTimelineSchema.safeParse({
      projectId: 'project-1',
      videoId: 'video-1',
      sourcePath: 'C:/tmp/source.mp4',
      normalizedPath: null,
      transcriptAudioPath: 'C:/tmp/transcript.wav',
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
        text: 'Hello',
        engine: 'test',
        segments: [],
      },
      subtitles: { srt: '', vtt: '', ass: '', cues: [] },
      renderProfile: createTimelineRenderProfile({
        resolution: '1080p',
        fps: 30,
        bitrate: '12M',
        outputFormat: 'mp4',
      }, 'SceneSequence'),
      narration: {
        engine: 'omnivoice',
        voiceRef: null,
        audioPath: null,
        segments: [
          { sceneId: 'scene-1', text: 'one', startMs: 0, endMs: 900 },
          { sceneId: 'scene-2', text: 'two', startMs: 800, endMs: 1600 },
        ],
      },
      scenes: [
        {
          sceneId: 'scene-1',
          sceneRecordId: null,
          sceneIndex: 0,
          startMs: 0,
          endMs: 1000,
          durationMs: 1000,
          summary: 'one',
          detailedDescription: 'one',
          transition: 'cut',
          framePath: 'C:/tmp/frame-1.jpg',
          analysis: createAnalysis('scene-1', 0, 1000),
          narration: { sceneId: 'scene-1', text: 'one', startMs: 0, endMs: 900 },
          subtitles: [],
        },
        {
          sceneId: 'scene-2',
          sceneRecordId: null,
          sceneIndex: 1,
          startMs: 900,
          endMs: 1600,
          durationMs: 700,
          summary: 'two',
          detailedDescription: 'two',
          transition: 'cut',
          framePath: 'C:/tmp/frame-2.jpg',
          analysis: createAnalysis('scene-2', 900, 1600),
          narration: { sceneId: 'scene-2', text: 'two', startMs: 900, endMs: 1600 },
          subtitles: [],
        },
      ],
    });

    expect(result.success).toBe(false);
  });
});
