import type { ComponentType } from 'react';
import { Composition, registerRoot } from 'remotion';
import { SceneSequence, type SceneSequenceProps } from './SceneSequence.js';

const SceneSequenceComponent = SceneSequence as unknown as ComponentType<SceneSequenceProps>;

function estimateDurationInFrames(props: SceneSequenceProps): number {
  const fps = props.timeline.renderProfile.fps || 30;
  const timelineDurationMs = props.timeline.scenes.reduce((max: number, scene: { endMs: number }) => Math.max(max, scene.endMs), 0);
  const subtitleDurationMs = props.timeline.subtitles.cues.reduce((max: number, cue: { endMs: number }) => Math.max(max, cue.endMs), 0);
  const fallbackDurationMs = Math.max(timelineDurationMs, subtitleDurationMs, 30_000);
  return Math.max(1, Math.round((fallbackDurationMs / 1000) * fps));
}

const defaultProps: SceneSequenceProps = {
  timeline: {
    projectId: 'demo-project',
    videoId: 'demo-video',
    sourcePath: '',
    normalizedPath: null,
    transcriptAudioPath: 'demo-transcript.wav',
    metadata: {
      durationMs: 30_000,
      width: 1920,
      height: 1080,
      fps: 30,
      codec: 'h264',
      bitrate: 12_000_000,
      audioCodec: 'pcm_s16le',
      audioChannels: 2,
      audioSampleRate: 48_000,
      format: 'mp4',
      sizeBytes: 0,
    },
    transcript: {
      language: 'en',
      text: 'Demo transcript',
      engine: 'demo',
      segments: [],
    },
    subtitles: { srt: '', vtt: '', ass: '', cues: [] },
    renderProfile: {
      resolution: '1080p',
      fps: 30,
      bitrate: '12M',
      outputFormat: 'mp4',
      compositionId: 'SceneSequence',
      width: 1920,
      height: 1080,
    },
    narration: {
      engine: 'omnivoice',
      voiceRef: null,
      audioPath: null,
      segments: [],
    },
    scenes: [],
  },
};

const Root = () => {
  return (
    <>
      <Composition
        id="SceneSequence"
        component={SceneSequenceComponent as unknown as ComponentType<Record<string, unknown>>}
        width={1920}
        height={1080}
        fps={defaultProps.timeline.renderProfile.fps}
        durationInFrames={1}
        defaultProps={defaultProps}
        calculateMetadata={({ props }) => ({
          durationInFrames: estimateDurationInFrames(props as unknown as SceneSequenceProps),
        })}
      />
    </>
  );
};

registerRoot(Root);
