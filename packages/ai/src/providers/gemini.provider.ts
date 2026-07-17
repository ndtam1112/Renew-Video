import { env } from '@studio/config';
import { ProviderUnavailableError } from '@studio/shared';
import type { AIProvider, ImageAnalysisRequest, TextGenerationRequest } from '../types.js';

interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
}

interface GeminiContent {
  role?: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
  promptFeedback?: Record<string, unknown>;
}

function buildPromptContent(request: TextGenerationRequest | ImageAnalysisRequest, imageBase64?: string): GeminiContent[] {
  const content: GeminiContent = {
    role: 'user',
    parts: [],
  };

  content.parts.push({ text: request.prompt });

  if (imageBase64) {
    const mimeType = 'mimeType' in request && request.mimeType ? request.mimeType : 'image/jpeg';
    content.parts.push({
      inlineData: {
        mimeType,
        data: imageBase64,
      },
    });
  }

  return [content];
}

async function postGeminiGenerateContent(
  model: string,
  body: Record<string, unknown>,
  timeoutMs = 120000,
): Promise<GeminiGenerateContentResponse> {
  if (!env.GEMINI_API_KEY) {
    throw new ProviderUnavailableError('GEMINI_API_KEY is not configured.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(
      `${env.GEMINI_BASE_URL}/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      },
    );

    if (!response.ok) {
      const payload = await response.text().catch(() => '');
      throw new ProviderUnavailableError(`Gemini request failed (${response.status}): ${payload.slice(0, 500)}`);
    }

    return (await response.json()) as GeminiGenerateContentResponse;
  } catch (error) {
    if (error instanceof ProviderUnavailableError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new ProviderUnavailableError(`Unable to contact Gemini at ${env.GEMINI_BASE_URL}: ${message}`);
  } finally {
    clearTimeout(timeout);
  }
}

function extractText(response: GeminiGenerateContentResponse): string {
  const parts = response.candidates?.[0]?.content?.parts ?? [];
  return parts
    .map((part) => part.text ?? '')
    .join('')
    .trim();
}

export class GeminiProvider implements AIProvider {
  readonly name = 'gemini';
  readonly model: string;
  readonly capabilities = {
    vision: true,
    structuredJson: true,
  } as const;

  constructor(model = env.GEMINI_MODEL) {
    this.model = model;
  }

  async generateText(request: TextGenerationRequest): Promise<string> {
    const response = await postGeminiGenerateContent(this.model, {
      contents: buildPromptContent(request),
      generationConfig: {
        temperature: request.temperature ?? 0.2,
        maxOutputTokens: request.maxTokens ?? 2048,
        responseMimeType: request.json ? 'application/json' : 'text/plain',
        responseSchema: request.responseSchema,
      },
      systemInstruction: request.systemPrompt ? {
        parts: [{ text: request.systemPrompt }],
      } : undefined,
    });

    return extractText(response);
  }

  async analyzeImage(request: ImageAnalysisRequest): Promise<string> {
    const response = await postGeminiGenerateContent(this.model, {
      contents: buildPromptContent(request, request.imageBase64),
      generationConfig: {
        temperature: request.temperature ?? 0.2,
        maxOutputTokens: request.maxTokens ?? 2048,
        responseMimeType: request.json ? 'application/json' : 'text/plain',
        responseSchema: request.responseSchema,
      },
      systemInstruction: request.systemPrompt ? {
        parts: [{ text: request.systemPrompt }],
      } : undefined,
    });

    return extractText(response);
  }
}
