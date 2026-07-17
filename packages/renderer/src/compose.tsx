import React from 'react';

export interface SceneCompositionProps {
  title: string;
  subtitle: string;
  backgroundImage?: string | null;
  backgroundVideo?: string | null;
  overlayColor?: string;
}

export function SceneComposition(props: SceneCompositionProps) {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        background: props.overlayColor ?? 'linear-gradient(135deg, #07111f 0%, #0f172a 100%)',
        color: 'white',
        overflow: 'hidden',
      }}
    >
      {props.backgroundVideo ? (
        <video
          src={props.backgroundVideo}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.75 }}
          muted
          autoPlay
          loop
          playsInline
        />
      ) : null}
      {props.backgroundImage ? (
        <img
          src={props.backgroundImage}
          alt=""
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.25 }}
        />
      ) : null}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
          padding: '72px',
          gap: '20px',
          background: 'linear-gradient(180deg, rgba(0,0,0,0.08), rgba(0,0,0,0.68))',
        }}
      >
        <h1 style={{ fontSize: '72px', lineHeight: 1, fontWeight: 800, letterSpacing: '-0.04em', margin: 0 }}>
          {props.title}
        </h1>
        <p style={{ fontSize: '32px', lineHeight: 1.35, maxWidth: '36ch', margin: 0, opacity: 0.94 }}>
          {props.subtitle}
        </p>
      </div>
    </div>
  );
}
