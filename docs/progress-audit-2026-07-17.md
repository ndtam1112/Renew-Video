# Progress Audit And Delivery Plan

Date: Friday, July 17, 2026

## Scope baseline

This audit compares the current repository against the original studio prompt, then overlays later direction changes made during implementation.

Important alignment note:

- The original prompt required a 100 percent local, zero-cloud system and initially named Gemma 4 through Ollama.
- Later, the implementation direction was explicitly changed to Gemini API for video analysis.
- Because of that change, the current system no longer satisfies the original "100 percent local" and "zero cloud dependency" requirement for the AI analysis stage.

## Executive summary

Current state:

- The repo is a real Turbo monorepo with working `web`, `server`, and `worker` apps.
- Core local pipeline scaffolding exists and is functional for project creation, upload registration, queue creation, schema bootstrap, and timeline retrieval.
- Typecheck and build pass across the workspace.
- API runtime has been verified on a dedicated instance.
- The project is not yet a complete production-quality local AI video recreation studio as described in the original prompt.

Delivery status:

- Architecture foundation: mostly done
- Local runtime foundation: mostly done
- Queue-driven ingestion pipeline: partially done
- Video analysis pipeline depth: partially done
- Script, subtitle, narration, TTS, rendering quality: partially done
- Offline guarantee: not satisfied under current Gemini-based direction
- Testing, hardening, and release readiness: not done

## What is already implemented

### 1. Monorepo and architecture

Implemented:

- TurboRepo workspace root with `apps/web`, `apps/server`, `apps/worker`
- Packages:
  - `ai`
  - `config`
  - `database`
  - `ffmpeg`
  - `renderer`
  - `shared`
  - `speech`
  - `subtitle`
  - `tts`
  - `ui`
  - `video-analysis`
- Clean-ish layering is present in practice:
  - UI in `apps/web`
  - HTTP in `apps/server`
  - background orchestration in `apps/worker`
  - adapters and shared contracts in `packages/*`

Assessment:

- Status: `Done enough to build on`
- Gap: boundaries exist, but there is still domain logic living close to orchestration code in worker/server and some DTOs are still loosely typed.

### 2. Database and local persistence

Implemented:

- Local Postgres/Supabase reuse
- Schema bootstrap and repair script:
  - [bootstrap-database.mjs](F:/Claude-Workspace/Projects/Renew-Video/scripts/bootstrap-database.mjs)
- Database client with support for:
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
- API and worker now auto-ensure schema on access
- Legacy local schema mismatch detection and repair added

Assessment:

- Status: `Mostly done`
- Gap: no versioned migration system yet, only bootstrap-and-repair behavior.

### 3. API surface

Implemented:

- Health
- Projects
- Upload
- Timeline
- Subtitle
- Analyze
- Voice
- Render
- Pipeline enqueue
- Settings
- Jobs by id
- Jobs list
- Jobs by project

Verified runtime:

- `GET /api/v1/health`
- `POST /api/v1/projects`
- `POST /api/v1/upload`
- `GET /api/v1/projects/:projectId/timeline`
- `GET /api/v1/jobs`
- `GET /api/v1/projects/:projectId/jobs`

Assessment:

- Status: `Mostly done as transport layer`
- Gap: response contracts are still pragmatic, not yet fully normalized or OpenAPI-documented.

### 4. Queue-driven orchestration

Implemented:

- BullMQ queues for:
  - pipeline
  - download
  - normalize
  - metadata
  - scenes
  - frames
  - speech
  - analysis
  - script
  - subtitle
  - voice
  - render
  - finalize
- Worker stage chaining is implemented
- Job persistence and progress/status updates are implemented
- Dashboard queue monitor now displays recent jobs

Assessment:

- Status: `Mostly done at orchestration level`
- Gap: retries, dead-letter strategy, backoff policy, idempotency guarantees, and operational metrics are still light.

### 5. Video import and preprocessing

Implemented:

- Import from:
  - YouTube URL via `yt-dlp`
  - direct URL via `fetch`
  - local file upload via multipart
- Video normalization through FFmpeg wrapper
- Metadata extraction through FFmpeg/ffprobe wrapper
- Scene detection through PySceneDetect with fallback chunking
- Keyframe extraction through FFmpeg
- Audio extraction for transcription

Assessment:

- Status: `Partially done but real`
- Gap: pipeline depth is there, but source validation, retry behavior, and media edge-case handling are not yet production-grade.

### 6. Scene analysis and structured outputs

Implemented:

- Scene analysis stage exists
- Vision helper pipeline exists for:
  - OCR extraction
  - object detection
  - face detection
  - motion summary
- Structured scene analysis output exists with fields such as:
  - summary
  - detailedDescription
  - camera
  - environment
  - characters
  - objects
  - actions
  - speech
  - subtitle
  - backgroundMusic
  - soundEffects
  - transition
  - prompts
- Timeline scene normalization helper exists:
  - [timeline.ts](F:/Claude-Workspace/Projects/Renew-Video/packages/shared/src/timeline.ts)

Assessment:

- Status: `Partially done`
- Gap:
  - the full prompt-level scene schema is not completely covered
  - quality depends heavily on provider output and fallback behavior
  - "local AI analysis" is no longer true under the current Gemini-based direction

### 7. Script, subtitle, narration, and render preparation

Implemented:

- Script blueprint generation exists
- Subtitle track generation exists for:
  - SRT
  - VTT
  - ASS
- word timing fallback exists
- Render timeline structure exists
- Timeline scenes are now passed into Remotion props

Assessment:

- Status: `Partially done`
- Gap:
  - no strong validation that script, subtitle, narration, and render timeline remain semantically aligned
  - fallback-driven outputs are still common
  - there is not yet a strong storyboard editor or inspection layer in UI

### 8. TTS and rendering

Implemented:

- OmniVoice adapter exists
- Voice synthesis stage exists
- Remotion composition exists
- FFmpeg post-render compression exists
- Remotion runtime is wired to scene analysis, subtitles, frame paths, voice audio, and timeline scenes

Assessment:

- Status: `Partially done`
- Gap:
  - OmniVoice integration is adapter-level, not deeply validated against the original external codebase contract
  - composition quality is still a foundation, not a finished studio-grade recreation engine
  - final export flow still needs more robust asset orchestration and quality control

### 9. Frontend operator console

Implemented:

- Project creation
- Upload enqueue
- Source type handling
- Health status display
- Runtime settings display
- Project list
- Queue monitor
- Better error handling for upload and project creation

Assessment:

- Status: `Partially done`
- Gap:
  - no deep project detail page
  - no timeline/scene review panel
  - no subtitle editor
  - no render review/download management console
  - no settings editor for the full runtime configuration requested in prompt

## What is not yet aligned with the original prompt

### A. Original 100 percent local requirement

Not aligned:

- Video analysis currently uses Gemini API under the later implementation change.
- That means:
  - not fully offline
  - not zero cloud dependency
  - not zero API cost

If strict alignment to the original prompt is required, the analysis stack must be brought back to a fully local provider interface implementation.

### B. OmniVoice source-code reuse requirement

Partially aligned:

- An `OmniVoiceAdapter` exists and the core OmniVoice implementation is not duplicated inside this repo.

Still missing for full compliance:

- explicit audited integration against the external source tree
- documented request/response contract comparison against:
  - `F:\Claude-Workspace\Projects\Truyện Audio\source code`
- proof that model loading, config, and expected service contract fully match the external codebase

### C. Full scene output schema

Still incomplete relative to prompt:

- camera movement granularity
- lens richness
- lighting richness
- weather confidence
- age/gender/emotion/pose/clothing consistency
- background music and sound effect detail quality
- explicit recreation prompt coverage for every field

### D. Full rendering/recreation studio quality

Still incomplete:

- scene-per-composition orchestration is basic
- transitions, zoom/pan, masking, motion blur, sync polish are not at prompt level yet
- no robust recreation asset management layer for generated scene media

### E. Settings coverage

Partially implemented:

- current runtime settings exist for AI model, whisper model, resolution, FPS, bitrate, voice engine, subtitle style, output format

Still missing:

- full operator UI to edit all settings live
- persistent project-level overrides
- stronger validation and compatibility rules across settings

### F. Testing and release readiness

Still incomplete:

- no meaningful Vitest coverage for critical pipeline logic
- no Playwright E2E coverage for the operator console
- no integration suite for queue + DB + API + worker lifecycle

## Verified current behavior

Verified on Friday, July 17, 2026:

- workspace typecheck passes
- workspace build passes
- DB bootstrap/repair works
- local API can run on a dedicated port
- project creation works
- upload queue registration works
- timeline API works
- jobs API works
- timeline response now includes:
  - `frames`
  - `timelineScenes`

Important runtime note:

- Port `3001` in the user environment was at one point occupied by another unrelated Remotion/process outside this repo.
- Repo runtime was therefore verified on a dedicated API port `3101`.
- Any future local run should confirm that `NEXT_PUBLIC_API_BASE_URL` and `PORT` point to the actual studio API instance.

## Delivery status by original objective

### Objective: Import or download video

- Status: `Done`

### Objective: Normalize video

- Status: `Done`

### Objective: Extract metadata

- Status: `Done`

### Objective: Extract audio

- Status: `Done`

### Objective: Detect scenes

- Status: `Done with fallback`

### Objective: Split scenes

- Status: `Partially done`
- Note: logical scene segmentation exists, but persistent split media clips are not yet a first-class managed artifact.

### Objective: Extract keyframes

- Status: `Done`

### Objective: Analyze every scene using local AI

- Status: `Not aligned`
- Note: analysis exists, but currently Gemini-based rather than local-only.

### Objective: Detect speech

- Status: `Partially done`

### Objective: Generate recreation script

- Status: `Partially done`

### Objective: Generate subtitle timeline

- Status: `Partially done`

### Objective: Generate narration

- Status: `Partially done`

### Objective: Generate TTS

- Status: `Partially done`

### Objective: Recreate video with Remotion

- Status: `Partially done`

### Objective: Render final video with FFmpeg

- Status: `Partially done`

## Concrete next plan

### Phase 1: Stabilize runtime truth

Goal:

- make local runs deterministic and observable

Tasks:

- standardize runtime ports for `web`, `server`, `worker`
- update README and developer docs to reflect Gemini-based temporary architecture
- add a small environment validator for required binaries and services
- expose worker health and queue health endpoints
- add project-level job history panel in UI

Definition of done:

- one-command local startup path is documented and reproducible
- API/UI point to the correct service without port collision confusion

### Phase 2: Complete analysis-to-timeline contract

Goal:

- make `scene -> script -> subtitle -> timeline -> render` deterministic

Tasks:

- persist transcript outputs in DB as first-class records or script payloads
- persist render-ready timeline scene artifacts per video
- enforce schema validation on scene analysis and script blueprint outputs
- add alignment checks:
  - every narration scene maps to a timeline scene
  - every timeline scene has consistent start/end bounds
  - subtitle cues map cleanly into render timeline

Definition of done:

- no silent fallback-only path for a successful pipeline run
- timeline payload is authoritative and reusable by API, UI, and renderer

### Phase 3: Deepen video analysis quality

Goal:

- move from scaffolded analysis to studio-usable scene understanding

Tasks:

- improve scene vision extraction quality and failure handling
- expand scene schema coverage to match original prompt fields more closely
- add confidence values and provenance to analysis outputs
- store OCR/object/face/motion artifacts more explicitly
- decide whether strict prompt compliance requires returning to local-only AI provider for analysis

Definition of done:

- each scene record contains enough structured detail for reliable recreation prompting

### Phase 4: Finish TTS and render orchestration

Goal:

- make output generation feel like a real studio pipeline

Tasks:

- audit OmniVoice adapter against the original external OmniVoice source code
- persist narration script and voice metadata more explicitly
- improve Remotion composition model:
  - scene transitions
  - pan/zoom
  - subtitle styling
  - voice sync
  - fallback layout logic
- manage output assets and render versions per project

Definition of done:

- one project can move from source video to a render artifact with traceable intermediate outputs

### Phase 5: Operator workflow and review UI

Goal:

- let a human review and control the pipeline

Tasks:

- add project detail page
- add timeline scene viewer
- add subtitle preview/editor
- add job log view
- add render history view
- add editable runtime settings UI

Definition of done:

- an operator can inspect pipeline progress and outputs without opening the database directly

### Phase 6: Testing and release hardening

Goal:

- reach public-release quality

Tasks:

- add Vitest unit coverage for:
  - subtitle generation
  - timeline building
  - database helpers
  - pipeline stage transformation logic
- add Playwright E2E:
  - create project
  - upload/register source
  - verify job monitor
  - inspect timeline response
- add integration harness for API + DB + worker

Definition of done:

- critical flows are reproducibly tested and regressions become visible early

## Recommended priority order

1. Phase 1
2. Phase 2
3. Phase 4
4. Phase 5
5. Phase 6
6. Phase 3 if strict local-only compliance is postponed

If strict original-prompt compliance is mandatory right now, move the local-AI restoration work from Phase 3 to Priority 1.
