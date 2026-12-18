import {
  GROQ_FREE_TIER_DEFAULT_MODELS,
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

export const DEFAULT_GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

export interface GroqEngineOptions {
  apiKey: string;
  modelId?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | OpenAiContentPart[];
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

interface GroqSseChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      reasoning?: string | null;
      reasoning_content?: string | null;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
      }>;
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

class InlineThinkSplitter {
  private insideThink = false;
  private buffer = '';

  push(chunk: string): { text: string; reasoning: string } {
    this.buffer += chunk;
    let outText = '';
    let outReasoning = '';

    while (this.buffer.length > 0) {
      if (!this.insideThink) {
        const openIdx = this.buffer.indexOf('<think>');
        if (openIdx === -1) {
          const safeLen = Math.max(0, this.buffer.length - 6);
          if (safeLen > 0) {
            outText += this.buffer.slice(0, safeLen);
            this.buffer = this.buffer.slice(safeLen);
          }
          break;
        }
        outText += this.buffer.slice(0, openIdx);
        this.buffer = this.buffer.slice(openIdx + 7);
        this.insideThink = true;
      } else {
        const closeIdx = this.buffer.indexOf('</think>');
        if (closeIdx === -1) {
          const safeLen = Math.max(0, this.buffer.length - 7);
          if (safeLen > 0) {
            outReasoning += this.buffer.slice(0, safeLen);
            this.buffer = this.buffer.slice(safeLen);
          }
          break;
        }
        outReasoning += this.buffer.slice(0, closeIdx);
        this.buffer = this.buffer.slice(closeIdx + 8);
        this.insideThink = false;
      }
    }

    return { text: outText, reasoning: outReasoning };
  }

  flush(): { text: string; reasoning: string } {
    const rest = this.buffer;
    this.buffer = '';
    if (!rest) return { text: '', reasoning: '' };
    return this.insideThink ? { text: '', reasoning: rest } : { text: rest, reasoning: '' };
  }
}

function toGroqMessages(
  messages: ChatMessageInput[],
  allowVision: boolean
): OpenAiMessage[] {
  return messages.map((msg) => {
    if (msg.role === 'tool') {
      return {
        role: 'tool',
        content: msg.content,
        tool_call_id: msg.toolCallId ?? msg.toolName ?? 'tool_0',
      };
    }

    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      return {
        role: 'assistant',
        content: msg.content,
        tool_calls: msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: tc.argumentsJson },
        })),
      };
    }

    if (allowVision && msg.images && msg.images.length > 0) {
      const parts: OpenAiContentPart[] = msg.images.map((img) => ({
        type: 'image_url',
        image_url: {
          url: img.base64
            ? `data:${img.mimeType};base64,${stripDataUriPrefix(img.base64)}`
            : img.uri,
        },
      }));
      if (msg.content.length > 0) {
        parts.push({ type: 'text', text: msg.content });
      }
      return { role: msg.role, content: parts };
    }

    return { role: msg.role, content: msg.content };
  });
}

function mapGroqFinishReason(
  reason: string | null | undefined,
  hadTools: boolean
): ChatToken['finishReason'] {
  if (hadTools || reason === 'tool_calls') return 'tool_calls';
  if (reason === 'length') return 'length';
  return 'stop';
}

export class GroqEngine implements ChatEngine {
  readonly kind = 'remote' as const;
  readonly provider = 'groq' as const;

  private apiKey: string;
  private modelId: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private activeController: AbortController | null = null;

  constructor(options: GroqEngineOptions) {
    this.apiKey = options.apiKey.trim();
    this.modelId = options.modelId ?? GROQ_FREE_TIER_DEFAULT_MODELS[0]!.id;
    this.baseUrl = (options.baseUrl ?? DEFAULT_GROQ_BASE_URL).replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
  }

  get capabilities(): EngineCapabilities {
    const info = GROQ_FREE_TIER_DEFAULT_MODELS.find((m) => m.id === this.modelId);
    return {
      vision: info?.supportsVision ?? false,
      tools: info?.supportsTools ?? true,
      maxCtx: info?.maxCtx ?? 131_072,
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
        'groq',
        'Groq API key is missing. Add your key in Settings › Cloud BYOK.'
      );
    }

    this.stop();
    const controller = new AbortController();
    this.activeController = controller;

    const targetModel = req.modelId ?? this.modelId;
    const allowVision =
      GROQ_FREE_TIER_DEFAULT_MODELS.find((m) => m.id === targetModel)?.supportsVision ??
      this.capabilities.vision;

    const body: Record<string, unknown> = {
      model: targetModel,
      messages: toGroqMessages(req.messages, allowVision),
      stream: true,
      stream_options: { include_usage: true },
    };
    if (req.maxTokens !== undefined) body.max_tokens = req.maxTokens;
    if (req.temperature !== undefined) body.temperature = req.temperature;
    if (req.topP !== undefined) body.top_p = req.topP;
    if (req.tools && req.tools.length > 0) {
      body.tools = req.tools.map((t: ToolDefinition) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parametersSchema,
        },
      }));
    }

    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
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
        'groq',
        `Network error reaching Groq: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    if (!response.ok) {
      this.activeController = null;
      const errText = await response.text().catch(() => '');
      throw normalizeRemoteHttpError('groq', response.status, errText);
    }

    let promptTokens = 0;
    let completionTokens = 0;
    let lastFinishReason: string | null | undefined;
    const toolMap = new Map<number, { id: string; name: string; argumentsJson: string }>();
    const splitter = new InlineThinkSplitter();

    try {
      for await (const rawEvent of iterateSseEvents(response, controller.signal)) {
        let chunk: GroqSseChunk;
        try {
          chunk = JSON.parse(rawEvent) as GroqSseChunk;
        } catch {
          continue;
        }

        if (chunk.usage) {
          promptTokens = chunk.usage.prompt_tokens ?? promptTokens;
          completionTokens = chunk.usage.completion_tokens ?? completionTokens;
        }

        const choice = chunk.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) {
          lastFinishReason = choice.finish_reason;
        }

        const delta = choice.delta;
        if (!delta) continue;

        const nativeReasoning = delta.reasoning ?? delta.reasoning_content;
        if (nativeReasoning) {
          yield { text: '', reasoningText: nativeReasoning };
        }

        if (delta.content) {
          const split = splitter.push(delta.content);
          if (split.reasoning || split.text) {
            yield {
              text: split.text,
              ...(split.reasoning ? { reasoningText: split.reasoning } : {}),
            };
          }
        }

        if (delta.tool_calls) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0;
            const prev = toolMap.get(idx) ?? {
              id: tc.id ?? `groq_call_${idx}`,
              name: '',
              argumentsJson: '',
            };
            if (tc.id) prev.id = tc.id;
            if (tc.function?.name) prev.name += tc.function.name;
            if (tc.function?.arguments) prev.argumentsJson += tc.function.arguments;
            toolMap.set(idx, prev);
          }
        }
      }

      const tail = splitter.flush();
      if (tail.text || tail.reasoning) {
        yield {
          text: tail.text,
          ...(tail.reasoning ? { reasoningText: tail.reasoning } : {}),
        };
      }

      if (controller.signal.aborted) {
        yield { text: '', done: true, finishReason: 'cancelled' };
        return;
      }

      const toolCalls: ToolCallRequest[] = Array.from(toolMap.values());
      yield {
        text: '',
        done: true,
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
        ...(promptTokens > 0 || completionTokens > 0
          ? { usage: { promptTokens, completionTokens } }
          : {}),
        finishReason: mapGroqFinishReason(lastFinishReason, toolCalls.length > 0),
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
            'groq',
            `Groq stream interrupted: ${err instanceof Error ? err.message : String(err)}`
          );
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }
}

export async function validateGroqKey(
  apiKey: string,
  options?: { baseUrl?: string; fetchFn?: typeof fetch }
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { ok: false, error: 'API key is empty.' };
  }
  const baseUrl = (options?.baseUrl ?? DEFAULT_GROQ_BASE_URL).replace(/\/+$/, '');
  const fetchFn = options?.fetchFn ?? fetch;
  try {
    const resp = await fetchFn(`${baseUrl}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${trimmed}` },
    });
    if (resp.ok) return { ok: true };
    const text = await resp.text().catch(() => '');
    return { ok: false, error: normalizeRemoteHttpError('groq', resp.status, text).message };
  } catch (err) {
    return {
      ok: false,
      error: `Network error verifying Groq key: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
