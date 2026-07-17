import { existsSync } from 'node:fs';
import { Redis as RedisClient } from 'ioredis';
import { Queue, Worker, type Job } from 'bullmq';
import { env } from '@studio/config';
import { database } from '@studio/database';
import {
  QUEUE_NAMES,
  type JobType,
  type QueueName,
  type SceneAnalysisContract,
  type SceneBoundaryContract,
} from '@studio/shared';
import {
  analyzeScenes,
  artifactPayloadForStage,
  buildScript,
  buildSubtitles,
  buildTimelineContract,
  detectVideoScenes,
  extractSceneFrames,
  extractVideoMetadata,
  importSourceVideo,
  normalizeImportedVideo,
  renderVideo,
  synthesizeVoice,
  transcribeSpeech,
  type AccumulatedPayload,
} from './pipeline.js';

const connection = new RedisClient(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

const queueNames = Object.values(QUEUE_NAMES) as QueueName[];
const queues = Object.fromEntries(
  queueNames.map((name) => [
    name,
    new Queue<AccumulatedPayload, unknown, string>(name, {
      connection,
      prefix: env.BULLMQ_PREFIX,
    }),
  ]),
) as Record<QueueName, Queue<AccumulatedPayload, unknown, string>>;

function requireJobId(job: Job): string {
  if (!job.id) {
    throw new Error(`BullMQ job ${job.name} is missing an id.`);
  }
  return job.id;
}

const nextStageMap: Record<string, string | null> = {
  [QUEUE_NAMES.pipeline]: QUEUE_NAMES.download,
  [QUEUE_NAMES.download]: QUEUE_NAMES.normalize,
  [QUEUE_NAMES.normalize]: QUEUE_NAMES.metadata,
  [QUEUE_NAMES.metadata]: QUEUE_NAMES.scenes,
  [QUEUE_NAMES.scenes]: QUEUE_NAMES.frames,
  [QUEUE_NAMES.frames]: QUEUE_NAMES.speech,
  [QUEUE_NAMES.speech]: QUEUE_NAMES.analysis,
  [QUEUE_NAMES.analysis]: QUEUE_NAMES.script,
  [QUEUE_NAMES.script]: QUEUE_NAMES.subtitle,
  [QUEUE_NAMES.subtitle]: QUEUE_NAMES.timeline,
  [QUEUE_NAMES.timeline]: QUEUE_NAMES.voice,
  [QUEUE_NAMES.voice]: QUEUE_NAMES.render,
  [QUEUE_NAMES.render]: QUEUE_NAMES.finalize,
  [QUEUE_NAMES.finalize]: null,
};

async function enqueueStage(name: string, payload: AccumulatedPayload): Promise<void> {
  const job = await database.createJob({
    projectId: payload.projectId,
    videoId: payload.videoId ?? null,
    type: name as JobType,
    payload,
  });

  await queues[name as QueueName].add(name, payload, { jobId: job.id });
}

async function persistArtifact(
  projectId: string,
  videoId: string,
  kind: Parameters<typeof database.upsertPipelineArtifact>[0]['kind'],
  payload: AccumulatedPayload,
): Promise<void> {
  await database.upsertPipelineArtifact({
    projectId,
    videoId,
    kind,
    payload: artifactPayloadForStage(kind, payload),
  });
}

function buildSceneRows(
  videoId: string,
  sceneBoundaries: SceneBoundaryContract[],
  sceneAnalyses: SceneAnalysisContract[],
) {
  return sceneAnalyses.map((analysis, index) => {
    const boundary = sceneBoundaries[index];
    if (!boundary) {
      throw new Error(`Missing scene boundary for analysis index ${index}.`);
    }

    return {
      videoId,
      sceneIndex: boundary.index,
      startMs: boundary.startMs,
      endMs: boundary.endMs,
      durationMs: boundary.endMs - boundary.startMs,
      summary: analysis.summary,
      detailedDescription: analysis.detailedDescription,
      camera: analysis.camera,
      characters: analysis.characters,
      speech: {
        speech: analysis.speech,
        subtitle: analysis.subtitle,
        backgroundMusic: analysis.backgroundMusic,
        soundEffects: analysis.soundEffects,
      },
      prompts: analysis.prompts,
      metadata: {
        analysis,
        boundary,
      },
    };
  });
}

async function persistResult(job: Job, result: AccumulatedPayload, stage: string): Promise<void> {
  const jobId = requireJobId(job);
  const projectId = job.data.projectId;
  const videoId = job.data.videoId ?? null;

  if (videoId) {
    switch (stage) {
      case QUEUE_NAMES.download:
        await database.updateVideoImport(videoId, result.sourcePath ?? '', {
          sourceType: job.data.sourceType,
          sourceUrl: job.data.sourceUrl,
        });
        await database.updateProjectStatus(projectId, 'processing');
        await database.updateVideoStatus(videoId, 'processing');
        break;
      case QUEUE_NAMES.normalize:
        if (result.normalizedPath) {
          await database.updateVideoNormalization(videoId, result.normalizedPath, result.metadata ?? {});
        }
        break;
      case QUEUE_NAMES.metadata:
        if (result.metadata) {
          await database.updateVideoMetadata(videoId, result.metadata);
        }
        break;
      case QUEUE_NAMES.frames:
        if (result.framePaths && result.sceneBoundaries) {
          await database.replaceFrames({
            videoId,
            frames: result.framePaths.map((framePath, index) => {
              const boundary = result.sceneBoundaries?.[index];
              return {
                frameIndex: index,
                timestampMs: boundary?.startMs ?? 0,
                path: framePath,
                metadata: boundary
                  ? {
                      sceneIndex: boundary.index,
                      startMs: boundary.startMs,
                      endMs: boundary.endMs,
                      confidence: boundary.confidence,
                    }
                  : {},
              };
            }),
          });
        }
        break;
      case QUEUE_NAMES.speech:
        await persistArtifact(projectId, videoId, 'transcript', result);
        break;
      case QUEUE_NAMES.analysis:
        if (result.sceneAnalyses && result.sceneBoundaries) {
          const scenes = await database.replaceScenes({
            videoId,
            scenes: buildSceneRows(videoId, result.sceneBoundaries, result.sceneAnalyses),
          });

          await database.replaceAnalysisEntries({
            videoId,
            entries: result.sceneAnalyses.map((analysis, index) => ({
              sceneId: scenes[index]?.id ?? null,
              provider: 'gemini',
              model: env.GEMINI_MODEL,
              kind: 'scene',
              output: analysis,
            })),
          });
        }
        await persistArtifact(projectId, videoId, 'scene-analysis', result);
        break;
      case QUEUE_NAMES.script:
        if (result.scriptBlueprint) {
          await database.upsertScript({
            projectId,
            videoId,
            highLevelSummary: result.scriptBlueprint.highLevelSummary,
            storyboard: result.scriptBlueprint.storyboard,
            sceneScript: result.scriptBlueprint.sceneScript,
            narration: result.scriptBlueprint.narration,
            subtitles: result.scriptBlueprint.subtitles,
            renderTimeline: result.scriptBlueprint.renderTimeline,
            outputJson: result.scriptBlueprint.outputJson,
          });
        }
        await persistArtifact(projectId, videoId, 'script-blueprint', result);
        break;
      case QUEUE_NAMES.subtitle:
        if (result.subtitleTrack || result.scriptBlueprint) {
          await database.upsertScript({
            projectId,
            videoId,
            highLevelSummary: result.scriptBlueprint?.highLevelSummary ?? '',
            storyboard: result.scriptBlueprint?.storyboard ?? [],
            sceneScript: result.scriptBlueprint?.sceneScript ?? [],
            narration: result.scriptBlueprint?.narration ?? [],
            subtitles: result.subtitleTrack ?? result.scriptBlueprint?.subtitles ?? {},
            renderTimeline: result.scriptBlueprint?.renderTimeline ?? [],
            outputJson: {
              ...(result.scriptBlueprint?.outputJson ?? {}),
              subtitleTrack: result.subtitleTrack ?? null,
            },
          });
        }
        await persistArtifact(projectId, videoId, 'subtitle-track', result);
        break;
      case QUEUE_NAMES.timeline:
        await persistArtifact(projectId, videoId, 'timeline', result);
        break;
      case QUEUE_NAMES.voice:
        if (result.narrationMetadata) {
          await database.upsertVoice({
            projectId,
            videoId,
            engine: result.narrationMetadata.engine,
            voiceRef: result.narrationMetadata.voiceRef,
            settings: {},
            waveformPath: result.narrationMetadata.audioPath,
            scriptJson: result.narrationMetadata,
          });
        }
        await persistArtifact(projectId, videoId, 'narration-metadata', result);
        await persistArtifact(projectId, videoId, 'timeline', result);
        break;
      case QUEUE_NAMES.render:
        if (result.renderOutputPath && result.authoritativeTimeline) {
          await database.upsertRender({
            projectId,
            videoId,
            composition: result.authoritativeTimeline.renderProfile.compositionId,
            outputPath: result.renderOutputPath,
            resolution: `${result.authoritativeTimeline.renderProfile.width}x${result.authoritativeTimeline.renderProfile.height}`,
            fps: result.authoritativeTimeline.renderProfile.fps,
            bitrate: result.authoritativeTimeline.renderProfile.bitrate,
            status: 'complete',
            metadata: {
              timeline: result.authoritativeTimeline,
            },
          });
        }
        break;
      default:
        break;
    }
  }

  await database.updateJob(jobId, {
    status: 'succeeded',
    progress: 100,
    result: result as unknown as Record<string, unknown>,
  });
}

async function handleStage(job: Job): Promise<AccumulatedPayload> {
  const payload = job.data as AccumulatedPayload;
  switch (job.name) {
    case QUEUE_NAMES.pipeline:
      return payload;
    case QUEUE_NAMES.download:
      return importSourceVideo(payload);
    case QUEUE_NAMES.normalize:
      return normalizeImportedVideo(payload);
    case QUEUE_NAMES.metadata:
      return extractVideoMetadata(payload);
    case QUEUE_NAMES.scenes:
      return detectVideoScenes(payload);
    case QUEUE_NAMES.frames:
      return extractSceneFrames(payload);
    case QUEUE_NAMES.speech:
      return transcribeSpeech(payload);
    case QUEUE_NAMES.analysis:
      return analyzeScenes(payload);
    case QUEUE_NAMES.script:
      return buildScript(payload);
    case QUEUE_NAMES.subtitle:
      return buildSubtitles(payload);
    case QUEUE_NAMES.timeline:
      return buildTimelineContract(payload);
    case QUEUE_NAMES.voice:
      return synthesizeVoice(payload);
    case QUEUE_NAMES.render:
      return renderVideo(payload);
    case QUEUE_NAMES.finalize:
      return payload;
    default:
      return payload;
  }
}

const workers = queueNames.map((queueName) => new Worker<AccumulatedPayload, unknown, string>(
  queueName,
  async (job): Promise<AccumulatedPayload> => {
    const jobId = requireJobId(job);
    await database.updateJob(jobId, { status: 'active', progress: 5 });
    const result = await handleStage(job);
    await persistResult(job, result, job.name);

    const nextStage = nextStageMap[job.name];
    if (nextStage) {
      await enqueueStage(nextStage, result);
    } else if (result.renderOutputPath && result.videoId && existsSync(result.renderOutputPath)) {
      await database.updateVideoStatus(result.videoId, 'complete');
      await database.updateProjectStatus(result.projectId, 'complete');
    }

    return result;
  },
  { connection },
));

for (const worker of workers) {
  worker.on('failed', async (job, error: unknown) => {
    if (!job) {
      return;
    }

    const jobId = requireJobId(job);
    const message = error instanceof Error ? error.message : 'Worker job failed';
    await database.updateJob(jobId, { status: 'failed', error: message });

    if (job.data?.videoId) {
      await database.updateVideoStatus(job.data.videoId, 'failed');
    }

    if (job.data?.projectId) {
      await database.updateProjectStatus(job.data.projectId, 'failed');
    }

    await database.createLog({
      scope: 'worker',
      level: 'error',
      message,
      context: {
        jobId,
        jobName: job.name,
        projectId: job.data?.projectId ?? null,
        videoId: job.data?.videoId ?? null,
      },
    });
  });
}

async function shutdown(): Promise<void> {
  await Promise.all(workers.map((worker) => worker.close()));
  await Promise.all(queueNames.map((queueName) => queues[queueName].close()));
  await connection.quit();
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown();
});

process.on('SIGTERM', () => {
  void shutdown();
});

await database.ensureSchema();
console.log('[worker] Ready');
