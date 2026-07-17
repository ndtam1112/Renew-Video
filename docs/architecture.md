# Architecture Overview

The studio uses Clean Architecture with four rings:

1. Domain
2. Application
3. Infrastructure
4. Presentation

## Boundaries

- Business rules live in `packages/shared` and service-layer modules.
- Infrastructure adapters wrap Ollama, FFmpeg, BullMQ, Postgres, Supabase Storage, Remotion, and OmniVoice.
- UI code talks only to HTTP endpoints and typed DTOs.

## Planned runtime flow

1. Import or download a video.
2. Normalize and probe metadata.
3. Detect scenes and extract frames.
4. Run local AI analysis on each scene.
5. Generate the recreation script from scene analyses and transcript context.
6. Transcribe audio locally and build subtitle tracks.
7. Synthesize voice narration locally.
8. Render scene compositions with Remotion.
9. Finish the final export with FFmpeg.

## Storage

The local Supabase/Postgres instance stores:

- projects
- videos
- jobs
- frames
- scenes
- analysis
- scripts
- voices
- renders
- assets
- logs
