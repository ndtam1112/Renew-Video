import { existsSync } from 'node:fs';
import path from 'node:path';
import { env } from '@studio/config';
import { ProviderUnavailableError } from '@studio/shared';

export interface TtsSynthesisResult {
  audioBuffer: Buffer;
  sampleRate: number;
  mimeType: string;
  provider: string;
}

export interface TtsRequest {
  text: string;
  voiceRef?: string | null;
}

export interface TtsProvider {
  readonly name: string;
  synthesize(request: TtsRequest): Promise<TtsSynthesisResult>;
  healthCheck(): Promise<boolean>;
}

async function readAudioResponse(response: Response): Promise<Buffer> {
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export class OmniVoiceAdapter implements TtsProvider {
  readonly name = 'omnivoice';
  readonly sampleRate = 24_000;

  constructor(
    private readonly serviceUrl = env.OMNIVOICE_SERVICE_URL,
    private readonly referenceVoice = env.OMNIVOICE_REFERENCE_VOICE || null,
    private readonly omnivoiceRoot = env.OMNIVOICE_ROOT || null,
  ) {}

  private resolveReferenceVoice(override?: string | null): string | null {
    const candidate = override ?? this.referenceVoice;
    if (!candidate) {
      return null;
    }
    if (path.isAbsolute(candidate)) {
      return candidate;
    }
    return this.omnivoiceRoot ? path.join(this.omnivoiceRoot, candidate) : candidate;
  }

  async synthesize(request: TtsRequest): Promise<TtsSynthesisResult> {
    const text = request.text.trim();
    if (!text) {
      throw new ProviderUnavailableError('OmniVoice synthesis requires non-empty text');
    }

    const referenceVoice = this.resolveReferenceVoice(request.voiceRef);
    const response = await fetch(`${this.serviceUrl}/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        ...(referenceVoice ? { voice_ref: referenceVoice } : {}),
      }),
    });

    if (!response.ok) {
      const payload = await response.text().catch(() => '');
      throw new ProviderUnavailableError(`OmniVoice synthesize failed (${response.status}): ${payload.slice(0, 500)}`);
    }

    return {
      audioBuffer: await readAudioResponse(response),
      sampleRate: this.sampleRate,
      mimeType: 'audio/wav',
      provider: this.name,
    };
  }

  async healthCheck(): Promise<boolean> {
    try {
      const response = await fetch(`${this.serviceUrl}/health`);
      return response.ok;
    } catch {
      return false;
    }
  }
}

export function hasReferenceVoice(pathLike: string | null): boolean {
  if (!pathLike) {
    return false;
  }
  return existsSync(pathLike);
}
