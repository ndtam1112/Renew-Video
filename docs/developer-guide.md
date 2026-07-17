# Developer Guide

## Start order

1. Launch Supabase local stack.
2. Launch Redis.
3. Launch Ollama with Gemma 4.
4. Launch the Fastify API in `apps/server`.
5. Launch the BullMQ worker in `apps/worker`.
6. Launch the Next.js console in `apps/web`.

## Environment

- Keep secrets and paths in `.env`.
- Use `NEXT_PUBLIC_API_BASE_URL` for the UI API base.
- Use `REMOTION_SERVE_URL` and `REMOTION_BUNDLE_LOCATION` for render-time composition wiring.
- Keep browser uploads under `UPLOAD_DIR` so the worker can import them locally.

## Data flow

1. Create a project.
2. Upload or register a source video.
3. Queue the pipeline.
4. Watch job progress in the dashboard.
5. Retrieve the timeline, subtitles, voice output, and the final render from the database and output folders.
