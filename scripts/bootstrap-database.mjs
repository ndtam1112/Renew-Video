import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import { Pool } from 'pg';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

for (const candidate of [path.resolve(rootDir, '.env'), path.resolve(rootDir, '..', '.env')]) {
  if (existsSync(candidate)) {
    loadDotenv({ path: candidate });
  }
}

const schemaPath = path.resolve(rootDir, 'packages/database/sql/init.sql');
const schemaSql = await readFile(schemaPath, 'utf8');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
});

const requiredColumns = [
  ['projects', ['name', 'source_type', 'source_url', 'settings']],
  ['videos', ['source_uri', 'metadata', 'status']],
  ['scenes', ['video_id', 'scene_index', 'detailed_description']],
  ['scripts', ['high_level_summary', 'render_timeline', 'output_json']],
  ['pipeline_artifacts', ['project_id', 'video_id', 'kind', 'payload']],
];

async function hasColumns(tableName, columnNames) {
  const res = await pool.query(
    `select column_name
     from information_schema.columns
     where table_schema = 'public' and table_name = $1`,
    [tableName]
  );
  const present = new Set(res.rows.map((row) => row.column_name));
  return columnNames.every((column) => present.has(column));
}

async function schemaLooksCurrent() {
  for (const [tableName, columns] of requiredColumns) {
    if (!(await hasColumns(tableName, columns))) {
      return false;
    }
  }
  return true;
}

try {
  const current = await schemaLooksCurrent();
  if (!current) {
    console.log('[db:init] Legacy schema detected, rebuilding local tables');
    await pool.query(`
      drop table if exists
        analysis,
        assets,
        frames,
        jobs,
        logs,
        renders,
        scenes,
        scripts,
        voices,
        videos,
        projects
      cascade;
    `);
  }

  await pool.query(schemaSql);
  console.log(`[db:init] Applied schema from ${schemaPath}`);
} catch (error) {
  console.error('[db:init] Failed to apply schema');
  console.error(error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
