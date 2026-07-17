import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';
import { env } from '@studio/config';
import type {
  AnalysisRecord,
  AssetRecord,
  FrameRecord,
  JobRecord,
  JobStatus,
  JobType,
  LogRecord,
  PipelineArtifactRecord,
  PipelineArtifactKind,
  ProjectRecord,
  ProjectStatus,
  RenderRecord,
  SceneRecord,
  ScriptRecord,
  SourceType,
  VideoRecord,
  VoiceRecord,
} from '@studio/shared';

type JsonRecord = Record<string, unknown>;

function toJsonRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' ? (value as JsonRecord) : {};
}

function safeText(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }

  const normalized = value.trim();
  return normalized && normalized !== 'undefined' && normalized !== 'null' ? normalized : fallback;
}

function safeSourceType(value: unknown): SourceType {
  const normalized = safeText(value, 'upload');
  return normalized === 'youtube' || normalized === 'direct' || normalized === 'upload' ? normalized : 'upload';
}

function rowToProject(row: QueryResultRow): ProjectRecord {
  return {
    id: String(row.id),
    name: safeText(row.name, 'Untitled Project'),
    sourceType: safeSourceType(row.source_type),
    sourceUrl: row.source_url ? String(row.source_url) : null,
    status: safeText(row.status, 'draft') as ProjectStatus,
    settings: toJsonRecord(row.settings),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function rowToVideo(row: QueryResultRow): VideoRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    sourceUri: safeText(row.source_uri, ''),
    localPath: row.local_path ? String(row.local_path) : null,
    normalizedPath: row.normalized_path ? String(row.normalized_path) : null,
    metadata: toJsonRecord(row.metadata),
    status: safeText(row.status, 'draft') as ProjectStatus,
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function rowToJob(row: QueryResultRow): JobRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    videoId: row.video_id ? String(row.video_id) : null,
    type: String(row.type) as JobType,
    status: String(row.status) as JobStatus,
    progress: Number(row.progress),
    attempts: Number(row.attempts),
    payload: toJsonRecord(row.payload),
    result: row.result ? toJsonRecord(row.result) : null,
    error: row.error ? String(row.error) : null,
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function rowToScene(row: QueryResultRow): SceneRecord {
  return {
    id: String(row.id),
    videoId: String(row.video_id),
    sceneIndex: Number(row.scene_index),
    startMs: Number(row.start_ms),
    endMs: Number(row.end_ms),
    durationMs: Number(row.duration_ms),
    summary: safeText(row.summary, ''),
    detailedDescription: safeText(row.detailed_description, ''),
    camera: toJsonRecord(row.camera),
    characters: toJsonRecord(row.characters),
    speech: toJsonRecord(row.speech),
    prompts: toJsonRecord(row.prompts),
    metadata: toJsonRecord(row.metadata),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function rowToFrame(row: QueryResultRow): FrameRecord {
  return {
    id: String(row.id),
    videoId: String(row.video_id),
    sceneId: row.scene_id ? String(row.scene_id) : null,
    frameIndex: Number(row.frame_index),
    timestampMs: Number(row.timestamp_ms),
    path: safeText(row.path, ''),
    metadata: toJsonRecord(row.metadata),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

function rowToScript(row: QueryResultRow): ScriptRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    videoId: row.video_id ? String(row.video_id) : null,
    highLevelSummary: safeText(row.high_level_summary, ''),
    storyboard: toJsonRecord(row.storyboard),
    sceneScript: toJsonRecord(row.scene_script),
    narration: toJsonRecord(row.narration),
    subtitles: toJsonRecord(row.subtitles),
    renderTimeline: toJsonRecord(row.render_timeline),
    outputJson: toJsonRecord(row.output_json),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function rowToVoice(row: QueryResultRow): VoiceRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    videoId: row.video_id ? String(row.video_id) : null,
    engine: safeText(row.engine, ''),
    voiceRef: row.voice_ref ? String(row.voice_ref) : null,
    settings: toJsonRecord(row.settings),
    waveformPath: row.waveform_path ? String(row.waveform_path) : null,
    scriptJson: toJsonRecord(row.script_json),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function rowToRender(row: QueryResultRow): RenderRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    videoId: row.video_id ? String(row.video_id) : null,
    composition: safeText(row.composition, ''),
    outputPath: safeText(row.output_path, ''),
    resolution: safeText(row.resolution, ''),
    fps: Number(row.fps),
    bitrate: safeText(row.bitrate, ''),
    status: safeText(row.status, 'draft') as ProjectStatus,
    metadata: toJsonRecord(row.metadata),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function rowToAsset(row: QueryResultRow): AssetRecord {
  return {
    id: String(row.id),
    ownerType: safeText(row.owner_type, ''),
    ownerId: String(row.owner_id),
    kind: safeText(row.kind, ''),
    path: safeText(row.path, ''),
    mimeType: safeText(row.mime_type, ''),
    metadata: toJsonRecord(row.metadata),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

function rowToLog(row: QueryResultRow): LogRecord {
  return {
    id: String(row.id),
    scope: safeText(row.scope, ''),
    level: safeText(row.level, 'info') as LogRecord['level'],
    message: safeText(row.message, ''),
    context: toJsonRecord(row.context),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

function rowToPipelineArtifact(row: QueryResultRow): PipelineArtifactRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    videoId: String(row.video_id),
    kind: String(row.kind) as PipelineArtifactKind,
    payload: toJsonRecord(row.payload),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function requireRow<T extends QueryResultRow>(rows: T[], context: string): T {
  const row = rows[0];
  if (!row) {
    throw new Error(`Expected one row for ${context}, but query returned none.`);
  }
  return row;
}

export class DatabaseClient {
  private readonly pool: Pool;
  private schemaEnsured = false;

  constructor() {
    this.pool = new Pool({
      connectionString: env.DATABASE_URL,
      ssl: env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
    });
  }

  async query<T extends QueryResultRow = QueryResultRow>(text: string, values: unknown[] = []): Promise<T[]> {
    await this.ensureSchema();
    const result = await this.pool.query<T>(text, values);
    return result.rows;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async withTransaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
    await this.ensureSchema();
    const client = await this.pool.connect();

    try {
      await client.query('begin');
      const result = await callback(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.pool.query('select 1');
      return true;
    } catch {
      return false;
    }
  }

  private resolveSchemaCandidates(): string[] {
    const root = process.cwd();
    return [
      path.resolve(root, 'packages/database/sql/init.sql'),
      path.resolve(root, '..', 'packages/database/sql/init.sql'),
      path.resolve(root, '..', '..', 'packages/database/sql/init.sql'),
      path.resolve(root, '..', '..', '..', 'packages/database/sql/init.sql'),
    ];
  }

  async ensureSchema(): Promise<void> {
    if (this.schemaEnsured) {
      return;
    }

    for (const candidate of this.resolveSchemaCandidates()) {
      if (!existsSync(candidate)) {
        continue;
      }

      const schemaSql = await readFile(candidate, 'utf8');
      await this.pool.query(schemaSql);
      this.schemaEnsured = true;
      return;
    }

    throw new Error('Unable to locate database schema init.sql');
  }

  async listProjects(): Promise<ProjectRecord[]> {
    const rows = await this.query(
      'select * from projects order by created_at desc'
    );
    return rows.map(rowToProject);
  }

  async getProject(projectId: string): Promise<ProjectRecord | null> {
    const rows = await this.query('select * from projects where id = $1 limit 1', [projectId]);
    return rows[0] ? rowToProject(rows[0]) : null;
  }

  async createProject(input: { name: string; sourceType: SourceType; sourceUrl?: string | null; settings?: unknown }): Promise<ProjectRecord> {
    const rows = await this.query(
      `insert into projects (name, source_type, source_url, settings)
       values ($1, $2, $3, $4)
       returning *`,
      [input.name, input.sourceType, input.sourceUrl ?? null, input.settings ?? {}]
    );
    return rowToProject(requireRow(rows, 'createProject'));
  }

  async updateProjectStatus(projectId: string, status: ProjectStatus): Promise<void> {
    await this.query('update projects set status = $2, updated_at = now() where id = $1', [projectId, status]);
  }

  async updateProjectSettings(projectId: string, settings: unknown): Promise<void> {
    await this.query('update projects set settings = $2, updated_at = now() where id = $1', [projectId, settings]);
  }

  async createVideo(input: { projectId: string; sourceUri: string; localPath?: string | null; normalizedPath?: string | null; metadata?: unknown; status?: ProjectStatus }): Promise<VideoRecord> {
    const rows = await this.query(
      `insert into videos (project_id, source_uri, local_path, normalized_path, metadata, status)
       values ($1, $2, $3, $4, $5, $6)
       returning *`,
      [input.projectId, input.sourceUri, input.localPath ?? null, input.normalizedPath ?? null, input.metadata ?? {}, input.status ?? 'draft']
    );
    return rowToVideo(requireRow(rows, 'createVideo'));
  }

  async getVideo(videoId: string): Promise<VideoRecord | null> {
    const rows = await this.query('select * from videos where id = $1 limit 1', [videoId]);
    return rows[0] ? rowToVideo(rows[0]) : null;
  }

  async listVideos(projectId: string): Promise<VideoRecord[]> {
    const rows = await this.query('select * from videos where project_id = $1 order by created_at desc', [projectId]);
    return rows.map(rowToVideo);
  }

  async updateVideoNormalization(videoId: string, normalizedPath: string, metadata: unknown): Promise<void> {
    await this.query(
      'update videos set normalized_path = $2, metadata = $3, updated_at = now() where id = $1',
      [videoId, normalizedPath, metadata]
    );
  }

  async updateVideoMetadata(videoId: string, metadata: unknown): Promise<void> {
    await this.query(
      'update videos set metadata = $2, updated_at = now() where id = $1',
      [videoId, metadata]
    );
  }

  async updateVideoImport(videoId: string, localPath: string, metadata: unknown = {}): Promise<void> {
    await this.query(
      'update videos set local_path = $2, metadata = $3, status = $4, updated_at = now() where id = $1',
      [videoId, localPath, metadata, 'processing']
    );
  }

  async updateVideoStatus(videoId: string, status: ProjectStatus): Promise<void> {
    await this.query('update videos set status = $2, updated_at = now() where id = $1', [videoId, status]);
  }

  async createJob(input: { projectId: string; videoId?: string | null; type: JobType; payload?: unknown }): Promise<JobRecord> {
    const rows = await this.query(
      `insert into jobs (project_id, video_id, type, payload)
       values ($1, $2, $3, $4)
       returning *`,
      [input.projectId, input.videoId ?? null, input.type, input.payload ?? {}]
    );
    return rowToJob(requireRow(rows, 'createJob'));
  }

  async updateJob(jobId: string, patch: Partial<Pick<JobRecord, 'status' | 'progress' | 'result' | 'error' | 'attempts'>>): Promise<void> {
    const current = await this.query('select * from jobs where id = $1 limit 1', [jobId]);
    if (!current[0]) {
      return;
    }
    const row = rowToJob(current[0]);
    await this.query(
      `update jobs
       set status = $2,
           progress = $3,
           attempts = $4,
           result = $5,
           error = $6,
           updated_at = now()
       where id = $1`,
      [
        jobId,
        patch.status ?? row.status,
        patch.progress ?? row.progress,
        patch.attempts ?? row.attempts,
        patch.result ?? row.result,
        patch.error ?? row.error,
      ]
    );
  }

  async listJobs(projectId?: string): Promise<JobRecord[]> {
    const rows = projectId
      ? await this.query('select * from jobs where project_id = $1 order by created_at desc', [projectId])
      : await this.query('select * from jobs order by created_at desc');
    return rows.map(rowToJob);
  }

  async getJob(jobId: string): Promise<JobRecord | null> {
    const rows = await this.query('select * from jobs where id = $1 limit 1', [jobId]);
    return rows[0] ? rowToJob(requireRow(rows, 'getJob')) : null;
  }

  async createScene(input: { videoId: string; sceneIndex: number; startMs: number; endMs: number; durationMs: number; summary?: string; detailedDescription?: string; camera?: unknown; characters?: unknown; speech?: unknown; prompts?: unknown; metadata?: unknown }): Promise<SceneRecord> {
    const rows = await this.query(
      `insert into scenes (video_id, scene_index, start_ms, end_ms, duration_ms, summary, detailed_description, camera, characters, speech, prompts, metadata)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       returning *`,
      [
        input.videoId,
        input.sceneIndex,
        input.startMs,
        input.endMs,
        input.durationMs,
        input.summary ?? '',
        input.detailedDescription ?? '',
        input.camera ?? {},
        input.characters ?? [],
        input.speech ?? {},
        input.prompts ?? {},
        input.metadata ?? {},
      ]
    );
    return rowToScene(requireRow(rows, 'createScene'));
  }

  async replaceScenes(input: {
    videoId: string;
    scenes: Array<{
      sceneIndex: number;
      startMs: number;
      endMs: number;
      durationMs: number;
      summary?: string;
      detailedDescription?: string;
      camera?: unknown;
      characters?: unknown;
      speech?: unknown;
      prompts?: unknown;
      metadata?: unknown;
    }>;
  }): Promise<SceneRecord[]> {
    return this.withTransaction(async (client) => {
      await client.query('delete from scenes where video_id = $1', [input.videoId]);

      const scenes: SceneRecord[] = [];
      for (const scene of input.scenes) {
        const result = await client.query(
          `insert into scenes (video_id, scene_index, start_ms, end_ms, duration_ms, summary, detailed_description, camera, characters, speech, prompts, metadata)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           returning *`,
          [
            input.videoId,
            scene.sceneIndex,
            scene.startMs,
            scene.endMs,
            scene.durationMs,
            scene.summary ?? '',
            scene.detailedDescription ?? '',
            scene.camera ?? {},
            scene.characters ?? [],
            scene.speech ?? {},
            scene.prompts ?? {},
            scene.metadata ?? {},
          ],
        );

        scenes.push(rowToScene(requireRow(result.rows, 'replaceScenes')));
      }

      return scenes;
    });
  }

  async clearScenesByVideo(videoId: string): Promise<void> {
    await this.query('delete from scenes where video_id = $1', [videoId]);
  }

  async listScenes(videoId: string): Promise<SceneRecord[]> {
    const rows = await this.query('select * from scenes where video_id = $1 order by scene_index asc', [videoId]);
    return rows.map(rowToScene);
  }

  async createFrame(input: { videoId: string; sceneId?: string | null; frameIndex: number; timestampMs: number; path: string; metadata?: unknown }): Promise<FrameRecord> {
    const rows = await this.query(
      `insert into frames (video_id, scene_id, frame_index, timestamp_ms, path, metadata)
       values ($1, $2, $3, $4, $5, $6)
       returning *`,
      [
        input.videoId,
        input.sceneId ?? null,
        input.frameIndex,
        input.timestampMs,
        input.path,
        input.metadata ?? {},
      ]
    );
    return rowToFrame(requireRow(rows, 'createFrame'));
  }

  async replaceFrames(input: {
    videoId: string;
    frames: Array<{
      sceneId?: string | null;
      frameIndex: number;
      timestampMs: number;
      path: string;
      metadata?: unknown;
    }>;
  }): Promise<FrameRecord[]> {
    return this.withTransaction(async (client) => {
      await client.query('delete from frames where video_id = $1', [input.videoId]);

      const frames: FrameRecord[] = [];
      for (const frame of input.frames) {
        const result = await client.query(
          `insert into frames (video_id, scene_id, frame_index, timestamp_ms, path, metadata)
           values ($1, $2, $3, $4, $5, $6)
           returning *`,
          [
            input.videoId,
            frame.sceneId ?? null,
            frame.frameIndex,
            frame.timestampMs,
            frame.path,
            frame.metadata ?? {},
          ],
        );

        frames.push(rowToFrame(requireRow(result.rows, 'replaceFrames')));
      }

      return frames;
    });
  }

  async clearFramesByVideo(videoId: string): Promise<void> {
    await this.query('delete from frames where video_id = $1', [videoId]);
  }

  async listFrames(videoId: string): Promise<FrameRecord[]> {
    const rows = await this.query('select * from frames where video_id = $1 order by frame_index asc', [videoId]);
    return rows.map(rowToFrame);
  }

  async getScript(projectId: string): Promise<ScriptRecord | null> {
    const rows = await this.query('select * from scripts where project_id = $1 limit 1', [projectId]);
    return rows[0] ? rowToScript(requireRow(rows, 'getScript')) : null;
  }

  async listScripts(projectId: string): Promise<ScriptRecord[]> {
    const rows = await this.query('select * from scripts where project_id = $1 order by created_at desc', [projectId]);
    return rows.map(rowToScript);
  }

  async listRenders(projectId: string): Promise<RenderRecord[]> {
    const rows = await this.query('select * from renders where project_id = $1 order by created_at desc', [projectId]);
    return rows.map(rowToRender);
  }

  async listAnalysisByVideo(videoId: string): Promise<AnalysisRecord[]> {
    const rows = await this.query('select * from analysis where video_id = $1 order by created_at asc', [videoId]);
    return rows.map((row) => ({
      id: String(row.id),
      sceneId: row.scene_id ? String(row.scene_id) : null,
      videoId: String(row.video_id),
      provider: String(row.provider),
      model: String(row.model),
      kind: String(row.kind),
      output: toJsonRecord(row.output),
      createdAt: new Date(String(row.created_at)).toISOString(),
    }));
  }

  async clearAnalysisByVideo(videoId: string): Promise<void> {
    await this.query('delete from analysis where video_id = $1', [videoId]);
  }

  async appendAnalysis(input: { sceneId?: string | null; videoId: string; provider: string; model: string; kind: string; output: unknown }): Promise<AnalysisRecord> {
    const rows = await this.query(
      `insert into analysis (scene_id, video_id, provider, model, kind, output)
       values ($1, $2, $3, $4, $5, $6)
       returning *`,
      [input.sceneId ?? null, input.videoId, input.provider, input.model, input.kind, input.output]
    );
    const row = requireRow(rows, 'appendAnalysis');
    return {
      id: String(row.id),
      sceneId: row.scene_id ? String(row.scene_id) : null,
      videoId: String(row.video_id),
      provider: String(row.provider),
      model: String(row.model),
      kind: String(row.kind),
      output: toJsonRecord(row.output),
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }

  async replaceAnalysisEntries(input: {
    videoId: string;
    entries: Array<{
      sceneId?: string | null;
      provider: string;
      model: string;
      kind: string;
      output: unknown;
    }>;
  }): Promise<AnalysisRecord[]> {
    return this.withTransaction(async (client) => {
      await client.query('delete from analysis where video_id = $1', [input.videoId]);

      const results: AnalysisRecord[] = [];
      for (const entry of input.entries) {
        const queryResult = await client.query(
          `insert into analysis (scene_id, video_id, provider, model, kind, output)
           values ($1, $2, $3, $4, $5, $6)
           returning *`,
          [entry.sceneId ?? null, input.videoId, entry.provider, entry.model, entry.kind, entry.output],
        );

        const row = requireRow(queryResult.rows, 'replaceAnalysisEntries');
        results.push({
          id: String(row.id),
          sceneId: row.scene_id ? String(row.scene_id) : null,
          videoId: String(row.video_id),
          provider: String(row.provider),
          model: String(row.model),
          kind: String(row.kind),
          output: toJsonRecord(row.output),
          createdAt: new Date(String(row.created_at)).toISOString(),
        });
      }

      return results;
    });
  }

  async upsertScript(input: {
    projectId: string;
    videoId?: string | null;
    highLevelSummary?: string;
    storyboard?: unknown;
    sceneScript?: unknown;
    narration?: unknown;
    subtitles?: unknown;
    renderTimeline?: unknown;
    outputJson?: unknown;
  }): Promise<ScriptRecord> {
    const rows = await this.query(
      `insert into scripts (project_id, video_id, high_level_summary, storyboard, scene_script, narration, subtitles, render_timeline, output_json)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (project_id) do update
       set video_id = excluded.video_id,
           high_level_summary = excluded.high_level_summary,
           storyboard = excluded.storyboard,
           scene_script = excluded.scene_script,
           narration = excluded.narration,
           subtitles = excluded.subtitles,
           render_timeline = excluded.render_timeline,
           output_json = excluded.output_json,
           updated_at = now()
       returning *`,
      [
        input.projectId,
        input.videoId ?? null,
        input.highLevelSummary ?? '',
        input.storyboard ?? {},
        input.sceneScript ?? {},
        input.narration ?? {},
        input.subtitles ?? {},
        input.renderTimeline ?? {},
        input.outputJson ?? {},
      ]
    );
    return rowToScript(requireRow(rows, 'upsertScript'));
  }

  async upsertVoice(input: { projectId: string; videoId?: string | null; engine: string; voiceRef?: string | null; settings?: unknown; waveformPath?: string | null; scriptJson?: unknown }): Promise<VoiceRecord> {
    const rows = await this.query(
      `insert into voices (project_id, video_id, engine, voice_ref, settings, waveform_path, script_json)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (project_id, (coalesce(video_id, '00000000-0000-0000-0000-000000000000'::uuid)), engine) do update
       set voice_ref = excluded.voice_ref,
           settings = excluded.settings,
           waveform_path = excluded.waveform_path,
           script_json = excluded.script_json,
           updated_at = now()
       returning *`,
      [input.projectId, input.videoId ?? null, input.engine, input.voiceRef ?? null, input.settings ?? {}, input.waveformPath ?? null, input.scriptJson ?? {}]
    );
    return rowToVoice(requireRow(rows, 'upsertVoice'));
  }

  async upsertRender(input: { projectId: string; videoId?: string | null; composition: string; outputPath: string; resolution: string; fps: number; bitrate: string; status?: ProjectStatus; metadata?: unknown }): Promise<RenderRecord> {
    const rows = await this.query(
      `insert into renders (project_id, video_id, composition, output_path, resolution, fps, bitrate, status, metadata)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (project_id, (coalesce(video_id, '00000000-0000-0000-0000-000000000000'::uuid)), composition) do update
       set output_path = excluded.output_path,
           resolution = excluded.resolution,
           fps = excluded.fps,
           bitrate = excluded.bitrate,
           status = excluded.status,
           metadata = excluded.metadata,
           updated_at = now()
       returning *`,
      [input.projectId, input.videoId ?? null, input.composition, input.outputPath, input.resolution, input.fps, input.bitrate, input.status ?? 'draft', input.metadata ?? {}]
    );
    return rowToRender(requireRow(rows, 'upsertRender'));
  }

  async createAsset(input: { ownerType: string; ownerId: string; kind: string; path: string; mimeType: string; metadata?: unknown }): Promise<AssetRecord> {
    const rows = await this.query(
      `insert into assets (owner_type, owner_id, kind, path, mime_type, metadata)
       values ($1, $2, $3, $4, $5, $6)
       returning *`,
      [input.ownerType, input.ownerId, input.kind, input.path, input.mimeType, input.metadata ?? {}]
    );
    return rowToAsset(requireRow(rows, 'createAsset'));
  }

  async createLog(input: { scope: string; level: LogRecord['level']; message: string; context?: unknown }): Promise<LogRecord> {
    const rows = await this.query(
      `insert into logs (scope, level, message, context)
       values ($1, $2, $3, $4)
       returning *`,
      [input.scope, input.level, input.message, input.context ?? {}]
    );
    return rowToLog(requireRow(rows, 'createLog'));
  }

  async listPipelineArtifacts(videoId: string): Promise<PipelineArtifactRecord[]> {
    const rows = await this.query(
      'select * from pipeline_artifacts where video_id = $1 order by kind asc',
      [videoId],
    );
    return rows.map(rowToPipelineArtifact);
  }

  async getPipelineArtifact(projectId: string, videoId: string, kind: PipelineArtifactKind): Promise<PipelineArtifactRecord | null> {
    const rows = await this.query(
      'select * from pipeline_artifacts where project_id = $1 and video_id = $2 and kind = $3 limit 1',
      [projectId, videoId, kind],
    );
    return rows[0] ? rowToPipelineArtifact(rows[0]) : null;
  }

  async upsertPipelineArtifact(input: {
    projectId: string;
    videoId: string;
    kind: PipelineArtifactKind;
    payload: unknown;
  }): Promise<PipelineArtifactRecord> {
    const rows = await this.query(
      `insert into pipeline_artifacts (project_id, video_id, kind, payload)
       values ($1, $2, $3, $4)
       on conflict (project_id, video_id, kind) do update
       set payload = excluded.payload,
           updated_at = now()
       returning *`,
      [input.projectId, input.videoId, input.kind, input.payload ?? {}],
    );

    return rowToPipelineArtifact(requireRow(rows, 'upsertPipelineArtifact'));
  }
}

export function createSupabaseClient(): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export const database = new DatabaseClient();
