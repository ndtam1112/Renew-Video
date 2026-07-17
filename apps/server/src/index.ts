import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import { Redis as RedisClient } from 'ioredis';
import { Queue } from 'bullmq';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { env } from '@studio/config';
import { database } from '@studio/database';
import { OmniVoiceAdapter } from '@studio/tts';
import {
  authoritativeTimelineSchema,
  parseStoredArtifact,
  QUEUE_NAMES,
  type DownloadJobPayload,
  type PipelineJobPayload,
} from '@studio/shared';
import { settingsStore, defaultRuntimeSettings } from '@studio/config';

const app = Fastify({
  logger: true,
  bodyLimit: 50 * 1024 * 1024,
});

await app.register(cors, {
  origin: true,
});

await app.register(multipart, {
  attachFieldsToBody: false,
  limits: {
    fileSize: 20 * 1024 * 1024 * 1024,
  },
});

const redis = new RedisClient(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

const pipelineQueue = new Queue<PipelineJobPayload, unknown, string>(QUEUE_NAMES.pipeline, {
  connection: redis,
  prefix: env.BULLMQ_PREFIX,
});

const omniVoice = new OmniVoiceAdapter();

const createProjectSchema = z.object({
  name: z.string().min(1),
  sourceType: z.enum(['youtube', 'direct', 'upload']),
  sourceUrl: z.string().min(1).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});

const uploadSchema = z.object({
  projectId: z.string().uuid(),
  sourceType: z.enum(['youtube', 'direct', 'upload']),
  sourceUrl: z.string().min(1).optional(),
  localPath: z.string().min(1).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
}).refine((value) => Boolean(value.sourceUrl || value.localPath), {
  message: 'Either sourceUrl or localPath is required',
});

const enqueueSchema = z.object({
  videoId: z.string().uuid().optional(),
});

const pipelineSchema = z.object({
  videoId: z.string().uuid().optional(),
});

function parseJsonRecord(value: string | undefined): Record<string, unknown> {
  if (!value) {
    return {};
  }

  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

app.get('/api/v1/health', async () => {
  const [databaseOk, redisOk, omniOk, settings] = await Promise.all([
    database.healthCheck(),
    redis.ping().then(() => true).catch(() => false),
    omniVoice.healthCheck(),
    settingsStore.load().catch(() => defaultRuntimeSettings()),
  ]);

  return {
    ok: databaseOk && redisOk,
    database: databaseOk,
    redis: redisOk,
    omnivoice: omniOk,
    settings,
  };
});

app.get('/api/v1/projects', async () => {
  return { data: await database.listProjects() };
});

app.post('/api/v1/projects', async (request, reply) => {
  const parsed = createProjectSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.status(400).send({ error: parsed.error.flatten() });
  }

  const project = await database.createProject({
    name: parsed.data.name,
    sourceType: parsed.data.sourceType,
    sourceUrl: parsed.data.sourceUrl ?? null,
    settings: parsed.data.settings ?? {},
  });

  return reply.status(201).send({ data: project });
});

app.get('/api/v1/projects/:projectId', async (request, reply) => {
  const { projectId } = request.params as { projectId: string };
  const project = await database.getProject(projectId);
  if (!project) {
    return reply.status(404).send({ error: 'Project not found' });
  }
  return { data: project };
});

app.post('/api/v1/upload', async (request, reply) => {
  let payload: z.infer<typeof uploadSchema> | null = null;

  if (request.isMultipart()) {
    await mkdir(env.UPLOAD_DIR, { recursive: true });

    const fields: Record<string, string> = {};
    let uploadedPath: string | null = null;
    let uploadedMimeType = 'application/octet-stream';

    for await (const part of request.parts()) {
      if (part.type === 'file') {
        const extension = part.filename ? path.extname(part.filename) : '.mp4';
        uploadedPath = path.join(env.UPLOAD_DIR, `${randomUUID()}${extension || '.mp4'}`);
        uploadedMimeType = part.mimetype;
        await new Promise<void>((resolve, reject) => {
          const output = createWriteStream(uploadedPath as string);
          part.file.on('error', reject);
          output.on('error', reject);
          output.on('finish', () => resolve());
          part.file.pipe(output);
        });
      } else {
        fields[part.fieldname] = String(part.value ?? '');
      }
    }

    payload = uploadSchema.parse({
      projectId: fields.projectId,
      sourceType: fields.sourceType ?? 'upload',
      sourceUrl: fields.sourceUrl || undefined,
      localPath: uploadedPath || undefined,
      metadata: {
        ...parseJsonRecord(fields.metadata),
        fileName: fields.fileName || undefined,
        mimeType: uploadedMimeType,
      },
    });
  } else {
    const parsed = uploadSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    payload = parsed.data;
  }

  const project = await database.getProject(payload.projectId);
  if (!project) {
    return reply.status(404).send({ error: 'Project not found' });
  }

  const video = await database.createVideo({
    projectId: payload.projectId,
    sourceUri: payload.sourceUrl ?? payload.localPath ?? '',
    localPath: payload.localPath ?? null,
    metadata: payload.metadata ?? {},
    status: 'queued',
  });

  const job = await database.createJob({
    projectId: payload.projectId,
    videoId: video.id,
    type: 'download',
    payload: {
      sourceType: payload.sourceType,
      sourceUrl: payload.sourceUrl ?? null,
      localPath: payload.localPath ?? null,
    },
  });

  await pipelineQueue.add(
    QUEUE_NAMES.download,
    {
      projectId: payload.projectId,
      videoId: video.id,
      sourceUrl: payload.sourceUrl ?? payload.localPath ?? '',
      sourceType: payload.sourceType,
    } satisfies DownloadJobPayload,
    { jobId: job.id }
  );

  return reply.status(201).send({ data: { video, job } });
});

app.get('/api/v1/jobs/:jobId', async (request, reply) => {
  const { jobId } = request.params as { jobId: string };
  const job = await database.getJob(jobId);
  if (!job) {
    return reply.status(404).send({ error: 'Job not found' });
  }
  return { data: job };
});

app.get('/api/v1/jobs', async (request) => {
  const query = request.query as { projectId?: string | undefined };
  return { data: await database.listJobs(query.projectId) };
});

app.get('/api/v1/projects/:projectId/jobs', async (request, reply) => {
  const { projectId } = request.params as { projectId: string };
  const project = await database.getProject(projectId);
  if (!project) {
    return reply.status(404).send({ error: 'Project not found' });
  }

  return { data: await database.listJobs(projectId) };
});

app.get('/api/v1/projects/:projectId/timeline', async (request, reply) => {
  const { projectId } = request.params as { projectId: string };
  const project = await database.getProject(projectId);
  if (!project) {
    return reply.status(404).send({ error: 'Project not found' });
  }

  const [videos, script, renders] = await Promise.all([
    database.listVideos(projectId),
    database.getScript(projectId),
    database.listRenders(projectId),
  ]);

  const videoTimelines = await Promise.all(videos.map(async (video) => {
    const [scenes, analyses, frames, artifacts] = await Promise.all([
      database.listScenes(video.id),
      database.listAnalysisByVideo(video.id),
      database.listFrames(video.id),
      database.listPipelineArtifacts(video.id),
    ]);

    const timelineArtifact = artifacts.find((artifact) => artifact.kind === 'timeline');
    const authoritativeTimeline = timelineArtifact
      ? parseStoredArtifact(
          (timelineArtifact.payload as Record<string, unknown>).authoritativeTimeline,
          authoritativeTimelineSchema,
          `Authoritative timeline for video ${video.id}`,
        )
      : null;

    return {
      ...video,
      frames,
      scenes,
      analyses,
      artifacts,
      timeline: authoritativeTimeline,
    };
  }));

  return {
    data: {
      project,
      script,
      renders,
      videos: videoTimelines,
    },
  };
});

app.get('/api/v1/projects/:projectId/subtitle', async (request, reply) => {
  const { projectId } = request.params as { projectId: string };
  const project = await database.getProject(projectId);
  if (!project) {
    return reply.status(404).send({ error: 'Project not found' });
  }

  const script = await database.getScript(projectId);
  const videos = await database.listVideos(projectId);
  const video = videos[0];

  if (!video) {
    return reply.status(404).send({ error: 'No video found for project' });
  }

  const timelineArtifact = await database.getPipelineArtifact(projectId, video.id, 'timeline');
  if (!timelineArtifact) {
    return reply.status(404).send({ error: 'Subtitle track not found' });
  }

  const timeline = parseStoredArtifact(
    (timelineArtifact.payload as Record<string, unknown>).authoritativeTimeline,
    authoritativeTimelineSchema,
    `Authoritative timeline for video ${video.id}`,
  );

  return {
    data: {
      projectId,
      videoId: video.id,
      srt: timeline.subtitles.srt,
      vtt: timeline.subtitles.vtt,
      ass: timeline.subtitles.ass,
      subtitles: timeline.subtitles,
    },
  };
});

app.post('/api/v1/projects/:projectId/analyze', async (request, reply) => {
  const parsed = enqueueSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.status(400).send({ error: parsed.error.flatten() });
  }

  const { projectId } = request.params as { projectId: string };
  const project = await database.getProject(projectId);
  if (!project) {
    return reply.status(404).send({ error: 'Project not found' });
  }

  const job = await database.createJob({
    projectId: project.id,
    videoId: parsed.data.videoId ?? null,
    type: 'analysis',
    payload: { projectId: project.id, videoId: parsed.data.videoId ?? null },
  });

  await pipelineQueue.add(QUEUE_NAMES.analysis, {
    projectId: project.id,
    videoId: parsed.data.videoId ?? null,
  }, { jobId: job.id });

  return reply.status(202).send({ data: job });
});

app.post('/api/v1/projects/:projectId/voice', async (request, reply) => {
  const parsed = enqueueSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.status(400).send({ error: parsed.error.flatten() });
  }

  const { projectId } = request.params as { projectId: string };
  const job = await database.createJob({
    projectId,
    videoId: parsed.data.videoId ?? null,
    type: 'voice',
    payload: { projectId, videoId: parsed.data.videoId ?? null },
  });

  await pipelineQueue.add(QUEUE_NAMES.voice, { projectId, videoId: parsed.data.videoId ?? null }, { jobId: job.id });
  return reply.status(202).send({ data: job });
});

app.post('/api/v1/projects/:projectId/render', async (request, reply) => {
  const parsed = enqueueSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.status(400).send({ error: parsed.error.flatten() });
  }

  const { projectId } = request.params as { projectId: string };
  const job = await database.createJob({
    projectId,
    videoId: parsed.data.videoId ?? null,
    type: 'render',
    payload: { projectId, videoId: parsed.data.videoId ?? null },
  });

  await pipelineQueue.add(QUEUE_NAMES.render, { projectId, videoId: parsed.data.videoId ?? null }, { jobId: job.id });
  return reply.status(202).send({ data: job });
});

app.post('/api/v1/projects/:projectId/pipeline', async (request, reply) => {
  const { projectId } = request.params as { projectId: string };
  const parsed = pipelineSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.status(400).send({ error: parsed.error.flatten() });
  }

  const videos = parsed.data.videoId
    ? [await database.getVideo(parsed.data.videoId)].filter(Boolean)
    : await database.listVideos(projectId);

  const video = videos[0];
  if (!video) {
    return reply.status(404).send({ error: 'No video found for project' });
  }

  const sourceType = video.localPath ? 'upload' : video.sourceUri.startsWith('http')
    ? video.sourceUri.includes('youtu')
      ? 'youtube'
      : 'direct'
    : 'upload';

  const job = await database.createJob({
    projectId,
    videoId: video.id,
    type: 'pipeline',
    payload: { projectId, videoId: video.id, sourceType, sourceUrl: video.localPath ?? video.sourceUri },
  });

  await pipelineQueue.add(QUEUE_NAMES.pipeline, {
    projectId,
    videoId: video.id,
    sourceType,
    sourceUrl: video.localPath ?? video.sourceUri,
  }, { jobId: job.id });
  return reply.status(202).send({ data: job });
});

app.get('/api/v1/settings', async () => {
  return { data: await settingsStore.load() };
});

app.put('/api/v1/settings', async (request, reply) => {
  const settingsSchema = z.object({
    aiModel: z.string().min(1),
    whisperModel: z.string().min(1),
    resolution: z.enum(['1080p', '1440p', '4k']),
    fps: z.number().int().positive(),
    bitrate: z.string().min(1),
    voiceEngine: z.string().min(1),
    subtitleStyle: z.string().min(1),
    outputFormat: z.enum(['mp4', 'mov', 'webm']),
  });
  const parsed = settingsSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.status(400).send({ error: parsed.error.flatten() });
  }

  await settingsStore.save(parsed.data);
  return { data: parsed.data };
});

app.setErrorHandler((error: unknown, _request, reply) => {
  app.log.error(error);
  const message = error instanceof Error ? error.message : 'Internal server error';
  reply.status(500).send({ error: message });
});

const start = async () => {
  try {
    await database.ensureSchema();
    await app.listen({ port: env.PORT, host: '0.0.0.0' });
    app.log.info(`Server listening on ${env.PORT}`);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
};

void start();
