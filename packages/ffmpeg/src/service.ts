import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { env } from '@studio/config';
import { PipelineError } from '@studio/shared';
import type { VideoMetadata } from '@studio/shared';

export interface FfmpegRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface ExtractFramesOptions {
  fps?: number;
  quality?: number;
}

export interface CompressOptions {
  crf?: number;
  preset?: string;
}

function spawnCommand(binary: string, args: string[], options: { cwd?: string } = {}): Promise<FfmpegRunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      cwd: options.cwd,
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

    child.on('error', (error) => reject(error));
    child.on('close', (exitCode) => {
      if (exitCode === 0) {
        resolve({ exitCode: 0, stdout, stderr });
        return;
      }
      reject(new PipelineError(`ffmpeg command failed with exit code ${exitCode ?? -1}: ${stderr.slice(-2000)}`));
    });
  });
}

async function createConcatList(inputs: string[]): Promise<string> {
  const tempDir = await mkdtemp(path.join(tmpdir(), 'studio-concat-'));
  const filePath = path.join(tempDir, 'concat.txt');
  const body = inputs.map((input) => `file '${input.replace(/'/g, "'\\''").replace(/\\/g, '/')}'`).join('\n');
  await writeFile(filePath, body, 'utf8');
  return filePath;
}

export class FfmpegService {
  constructor(
    private readonly ffmpegPath = env.FFMPEG_PATH,
    private readonly ffprobePath = env.FFPROBE_PATH,
  ) {}

  async probe(inputPath: string): Promise<VideoMetadata> {
    const result = await spawnCommand(this.ffprobePath, [
      '-v', 'error',
      '-show_entries', 'format=duration,size,bit_rate:stream=index,codec_name,codec_type,width,height,avg_frame_rate,sample_rate,channels',
      '-of', 'json',
      inputPath,
    ]);

    const payload = JSON.parse(result.stdout || '{}') as {
      streams?: Array<Record<string, unknown>>;
      format?: Record<string, unknown>;
    };

    const streams = payload.streams ?? [];
    const videoStream = streams.find((stream) => stream.codec_type === 'video') ?? {};
    const audioStream = streams.find((stream) => stream.codec_type === 'audio') ?? {};
    const durationSeconds = Number(payload.format?.duration ?? 0);
    const fpsRaw = String(videoStream.avg_frame_rate ?? '0/1');
    const [fpsNumRaw, fpsDenRaw] = fpsRaw.split('/').map((part) => Number(part || 1)) as [number | undefined, number | undefined];
    const fpsNum = fpsNumRaw ?? 0;
    const fpsDen = fpsDenRaw ?? 0;
    const fps = Number.isFinite(fpsNum) && Number.isFinite(fpsDen) && fpsDen !== 0 ? fpsNum / fpsDen : 0;

    return {
      durationMs: Math.round(durationSeconds * 1000),
      width: Number(videoStream.width ?? 0),
      height: Number(videoStream.height ?? 0),
      fps,
      codec: String(videoStream.codec_name ?? ''),
      bitrate: payload.format?.bit_rate ? Number(payload.format.bit_rate) : null,
      audioCodec: audioStream.codec_name ? String(audioStream.codec_name) : null,
      audioChannels: audioStream.channels ? Number(audioStream.channels) : null,
      audioSampleRate: audioStream.sample_rate ? Number(audioStream.sample_rate) : null,
      format: String(payload.format?.format_name ?? ''),
      sizeBytes: payload.format?.size ? Number(payload.format.size) : null,
    };
  }

  async normalize(inputPath: string, outputPath: string): Promise<void> {
    await spawnCommand(this.ffmpegPath, [
      '-y',
      '-i', inputPath,
      '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
      outputPath,
    ]);
  }

  async extractAudio(inputPath: string, outputPath: string, codec = 'pcm_s16le'): Promise<void> {
    await spawnCommand(this.ffmpegPath, [
      '-y',
      '-i', inputPath,
      '-vn',
      '-acodec', codec,
      outputPath,
    ]);
  }

  async extractFrames(inputPath: string, outputPattern: string, options: ExtractFramesOptions = {}): Promise<void> {
    const fps = options.fps ?? 1;
    const quality = options.quality ?? 2;
    await spawnCommand(this.ffmpegPath, [
      '-y',
      '-i', inputPath,
      '-vf', `fps=${fps}`,
      '-q:v', String(quality),
      outputPattern,
    ]);
  }

  async mergeAudio(inputPaths: string[], outputPath: string): Promise<void> {
    if (inputPaths.length === 0) {
      throw new PipelineError('mergeAudio requires at least one input path');
    }

    const concatList = await createConcatList(inputPaths);
    try {
      await spawnCommand(this.ffmpegPath, [
        '-y',
        '-f', 'concat',
        '-safe', '0',
        '-i', concatList,
        '-c', 'copy',
        outputPath,
      ]);
    } finally {
      await rm(path.dirname(concatList), { recursive: true, force: true });
    }
  }

  async render(inputPath: string, outputPath: string, args: string[] = []): Promise<void> {
    await spawnCommand(this.ffmpegPath, ['-y', '-i', inputPath, ...args, outputPath]);
  }

  async compress(inputPath: string, outputPath: string, options: CompressOptions = {}): Promise<void> {
    const crf = options.crf ?? 23;
    const preset = options.preset ?? 'medium';
    await spawnCommand(this.ffmpegPath, [
      '-y',
      '-i', inputPath,
      '-c:v', 'libx264',
      '-preset', preset,
      '-crf', String(crf),
      '-c:a', 'aac',
      '-b:a', '192k',
      outputPath,
    ]);
  }

  async ensureExists(): Promise<boolean> {
    return existsSync(this.ffmpegPath) || this.ffmpegPath === 'ffmpeg';
  }

  async readFileText(filePath: string): Promise<string> {
    return readFile(filePath, 'utf8');
  }

  async readMetadata(inputPath: string): Promise<VideoMetadata> {
    return this.probe(inputPath);
  }
}

export const ffmpeg = new FfmpegService();
