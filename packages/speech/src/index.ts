import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { env } from '@studio/config';
import { ProviderUnavailableError } from '@studio/shared';

export interface TranscriptWord {
  word: string;
  startMs: number;
  endMs: number;
  probability?: number | undefined;
}

export interface TranscriptSegment {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
  words: TranscriptWord[];
}

export interface TranscriptResult {
  language: string;
  text: string;
  segments: TranscriptSegment[];
  engine: 'faster-whisper' | 'whisper.cpp';
}

export interface SpeechRecognizer {
  transcribe(audioPath: string): Promise<TranscriptResult>;
  healthCheck(): Promise<boolean>;
}

function spawnProcess(command: string, args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve({ stdout, stderr, code: 0 });
        return;
      }
      reject(new Error(stderr || `Process failed with code ${code ?? -1}`));
    });
  });
}

async function tryFasterWhisper(audioPath: string): Promise<TranscriptResult> {
  const python = String.raw`
import json
import sys

audio_path = sys.argv[1]
model_name = sys.argv[2]
device = sys.argv[3]
language = sys.argv[4] if sys.argv[4] != 'auto' else None

from faster_whisper import WhisperModel
model = WhisperModel(model_name, device=device, compute_type='int8')
segments, info = model.transcribe(audio_path, language=language, word_timestamps=True, vad_filter=True)
result = {
    "language": getattr(info, "language", "unknown"),
    "text": "",
    "segments": []
}
all_text = []
for idx, seg in enumerate(segments):
    words = []
    if getattr(seg, "words", None):
        for word in seg.words:
            words.append({
                "word": word.word,
                "startMs": int(word.start * 1000),
                "endMs": int(word.end * 1000),
                "probability": getattr(word, "probability", None)
            })
    segment_text = seg.text.strip()
    result["segments"].append({
        "id": idx,
        "startMs": int(seg.start * 1000),
        "endMs": int(seg.end * 1000),
        "text": segment_text,
        "words": words
    })
    all_text.append(segment_text)
result["text"] = " ".join([part for part in all_text if part]).strip()
print(json.dumps(result))
`;

  const result = await spawnProcess('python', ['-c', python, audioPath, env.WHISPER_MODEL, env.WHISPER_DEVICE, env.WHISPER_LANGUAGE]);
  return JSON.parse(result.stdout) as TranscriptResult;
}

async function tryWhisperCpp(audioPath: string): Promise<TranscriptResult> {
  const command = env.WHISPER_CPP_PATH;
  if (!existsSync(command) && command !== 'whisper-cli') {
    throw new ProviderUnavailableError(`Whisper.cpp binary not found at ${command}`);
  }

  const result = await spawnProcess(command, [
    '-m', env.WHISPER_MODEL,
    '-f', audioPath,
    '--output-json',
    '--output-format', 'json',
    '--language', env.WHISPER_LANGUAGE === 'auto' ? 'en' : env.WHISPER_LANGUAGE,
    '--translate', '0',
  ]);

  const payload = JSON.parse(result.stdout) as {
    language?: string;
    text?: string;
    segments?: Array<{
      id?: number;
      start?: number;
      end?: number;
      text?: string;
      words?: Array<{ word?: string; start?: number; end?: number; probability?: number }>;
    }>;
  };

  return {
    language: payload.language ?? 'unknown',
    text: payload.text ?? '',
    segments: (payload.segments ?? []).map((segment, index) => ({
      id: segment.id ?? index,
      startMs: Math.round((segment.start ?? 0) * 1000),
      endMs: Math.round((segment.end ?? 0) * 1000),
      text: segment.text ?? '',
      words: (segment.words ?? []).map((word) => ({
        word: word.word ?? '',
        startMs: Math.round((word.start ?? 0) * 1000),
        endMs: Math.round((word.end ?? 0) * 1000),
        probability: word.probability,
      })),
    })),
    engine: 'whisper.cpp',
  };
}

export class LocalSpeechRecognizer implements SpeechRecognizer {
  async transcribe(audioPath: string): Promise<TranscriptResult> {
    if (env.WHISPER_BACKEND === 'faster-whisper') {
      const result = await tryFasterWhisper(audioPath);
      return { ...result, engine: 'faster-whisper' };
    }

    return tryWhisperCpp(audioPath);
  }

  async healthCheck(): Promise<boolean> {
    if (env.WHISPER_BACKEND === 'faster-whisper') {
      try {
        await spawnProcess('python', ['-c', 'import faster_whisper']);
        return true;
      } catch {
        try {
          await spawnProcess(env.WHISPER_CPP_PATH, ['--help']);
          return true;
        } catch {
          return false;
        }
      }
    }

    try {
      await spawnProcess(env.WHISPER_CPP_PATH, ['--help']);
      return true;
    } catch {
      try {
        await spawnProcess('python', ['-c', 'import faster_whisper']);
        return true;
      } catch {
        return false;
      }
    }
  }
}

export function hasAudioFile(pathLike: string): boolean {
  return existsSync(pathLike);
}
