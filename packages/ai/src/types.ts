export interface AIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface TextGenerationRequest {
  systemPrompt?: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
  json?: boolean;
  responseSchema?: Record<string, unknown>;
}

export interface ImageAnalysisRequest {
  systemPrompt?: string;
  prompt: string;
  imageBase64: string;
  mimeType?: string;
  temperature?: number;
  maxTokens?: number;
  json?: boolean;
  responseSchema?: Record<string, unknown>;
}

export interface AIProviderCapabilities {
  vision: boolean;
  structuredJson: boolean;
}

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  readonly capabilities: AIProviderCapabilities;
  generateText(request: TextGenerationRequest): Promise<string>;
  analyzeImage(request: ImageAnalysisRequest): Promise<string>;
}
