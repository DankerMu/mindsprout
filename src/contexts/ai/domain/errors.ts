// Terminal error codes of a generation (design D5). `timeout` is raised by `generate`, not by a
// provider, so it has no provider error class.
export type ProviderErrorCode = 'timeout' | 'provider-error' | 'invalid-output' | 'refused';

// Messages are internal diagnostics: never put model output, provider bodies, keys or the topic
// in them (ai-provider "Errors never leak provider detail or user input").
abstract class ProviderError extends Error {
  abstract readonly code: ProviderErrorCode;
}

// Model output failed validation (schema, unknown parent, duplicate temporary id). Never repaired.
export class ProviderOutputError extends ProviderError {
  override readonly name = 'ProviderOutputError';
  override readonly code = 'invalid-output';
}

// Transport or HTTP failure talking to the provider.
export class ProviderTransportError extends ProviderError {
  override readonly name = 'ProviderTransportError';
  override readonly code = 'provider-error';
}

// The provider refused to answer. Not retried (design D5).
export class ProviderRefusedError extends ProviderError {
  override readonly name = 'ProviderRefusedError';
  override readonly code = 'refused';
}

const MATERIAL_CODES = ['vision-unavailable', 'material-incomplete', 'material-too-large'] as const;
export type MaterialErrorCode = (typeof MATERIAL_CODES)[number];

// A material task can fail without a provider failure. Never retry this signal as bad tool JSON.
export class MaterialError extends Error {
  override readonly name = 'MaterialError';
  readonly #code: MaterialErrorCode | undefined;

  constructor(code: MaterialErrorCode) {
    super('Material processing failed');
    this.#code = MATERIAL_CODES.find((known) => known === code);
  }

  // A thrown provider object can carry an arbitrary public code or even share the prototype.
  static codeOf(error: unknown): MaterialErrorCode | undefined {
    return error instanceof MaterialError && #code in error ? error.#code : undefined;
  }
}
