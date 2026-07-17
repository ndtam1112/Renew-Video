# Local AI Video Recreation Studio

Fully local, queue-driven video recreation studio built around Clean Architecture.

## What this repo contains

- `apps/web`: Next.js operator console
- `apps/server`: Fastify REST API
- `apps/worker`: BullMQ background processor
- `packages/*`: shared domain types and local adapters for AI, media, transcription, rendering, and storage

## Runtime stack

- Gemini API for structured scene and script analysis
- Supabase local stack
- Redis
- FFmpeg and ffprobe
- OmniVoice running as a local FastAPI service
- Optional local file uploads through the browser dashboard

## Quick start

1. Copy `.env.example` to `.env`.
2. Point `DATABASE_URL`, `SUPABASE_URL`, `OLLAMA_URL`, and `OMNIVOICE_SERVICE_URL` at your local services.
3. Install dependencies with `npm install`.
4. Apply or repair the local database schema with `npm run db:init`.
5. Start the API server with `npm run dev:server`.
6. Start the worker with `npm run dev:worker`.
7. Start the web console with `npm run dev:web`.

The dashboard can create a project, upload a local file, or queue a YouTube/direct URL through the local API.

## Environment highlights

- `OLLAMA_MODEL` selects the local AI model.
- `WHISPER_BACKEND` chooses `faster-whisper` or `whisper.cpp`.
- `REMOTION_SERVE_URL` and `REMOTION_BUNDLE_LOCATION` control render-time composition wiring.
- `NEXT_PUBLIC_API_BASE_URL` tells the dashboard where the API lives.
- `UPLOAD_DIR` stores browser-uploaded source files before the pipeline imports them.

## Verification

- Run `node scripts/verify-local-runtime.mjs` to check core local binaries and create storage folders.

## Architecture

See `docs/architecture.md` for the high-level design and `docs/api.md` for the REST surface.

## Deterministic pipeline contract

The pipeline now persists and reuses one authoritative timeline contract across the worker, database, API, dashboard, and Remotion renderer.

- Persisted stage artifacts include transcript, validated scene analysis, script blueprint, subtitle track, narration metadata, and the render-ready timeline.
- The timeline contract enforces ordered scene bounds, subtitle alignment, narration-to-scene mapping, and required asset existence before render.
- Stage reruns overwrite the same logical artifacts instead of creating duplicate scene/frame/render state.
