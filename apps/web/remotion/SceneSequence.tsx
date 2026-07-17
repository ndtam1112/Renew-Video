import { AbsoluteFill, Audio, Img, Sequence, Video, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { AuthoritativeTimeline, AuthoritativeTimelineScene, SubtitleCueContract } from '../../../packages/shared/src/contracts.js';

export interface SceneSequenceProps {
  timeline: AuthoritativeTimeline;
}

function msToFrames(ms: number, fps: number): number {
  return Math.max(1, Math.round((ms / 1000) * fps));
}

function pickActiveSubtitle(cues: SubtitleCueContract[], frame: number, fps: number): string {
  if (!cues || cues.length === 0) {
    return '';
  }

  const timeMs = (frame / fps) * 1000;
  const cue = cues.find((entry) => timeMs >= entry.startMs && timeMs <= entry.endMs);
  return cue?.text ?? '';
}

function SceneCard(props: {
  scene: AuthoritativeTimelineScene;
  globalFrame: number;
  startFrame: number;
  width: number;
  height: number;
  subtitleText: string;
}) {
  const localFrame = Math.max(0, props.globalFrame - props.startFrame);
  const intro = spring({
    frame: localFrame,
    fps: 30,
    config: {
      damping: 16,
      mass: 0.9,
      stiffness: 120,
    },
  });

  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(5,10,20,0.34), rgba(4,6,15,0.84))' }} />
      {props.scene.framePath ? (
        <Img
          src={props.scene.framePath}
          style={{
            position: 'absolute',
            inset: 0,
            width: props.width,
            height: props.height,
            objectFit: 'cover',
            opacity: 0.38,
            transform: `scale(${1 + intro * 0.035})`,
          }}
        />
      ) : null}
      <div
        style={{
          position: 'absolute',
          left: 72,
          right: 72,
          top: 72,
          display: 'grid',
          gridTemplateColumns: '1.2fr 0.8fr',
          gap: 28,
          alignItems: 'start',
          transform: `translateY(${(1 - intro) * 28}px)`,
          opacity: intro,
        }}
      >
        <div
          style={{
            padding: '28px 32px',
            borderRadius: 28,
            background: 'linear-gradient(180deg, rgba(8,15,32,0.82), rgba(8,15,32,0.54))',
            border: '1px solid rgba(255,255,255,0.1)',
            boxShadow: '0 24px 60px rgba(0,0,0,0.32)',
          }}
        >
          <div style={{ fontSize: 15, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'rgba(186,230,253,0.9)' }}>
            {props.scene.sceneId}
          </div>
          <h1 style={{ margin: '16px 0 10px', fontSize: 54, lineHeight: 1.02, fontWeight: 800 }}>
            {props.scene.summary}
          </h1>
          <p style={{ margin: 0, fontSize: 24, lineHeight: 1.45, color: 'rgba(226,232,240,0.95)', maxWidth: '36ch' }}>
            {props.scene.detailedDescription}
          </p>
        </div>

        <div
          style={{
            padding: '24px 26px',
            borderRadius: 24,
            background: 'rgba(2,6,23,0.62)',
            border: '1px solid rgba(148,163,184,0.18)',
            backdropFilter: 'blur(16px)',
          }}
        >
          <div style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '0.18em', color: 'rgba(125,211,252,0.88)' }}>
            Vision profile
          </div>
          <div style={{ marginTop: 14, fontSize: 18, lineHeight: 1.4, color: 'rgba(226,232,240,0.95)' }}>
            <strong>OCR:</strong> {props.scene.analysis.vision?.ocrText || 'None'}
          </div>
          <div style={{ marginTop: 10, fontSize: 18, lineHeight: 1.4, color: 'rgba(226,232,240,0.95)' }}>
            <strong>Objects:</strong> {props.scene.analysis.vision?.objects?.join(', ') || 'None'}
          </div>
          <div style={{ marginTop: 10, fontSize: 18, lineHeight: 1.4, color: 'rgba(226,232,240,0.95)' }}>
            <strong>Faces:</strong> {props.scene.analysis.vision?.faces?.map((face: { summary: string }) => face.summary).join(' | ') || 'None'}
          </div>
          <div style={{ marginTop: 10, fontSize: 18, lineHeight: 1.4, color: 'rgba(226,232,240,0.95)' }}>
            <strong>Motion:</strong> {props.scene.analysis.vision?.motionSummary || 'Unavailable'}
          </div>
          <div style={{ marginTop: 16, fontSize: 18, lineHeight: 1.5, color: 'rgba(196,253,204,0.94)' }}>
            {props.subtitleText || props.scene.analysis.subtitle || props.scene.analysis.speech || ' '}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

export function SceneSequence(props: SceneSequenceProps) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const subtitleText = pickActiveSubtitle(props.timeline.subtitles.cues, frame, fps);
  const timelineScenes = props.timeline.scenes;
  const plannedDurations = timelineScenes.map((scene: AuthoritativeTimelineScene) => msToFrames(scene.durationMs, fps));
  const sourceDuration = Math.max(1, ...(plannedDurations.length > 0 ? plannedDurations : [900]));

  return (
    <AbsoluteFill style={{ background: 'linear-gradient(180deg, #06101f 0%, #0b1220 100%)', color: 'white' }}>
      <AbsoluteFill
        style={{
          opacity: 0.26,
          backgroundImage:
            'radial-gradient(circle at 20% 20%, rgba(56,189,248,0.22), transparent 25%), radial-gradient(circle at 80% 10%, rgba(16,185,129,0.14), transparent 22%), radial-gradient(circle at 50% 80%, rgba(14,165,233,0.16), transparent 25%)',
        }}
      />

      {props.timeline.sourcePath ? (
        <Video
          src={props.timeline.sourcePath}
          style={{
            position: 'absolute',
            inset: 0,
            width,
            height,
            objectFit: 'cover',
            opacity: 0.18,
            filter: 'saturate(1.05) contrast(1.05)',
          }}
        />
      ) : null}

      {timelineScenes.length > 0
        ? timelineScenes.map((timelineScene: AuthoritativeTimelineScene) => {
            const from = msToFrames(timelineScene.startMs, fps);
            const duration = msToFrames(timelineScene.durationMs, fps);
            return (
              <Sequence key={timelineScene.sceneId} from={from} durationInFrames={duration}>
                <SceneCard
                  scene={timelineScene}
                  globalFrame={frame}
                  startFrame={from}
                  width={width}
                  height={height}
                  subtitleText={subtitleText}
                />
              </Sequence>
            );
          })
        : (
          <AbsoluteFill>
            <div
              style={{
                position: 'absolute',
                left: 72,
                right: 72,
                bottom: 90,
                padding: '28px 32px',
                borderRadius: 28,
                background: 'linear-gradient(180deg, rgba(3,7,18,0.16), rgba(3,7,18,0.78))',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ fontSize: 18, letterSpacing: '0.24em', textTransform: 'uppercase', color: 'rgba(186,230,253,0.9)' }}>
                Project {props.timeline.projectId}
              </div>
              <div style={{ marginTop: 12, fontSize: 42, fontWeight: 800, lineHeight: 1.06 }}>
                Video recreation rendered with Remotion.
              </div>
              <div style={{ marginTop: 14, fontSize: 28, lineHeight: 1.4, maxWidth: '36ch', color: 'rgba(226,232,240,0.95)' }}>
                {subtitleText || props.timeline.subtitles.srt.slice(0, 180) || 'Subtitle timeline will appear here once the worker composes the track.'}
              </div>
            </div>
          </AbsoluteFill>
        )}

      {props.timeline.narration.audioPath ? <Audio src={props.timeline.narration.audioPath} /> : null}

      <AbsoluteFill
        style={{
          pointerEvents: 'none',
          inset: 0,
          background: 'linear-gradient(180deg, transparent 70%, rgba(0,0,0,0.55) 100%)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 72,
          right: 72,
          bottom: 44,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'end',
          color: 'rgba(226,232,240,0.86)',
          fontSize: 16,
        }}
      >
        <div>{props.timeline.renderProfile.resolution} / {props.timeline.renderProfile.fps} fps / {props.timeline.renderProfile.bitrate}</div>
        <div>{sourceDuration} frames planned</div>
      </div>
    </AbsoluteFill>
  );
}
