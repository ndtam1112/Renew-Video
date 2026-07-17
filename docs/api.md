# API

Base path: `/api/v1`

## Health

- `GET /health`

## Projects

- `GET /projects`
- `POST /projects`
- `GET /projects/:projectId`
- `GET /projects/:projectId/timeline`
  Returns persisted video records plus the authoritative timeline contract and stored pipeline artifacts for each video.
- `GET /projects/:projectId/subtitle`
  Returns subtitle assets from the authoritative persisted timeline contract.
- `POST /projects/:projectId/pipeline`
- `POST /projects/:projectId/analyze`
- `POST /projects/:projectId/voice`
- `POST /projects/:projectId/render`

## Upload

- `POST /upload`

Supports either JSON source registration or multipart file upload.

## Jobs

- `GET /jobs`
- `GET /jobs/:jobId`
- `GET /projects/:projectId/jobs`

## Settings

- `GET /settings`
- `PUT /settings`
