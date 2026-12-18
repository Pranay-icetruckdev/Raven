export type RemoteProvider = 'gemini' | 'groq';

export type RemoteErrorCode =
  | 'missing_api_key'
  | 'invalid_api_key'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'model_not_found'
  | 'bad_request'
  | 'network_error'
  | 'upstream_error'
  | 'aborted';

export class RemoteEngineError extends Error {
  readonly code: RemoteErrorCode;
  readonly provider: RemoteProvider;
  readonly status?: number;

  constructor(
    code: RemoteErrorCode,
    provider: RemoteProvider,
    message: string,
    status?: number
  ) {
    super(message);
    this.name = 'RemoteEngineError';
    this.code = code;
    this.provider = provider;
    this.status = status;
  }
}

export function extractUpstreamErrorMessage(rawBody: string): string | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: unknown; status?: unknown; code?: unknown } | string;
      message?: unknown;
    };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
    if (parsed.error && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
      return parsed.error.message.trim();
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim();
    }
  } catch {
    // Fall back to sanitized text snippet
  }
  return trimmed.slice(0, 220);
}

export function normalizeRemoteHttpError(
  provider: RemoteProvider,
  status: number,
  rawBody: string
): RemoteEngineError {
  const providerLabel = provider === 'gemini' ? 'Gemini' : 'Groq';
  const detail = extractUpstreamErrorMessage(rawBody);
  const lower = (detail ?? '').toLowerCase();

  if (status === 401 || status === 403 || lower.includes('api key not valid') || lower.includes('invalid api key')) {
    return new RemoteEngineError(
      'invalid_api_key',
      provider,
      `${providerLabel} rejected the API key (${status}). Check your key in Settings › Cloud BYOK.`,
      status
    );
  }

  if (status === 429) {
    const isQuota = lower.includes('quota') || lower.includes('billing') || lower.includes('exhausted');
    return new RemoteEngineError(
      isQuota ? 'quota_exceeded' : 'rate_limited',
      provider,
      `${providerLabel} rate limit or free-tier quota reached (429). ${detail ? detail : 'Try again in a moment.'}`,
      status
    );
  }

  if (status === 404) {
    return new RemoteEngineError(
      'model_not_found',
      provider,
      `${providerLabel} could not find the selected model (404). ${detail ?? 'Switch model in Settings.'}`,
      status
    );
  }

  if (status >= 400 && status < 500) {
    return new RemoteEngineError(
      'bad_request',
      provider,
      `${providerLabel} request error (${status}): ${detail ?? 'Bad request.'}`,
      status
    );
  }

  return new RemoteEngineError(
    'upstream_error',
    provider,
    `${providerLabel} service error (${status}): ${detail ?? 'Temporary upstream failure.'}`,
    status
  );
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof Error && err.name === 'AbortError') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /aborted|abort/i.test(msg);
}

export function stripDataUriPrefix(raw: string): string {
  const idx = raw.indexOf('base64,');
  return idx !== -1 ? raw.slice(idx + 7) : raw;
}
