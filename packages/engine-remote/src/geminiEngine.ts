import {
  GEMINI_FREE_TIER_MODELS,
  type ChatEngine,
  type ChatMessageInput,
  type ChatToken,
  type EngineCapabilities,
  type GenRequest,
  type ToolCallRequest,
  type ToolDefinition,
} from '@raven/contracts';
import {
  isAbortError,
  normalizeRemoteHttpError,
  RemoteEngineError,
  stripDataUriPrefix,
} from './errors';
import { iterateSseEvents } from './sse';

export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export interface GeminiEngineOptions {
  apiKey: string;
  modelId?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
  inlineData?: {
    mimeType: string;
    data: string;
  };
  functionCall?: {
    name?: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiSseChunk {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

function mapGeminiFinishReason(
  reason: string | undefined,
  hadToolCalls: boolean
): ChatToken['finishReason'] {
  if (hadToolCalls) return 'tool_calls';
  switch (reason) {
    case 'MAX_TOKENS':
      return 'length';
    case 'STOP':
    case undefined:
      return 'stop';
    default:
      return 'stop';
  }
}

function toGeminiPayload(
  messages: ChatMessageInput[],
  allowVision: boolean,
  req: GenRequest
): Record<string, unknown> {
  const systemParts: string[] = [];
  const contents: GeminiContent[] = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      if (msg.content.trim()) systemParts.push(msg.content.trim());
      continue;
    }

    if (msg.role === 'tool') {
      contents.push({
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: msg.toolName ?? 'tool',
              response: { result: msg.content },
            },
          },
        ],
      });
      continue;
    }

    const parts: GeminiPart[] = [];
    if (allowVision && msg.images && msg.images.length > 0) {
      for (const img of msg.images) {
        if (img.base64) {
          parts.push({
            inlineData: {
              mimeType: img.mimeType,
              data: stripDataUriPrefix(img.base64),
            },
          });
        }
      }
    }
    if (msg.content.length > 0) {
      parts.push({ text: msg.content });
    }
    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      for (const tc of msg.toolCalls) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(tc.argumentsJson) as Record<string, unknown>;
        } catch {
          parsedArgs = {};
        }
        parts.push({
          functionCall: {
            name: tc.name,
            args: parsedArgs,
          },
        });
      }
    }

    if (parts.length > 0) {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts,
      });
    }
  }

  const generationConfig: Record<string, unknown> = {};
  if (req.maxTokens !== undefined) generationConfig.maxOutputTokens = req.maxTokens;
  if (req.temperature !== undefined) generationConfig.temperature = req.temperature;
  if (req.topP !== undefined) generationConfig.topP = req.topP;
  if (req.jsonSchema) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseJsonSchema = req.jsonSchema;
  }
  if (req.enableThinking) {
    generationConfig.thinkingConfig = {
      includeThoughts: true,
      ...(req.thinkingBudgetTokens !== undefined
        ? { thinkingBudget: req.thinkingBudgetTokens }
        : {}),
    };
  }

  const body: Record<string, unknown> = {
    contents,
  };
  if (systemParts.length > 0) {
    body.systemInstruction = {
      parts: [{ text: systemParts.join('\n\n') }],
    };
  }
  if (Object.keys(generationConfig).length > 0) {
    body.generationConfig = generationConfig;
  }
  if (req.tools && req.tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: req.tools.map((t: ToolDefinition) => ({
          name: t.name,
          description: t.description,
          parameters: t.parametersSchema,
        })),
      },
    ];
  }

  return body;
}

export class GeminiEngine implements ChatEngine {
  readonly kind = 'remote' as const;
  readonly provider = 'gemini' as const;

  private apiKey: string;
  private modelId: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private activeController: AbortController | null = null;

  constructor(options: GeminiEngineOptions) {
    this.apiKey = options.apiKey.trim();
    this.modelId = options.modelId ?? GEMINI_FREE_TIER_MODELS[0]!.id;
    this.baseUrl = (options.baseUrl ?? DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
  }

  get capabilities(): EngineCapabilities {
    const info = GEMINI_FREE_TIER_MODELS.find((m) => m.id === this.modelId);
    return {
      vision: info?.supportsVision ?? true,
      tools: info?.supportsTools ?? true,
      maxCtx: info?.maxCtx ?? 1_048_576,
    };
  }

  setApiKey(apiKey: string): void {
    this.apiKey = apiKey.trim();
  }

  setModel(modelId: string): void {
    this.modelId = modelId;
  }

  async tokenize(text: string): Promise<number> {
    const len = text.trim().length;
    return len === 0 ? 0 : Math.max(1, Math.ceil(len / 3.6));
  }

  stop(): void {
    this.activeController?.abort();
  }

  async *generate(req: GenRequest): AsyncIterable<ChatToken> {
    if (!this.apiKey) {
      throw new RemoteEngineError(
        'missing_api_key',
        'gemini',
        'Gemini API key is missing. Add your key in Settings › Cloud BYOK.'
      );
    }

    this.stop();
    const controller = new AbortController();
    this.activeController = controller;

    const targetModel = req.modelId ?? this.modelId;
    const modelCaps =
      GEMINI_FREE_TIER_MODELS.find((m) => m.id === targetModel)?.supportsVision ??
      this.capabilities.vision;
    const url = `${this.baseUrl}/models/${encodeURIComponent(targetModel)}:streamGenerateContent?alt=sse`;
    const payload = toGeminiPayload(req.messages, modelCaps, req);

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      this.activeController = null;
      if (controller.signal.aborted || isAbortError(err)) {
        yield { text: '', done: true, finishReason: 'cancelled' };
        return;
      }
      throw new RemoteEngineError(
        'network_error',
        'gemini',
        `Network error reaching Gemini: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    if (!response.ok) {
      this.activeController = null;
      const errText = await response.text().catch(() => '');
      throw normalizeRemoteHttpError('gemini', response.status, errText);
    }

    let promptTokens = 0;
    let completionTokens = 0;
    let lastFinishReason: string | undefined;
    const collectedToolCalls: ToolCallRequest[] = [];

    try {
      for await (const rawEvent of iterateSseEvents(response, controller.signal)) {
        let chunk: GeminiSseChunk;
        try {
          chunk = JSON.parse(rawEvent) as GeminiSseChunk;
        } catch {
          continue;
        }

        if (chunk.usageMetadata) {
          promptTokens = chunk.usageMetadata.promptTokenCount ?? promptTokens;
          const outTok =
            (chunk.usageMetadata.candidatesTokenCount ?? 0) +
            (chunk.usageMetadata.thoughtsTokenCount ?? 0);
          if (outTok > 0) completionTokens = outTok;
        }

        const candidate = chunk.candidates?.[0];
        if (candidate?.finishReason) {
          lastFinishReason = candidate.finishReason;
        }

        const parts = candidate?.content?.parts ?? [];
        for (const part of parts) {
          if (part.thought && part.text) {
            yield { text: '', reasoningText: part.text };
          } else if (part.text) {
            yield { text: part.text };
          } else if (part.functionCall?.name) {
            collectedToolCalls.push({
              id: `gem_call_${collectedToolCalls.length + 1}`,
              name: part.functionCall.name,
              argumentsJson: JSON.stringify(part.functionCall.args ?? {}),
            });
          }
        }
      }

      if (controller.signal.aborted) {
        yield { text: '', done: true, finishReason: 'cancelled' };
        return;
      }

      yield {
        text: '',
        done: true,
        ...(collectedToolCalls.length > 0 ? { toolCalls: collectedToolCalls } : {}),
        ...(promptTokens > 0 || completionTokens > 0
          ? { usage: { promptTokens, completionTokens } }
          : {}),
        finishReason: mapGeminiFinishReason(lastFinishReason, collectedToolCalls.length > 0),
      };
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        yield { text: '', done: true, finishReason: 'cancelled' };
        return;
      }
      throw err instanceof RemoteEngineError
        ? err
        : new RemoteEngineError(
            'network_error',
            'gemini',
            `Gemini stream interrupted: ${err instanceof Error ? err.message : String(err)}`
          );
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }
}

export async function validateGeminiKey(
  apiKey: string,
  options?: { baseUrl?: string; fetchFn?: typeof fetch }
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { ok: false, error: 'API key is empty.' };
  }
  const baseUrl = (options?.baseUrl ?? DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, '');
  const fetchFn = options?.fetchFn ?? fetch;
  try {
    const resp = await fetchFn(`${baseUrl}/models?pageSize=1`, {
      method: 'GET',
      headers: { 'x-goog-api-key': trimmed },
    });
    if (resp.ok) return { ok: true };
    const text = await resp.text().catch(() => '');
    return { ok: false, error: normalizeRemoteHttpError('gemini', resp.status, text).message };
  } catch (err) {
    return {
      ok: false,
      error: `Network error verifying Gemini key: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
