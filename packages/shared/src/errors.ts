export class StudioError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
    this.name = 'StudioError';
  }
}

export class ConfigurationError extends StudioError {
  constructor(message: string, options?: { cause?: unknown }) {
    super('CONFIGURATION_ERROR', message, options);
    this.name = 'ConfigurationError';
  }
}

export class ProviderUnavailableError extends StudioError {
  constructor(message: string, options?: { cause?: unknown }) {
    super('PROVIDER_UNAVAILABLE', message, options);
    this.name = 'ProviderUnavailableError';
  }
}

export class PipelineError extends StudioError {
  constructor(message: string, options?: { cause?: unknown }) {
    super('PIPELINE_ERROR', message, options);
    this.name = 'PipelineError';
  }
}
