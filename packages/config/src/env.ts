import { existsSync } from 'node:fs';
import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import { ConfigurationError } from '@studio/shared';

for (const candidate of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '..', '.env'),
  path.resolve(process.cwd(), '..', '..', '.env'),
  path.resolve(process.cwd(), '..', '..', '..', '.env'),
]) {
  if (existsSync(candidate)) {
    loadDotenv({ path: candidate });
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  WEB_PORT: z.coerce.number().int().positive().default(3000),
  SUPABASE_URL: z.string().url().default('http://127.0.0.1:54321'),
  SUPABASE_ANON_KEY: z.string().min(1).default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).default(''),
  DATABASE_URL: z.string().min(1).default('postgresql://postgres:postgres@127.0.0.1:54322/postgres'),
  DATABASE_SSL: z.string().optional().default('false'),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash'),
  GEMINI_BASE_URL: z.string().url().default('https://generativelanguage.googleapis.com/v1beta'),
  OLLAMA_URL: z.string().url().default('http://127.0.0.1:11434'),
  OLLAMA_MODEL: z.string().default('gemma4'),
  OMNIVOICE_SERVICE_URL: z.string().url().default('http://127.0.0.1:8809'),
  OMNIVOICE_ROOT: z.string().optional().default(''),
  OMNIVOICE_REFERENCE_VOICE: z.string().optional().default(''),
  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),
  WHISPER_BACKEND: z.enum(['faster-whisper', 'whisper.cpp']).default('faster-whisper'),
  WHISPER_MODEL: z.string().default('small'),
  WHISPER_DEVICE: z.string().default('cpu'),
  WHISPER_CPP_PATH: z.string().default('whisper-cli'),
  WHISPER_LANGUAGE: z.string().default('auto'),
  OUTPUT_DIR: z.string().default('./storage/output'),
  TEMP_DIR: z.string().default('./storage/tmp'),
  DOWNLOAD_DIR: z.string().default('./storage/downloads'),
  UPLOAD_DIR: z.string().default('./storage/uploads'),
  ASSET_DIR: z.string().default('./storage/assets'),
  REMOTION_OUTDIR: z.string().default('./storage/renders'),
  REMOTION_SERVE_URL: z.string().url().default('http://127.0.0.1:3000'),
  REMOTION_BUNDLE_LOCATION: z.string().default('./apps/web/remotion/entry.tsx'),
  REMOTION_COMPOSITION_ID: z.string().default('SceneSequence'),
  SETTINGS_PATH: z.string().default('./storage/settings.json'),
  BULLMQ_PREFIX: z.string().default('studio'),
});

export type StudioEnv = z.infer<typeof envSchema>;

export function loadEnv(): StudioEnv {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`).join('; ');
    throw new ConfigurationError(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}

export const env = loadEnv();
