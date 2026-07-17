import { env } from '@studio/config';
import { ProviderUnavailableError } from '@studio/shared';
import type { AIProvider, ImageAnalysisRequest, TextGenerationRequest } from '../types.js';

interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[];
}

interface OllamaChatResponse {
  message?: {
    role: string;
    content: string;
  };
  response?: string;
}

async function postOllamaChat(body: Record<string, unknown>, timeoutMs = 120000): Promise<OllamaChatResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${env.OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stream: false, ...body }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const payload = await response.text().catch(() => '');
      throw new ProviderUnavailableError(`Ollama request failed (${response.status}): ${payload.slice(0, 500)}`);
    }

    return (await response.json()) as OllamaChatResponse;
  } catch (error) {
    if (error instanceof ProviderUnavailableError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new ProviderUnavailableError(`Unable to contact Ollama at ${env.OLLAMA_URL}: ${message}`);
  } finally {
    clearTimeout(timeout);
  }
}

function buildMessages(request: TextGenerationRequest | ImageAnalysisRequest, imageBase64?: string): OllamaChatMessage[] {
  const messages: OllamaChatMessage[] = [];
  if (request.systemPrompt) {
    messages.push({ role: 'system', content: request.systemPrompt });
  }
  if (imageBase64) {
    messages.push({ role: 'user', content: request.prompt, images: [imageBase64] });
  } else {
    messages.push({ role: 'user', content: request.prompt });
  }
  return messages;
}

export class GemmaProvider implements AIProvider {
  readonly name = 'gemma';
  readonly model: string;
  readonly capabilities = {
    vision: true,
    structuredJson: true,
  } as const;

  constructor(model = env.OLLAMA_MODEL) {
    this.model = model;
  }

  async generateText(request: TextGenerationRequest): Promise<string> {
    const response = await postOllamaChat({
      model: this.model,
      messages: buildMessages(request),
      options: {
        temperature: request.temperature ?? 0.2,
        num_predict: request.maxTokens ?? 2048,
      },
      format: request.json ? 'json' : undefined,
    });

    return response.message?.content ?? response.response ?? '';
  }

  async analyzeImage(request: ImageAnalysisRequest): Promise<string> {
    const response = await postOllamaChat({
      model: this.model,
      messages: buildMessages(request, request.imageBase64),
      options: {
        temperature: request.temperature ?? 0.2,
        num_predict: request.json ? request.maxTokens ?? 2048 : 1024,
      },
      format: request.json ? 'json' : undefined,
    });

    return response.message?.content ?? response.response ?? '';
  }
}
