import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from './env.js';

export interface RuntimeSettings {
  aiModel: string;
  whisperModel: string;
  resolution: '1080p' | '1440p' | '4k';
  fps: number;
  bitrate: string;
  voiceEngine: string;
  subtitleStyle: string;
  outputFormat: 'mp4' | 'mov' | 'webm';
}

const DEFAULT_SETTINGS: RuntimeSettings = {
  aiModel: env.GEMINI_MODEL,
  whisperModel: env.WHISPER_MODEL,
  resolution: '1080p',
  fps: 30,
  bitrate: '12M',
  voiceEngine: 'omnivoice',
  subtitleStyle: 'bold-gradient',
  outputFormat: 'mp4',
};

export class SettingsStore {
  constructor(private readonly filePath = env.SETTINGS_PATH) {}

  async load(): Promise<RuntimeSettings> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<RuntimeSettings>;
      return { ...DEFAULT_SETTINGS, ...parsed };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  async save(settings: RuntimeSettings): Promise<RuntimeSettings> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(settings, null, 2), 'utf8');
    return settings;
  }
}

export const settingsStore = new SettingsStore();
export function defaultRuntimeSettings(): RuntimeSettings {
  return { ...DEFAULT_SETTINGS };
}
