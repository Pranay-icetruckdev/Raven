import { GeminiEngine, validateGeminiKey } from './geminiEngine';
import { GroqEngine, validateGroqKey } from './groqEngine';
import type { RemoteProvider } from './errors';

export interface CreateRemoteEngineOptions {
  provider: RemoteProvider;
  apiKey: string;
  modelId?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

export function createRemoteEngine(
  options: CreateRemoteEngineOptions
): GeminiEngine | GroqEngine {
  if (options.provider === 'gemini') {
    return new GeminiEngine(options);
  }
  return new GroqEngine(options);
}

export async function validateRemoteApiKey(params: {
  provider: RemoteProvider;
  apiKey: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  if (params.provider === 'gemini') {
    return validateGeminiKey(params.apiKey, {
      baseUrl: params.baseUrl,
      fetchFn: params.fetchFn,
    });
  }
  return validateGroqKey(params.apiKey, {
    baseUrl: params.baseUrl,
    fetchFn: params.fetchFn,
  });
}
