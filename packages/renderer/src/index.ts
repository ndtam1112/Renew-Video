import { existsSync } from 'node:fs';
import { env } from '@studio/config';
import { PipelineError } from '@studio/shared';

export interface RenderCompositionInput {
  bundleLocation: string;
  compositionId: string;
  serveUrl: string;
  outputLocation: string;
  codec?: 'h264' | 'h265' | 'prores';
  inputProps?: Record<string, unknown>;
  fps?: number;
  width?: number;
  height?: number;
}

export interface RenderVideoOptions {
  crf?: number;
  preset?: string;
  pixelFormat?: string;
}

export interface RenderVideoResult {
  outputLocation: string;
}

export async function renderComposition(input: RenderCompositionInput, options: RenderVideoOptions = {}): Promise<RenderVideoResult> {
  if (!existsSync(input.bundleLocation)) {
    throw new PipelineError(`Remotion bundle not found at ${input.bundleLocation}`);
  }

  const { renderMedia } = await import('@remotion/renderer');

  await renderMedia({
    serveUrl: input.serveUrl,
    composition: input.compositionId,
    codec: input.codec ?? 'h264',
    outputLocation: input.outputLocation,
    inputProps: input.inputProps ?? {},
    fps: input.fps,
    width: input.width,
    height: input.height,
    crf: options.crf ?? 18,
    x264Preset: options.preset ?? 'medium',
    pixelFormat: options.pixelFormat ?? 'yuv420p',
  } as any);

  return { outputLocation: input.outputLocation };
}

export function defaultRenderSettings() {
  return {
    fps: 30,
    width: 1920,
    height: 1080,
    outputDir: env.REMOTION_OUTDIR,
  };
}
