import type {
  BenchmarkResult,
  ChatEngine,
  ChatMessageInput,
  ChatToken,
  EngineCapabilities,
  GenRequest
} from '@raven/contracts';
import type { CompletionParams, RNLlamaMessagePart, RNLlamaOAICompatibleMessage } from 'llama.rn';
import { createLlamaRnAdapter } from './llamaRnAdapter';
import { ThinkStreamParser } from './thinkStreamParser';
import type {
  LlamaContextHandle,
  LlamaRuntimeAdapter,
  LocalBenchmarkOptions,
  LocalEngineLoadOptions,
  LocalEngineStatus
} from './types';

const DEFAULT_N_CTX = 2048;
const DEFAULT_N_BATCH = 512;
const DEFAULT_N_THREADS = 4;
const AVAIL_RAM_SAFETY_RATIO = 0.85;

function toLlamaMessages(
  messages: ChatMessageInput[],
  allowVision: boolean
): RNLlamaOAICompatibleMessage[] {
  // Many Jinja templates (Qwen3.5, Llama 3, Gemma) raise an exception if a system
  // message appears anywhere after index 0. Merge any stray system turns into index 0.
  const leadingSystemParts: string[] = [];
  const nonSystemMessages: ChatMessageInput[] = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      if (msg.content.trim().length > 0) {
        leadingSystemParts.push(msg.content.trim());
      }
    } else {
      nonSystemMessages.push(msg);
    }
  }

  const normalized: ChatMessageInput[] = [
    ...(leadingSystemParts.length > 0
      ? [{ role: 'system' as const, content: leadingSystemParts.join('\n\n') }]
      : []),
    ...nonSystemMessages,
  ];

  return normalized.map((msg) => {
    if (allowVision && msg.images && msg.images.length > 0) {
      const parts: RNLlamaMessagePart[] = msg.images.map((img) => ({
        type: 'image_url',
        image_url: {
          url: img.base64 ? `data:${img.mimeType};base64,${img.base64}` : img.uri
        }
      }));
      if (msg.content.length > 0) {
        parts.push({ type: 'text', text: msg.content });
      }
      return { role: msg.role, content: parts };
    }
    return { role: msg.role, content: msg.content };
  });
}

function resolveCapabilities(
  context: LlamaContextHandle,
  nCtx: number,
  hasVision: boolean
): EngineCapabilities {
  const jinja = context.model?.chatTemplates?.jinja;
  const toolsSupported = Boolean(
    jinja?.toolUseCaps?.toolCalls || jinja?.defaultCaps?.toolCalls
  );
  return {
    vision: hasVision,
    tools: toolsSupported,
    maxCtx: nCtx
  };
}

export class LocalEngine implements ChatEngine {
  readonly kind = 'local' as const;
  readonly provider = 'local' as const;

  private context: LlamaContextHandle | null = null;
  private loadedModelId: string | null = null;
  private status: LocalEngineStatus = 'unloaded';
  private stopRequested = false;
  private activeOpQueue: Promise<void> = Promise.resolve();
  private activeCompletionPromise: Promise<void> | null = null;
  private _capabilities: EngineCapabilities = {
    vision: false,
    tools: false,
    maxCtx: DEFAULT_N_CTX
  };

  constructor(private readonly adapter: LlamaRuntimeAdapter = createLlamaRnAdapter()) {}

  get capabilities(): EngineCapabilities {
    return { ...this._capabilities };
  }

  get state(): LocalEngineStatus {
    return this.status;
  }

  get modelId(): string | null {
    return this.loadedModelId;
  }

  async load(options: LocalEngineLoadOptions): Promise<void> {
    if (
      options.availRamBytes !== undefined &&
      options.estimatedMemoryBytes !== undefined &&
      options.estimatedMemoryBytes > options.availRamBytes * AVAIL_RAM_SAFETY_RATIO
    ) {
      throw new Error(
        `Insufficient available RAM to safely load ${options.modelId}: ` +
          `needs ~${Math.round(options.estimatedMemoryBytes / (1024 * 1024))} MB, ` +
          `safe ceiling is ${Math.round((options.availRamBytes * AVAIL_RAM_SAFETY_RATIO) / (1024 * 1024))} MB`
      );
    }

    await this.unload();
    this.status = 'loading';

    const nCtx = options.nCtx ?? DEFAULT_N_CTX;
    const useQuantizedKv = options.useQuantizedKv ?? false;

    try {
      const ctx = await this.adapter.initLlama(
        {
          model: options.modelPath,
          n_ctx: nCtx,
          n_batch: options.nBatch ?? DEFAULT_N_BATCH,
          n_threads: options.nThreads ?? DEFAULT_N_THREADS,
          n_gpu_layers: options.nGpuLayers ?? 0,
          use_mmap: options.useMmap ?? true,
          use_mlock: false,
          ...(useQuantizedKv
            ? {
                flash_attn_type: 'on',
                cache_type_k: 'q8_0',
                cache_type_v: 'q8_0'
              }
            : {})
        },
        options.onProgress
      );

      let hasVision = false;
      if (options.mmprojPath) {
        const mmOk = await ctx.initMultimodal({
          path: options.mmprojPath,
          use_gpu: (options.nGpuLayers ?? 0) > 0
        });
        if (mmOk) {
          const support = await ctx.getMultimodalSupport();
          hasVision = support.vision;
        }
      }

      if (options.sessionPath) {
        await ctx.loadSession(options.sessionPath);
      }

      this.context = ctx;
      this.loadedModelId = options.modelId;
      this._capabilities = resolveCapabilities(ctx, nCtx, hasVision);
      this.status = 'ready';
    } catch (error) {
      this.context = null;
      this.loadedModelId = null;
      this.status = 'error';
      throw error;
    }
  }

  async unload(): Promise<void> {
    await this.stopAndWait();
    if (!this.context) {
      this.status = 'unloaded';
      this.loadedModelId = null;
      return;
    }

    const active = this.context;
    this.context = null;
    this.loadedModelId = null;
    this.status = 'unloaded';
    this._capabilities = { vision: false, tools: false, maxCtx: DEFAULT_N_CTX };
    await this.runExclusive(() => active.release());
  }

  async saveSession(filepath: string, tokenSize?: number): Promise<number> {
    return this.runExclusive(async () => {
      const ctx = this.requireContext();
      return ctx.saveSession(
        filepath,
        tokenSize !== undefined ? { tokenSize } : undefined
      );
    });
  }

  async loadSession(filepath: string): Promise<{ tokensLoaded: number; prompt: string }> {
    return this.runExclusive(async () => {
      const ctx = this.requireContext();
      const res = await ctx.loadSession(filepath);
      return { tokensLoaded: res.tokens_loaded, prompt: res.prompt };
    });
  }

  async tokenize(text: string): Promise<number> {
    const ctx = this.requireContext();
    const result = await ctx.tokenize(text);
    return result.tokens.length;
  }

  async embed(text: string): Promise<number[]> {
    return this.runExclusive(async () => {
      const ctx = this.requireContext();
      const result = await ctx.embedding(text);
      return result.embedding;
    });
  }

  stop(): void {
    this.stopRequested = true;
    if (this.context && (this.status === 'generating' || this.activeCompletionPromise)) {
      void this.context.stopCompletion();
    }
  }

  async stopAndWait(): Promise<void> {
    this.stop();
    if (this.activeCompletionPromise) {
      await this.activeCompletionPromise.catch(() => undefined);
    }
    await this.activeOpQueue.catch(() => undefined);
  }

  private runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.activeOpQueue.then(fn, fn);
    this.activeOpQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async *generate(req: GenRequest): AsyncIterable<ChatToken> {
    // Wait for any previous native completion / session operation to release the C++ lock
    if (this.activeCompletionPromise) {
      this.stop();
      await this.activeCompletionPromise.catch(() => undefined);
    }
    await this.activeOpQueue.catch(() => undefined);

    const ctx = this.requireContext();
    this.stopRequested = false;
    this.status = 'generating';

    const queue: ChatToken[] = [];
    let notifyNext: (() => void) | null = null;
    let completionDone = false;
    let completionError: unknown = null;
    const enableThinking = Boolean(req.enableThinking);
    const thinkParser = new ThinkStreamParser(enableThinking);
    let seenNativeReasoningLen = 0;
    let seenNativeContentLen = 0;
    let usedNativeReasoningParser = false;

    const push = (token: ChatToken) => {
      queue.push(token);
      if (notifyNext) {
        const wake = notifyNext;
        notifyNext = null;
        wake();
      }
    };

    const nPredict = req.maxTokens ?? 1024;
    const thinkingBudgetTokens = enableThinking
      ? (req.thinkingBudgetTokens ?? Math.max(64, Math.floor(nPredict * 0.4)))
      : undefined;

    const params: CompletionParams = {
      messages: toLlamaMessages(req.messages, this._capabilities.vision),
      n_predict: nPredict,
      temperature: req.temperature ?? (enableThinking ? 0.6 : 0.7),
      top_p: req.topP ?? 0.9,
      penalty_repeat: enableThinking ? 1.15 : 1.1,
      penalty_last_n: 64,
      enable_thinking: enableThinking,
      reasoning_format: enableThinking ? 'auto' : 'none',
      ...(enableThinking && thinkingBudgetTokens !== undefined
        ? {
            thinking_budget_tokens: thinkingBudgetTokens,
            thinking_budget_message: 'Time to conclude thinking and write the final answer.'
          }
        : {}),
      ...(req.jsonSchema
        ? {
            response_format: {
              type: 'json_schema',
              json_schema: { schema: req.jsonSchema, strict: true }
            }
          }
        : {}),
      ...(req.tools && req.tools.length > 0 && this._capabilities.tools
        ? {
            tools: req.tools.map((t) => ({
              type: 'function',
              function: {
                name: t.name,
                description: t.description,
                parameters: t.parametersSchema
              }
            }))
          }
        : {})
    };

    const runCompletionWithBusyRetry = async () => {
      const invoke = () =>
        ctx.completion(params, (data) => {
          if (this.stopRequested) return;
          const hasNativeReasoning =
            enableThinking &&
            typeof data.reasoning_content === 'string' &&
            data.reasoning_content.length > 0;
          if (hasNativeReasoning) {
            usedNativeReasoningParser = true;
          }

          if (usedNativeReasoningParser) {
            let reasoningDelta = '';
            if (
              typeof data.reasoning_content === 'string' &&
              data.reasoning_content.length > seenNativeReasoningLen
            ) {
              reasoningDelta = data.reasoning_content.slice(seenNativeReasoningLen);
              seenNativeReasoningLen = data.reasoning_content.length;
            }
            let visibleDelta = '';
            if (typeof data.content === 'string' && data.content.length > seenNativeContentLen) {
              const rawContentDelta = data.content.slice(seenNativeContentLen);
              seenNativeContentLen = data.content.length;
              const parsed = thinkParser.push(rawContentDelta);
              visibleDelta = parsed.visibleText;
              if (parsed.reasoningText) {
                reasoningDelta += parsed.reasoningText;
              }
            }
            if (visibleDelta || reasoningDelta) {
              push({
                text: visibleDelta,
                ...(reasoningDelta ? { reasoningText: reasoningDelta } : {}),
                done: false
              });
            }
            return;
          }

          if (data.token) {
            const parsed = thinkParser.push(data.token);
            if (parsed.visibleText || parsed.reasoningText) {
              push({
                text: parsed.visibleText,
                ...(parsed.reasoningText ? { reasoningText: parsed.reasoningText } : {}),
                done: false
              });
            }
          }
        });

      try {
        return await invoke();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/context is busy/i.test(msg) && !this.stopRequested) {
          await new Promise((resolve) => setTimeout(resolve, 180));
          return await invoke();
        }
        throw err;
      }
    };

    const completionPromise = runCompletionWithBusyRetry()
      .then((res) => {
        const flushed = thinkParser.flush();
        let trailingReasoning = flushed.reasoningText;
        let trailingVisible = flushed.visibleText;
        if (
          usedNativeReasoningParser &&
          enableThinking &&
          typeof res?.reasoning_content === 'string' &&
          res.reasoning_content.length > seenNativeReasoningLen
        ) {
          trailingReasoning = res.reasoning_content.slice(seenNativeReasoningLen) + trailingReasoning;
        }
        if (
          usedNativeReasoningParser &&
          typeof res?.content === 'string' &&
          res.content.length > seenNativeContentLen
        ) {
          trailingVisible += res.content.slice(seenNativeContentLen);
        }
        if (!this.stopRequested && (trailingVisible || trailingReasoning)) {
          push({
            text: trailingVisible,
            ...(trailingReasoning ? { reasoningText: trailingReasoning } : {}),
            done: false
          });
        }

        const rawToolCalls = Array.isArray(res?.tool_calls) ? res.tool_calls : [];
        const finishReason: ChatToken['finishReason'] = this.stopRequested || res?.interrupted
          ? 'cancelled'
          : rawToolCalls.length > 0
            ? 'tool_calls'
            : (res?.stopped_limit ?? 0) > 0
              ? 'length'
              : 'stop';

        const toolCalls =
          rawToolCalls.length > 0
            ? rawToolCalls.map((tc, index) => ({
                id: tc.id ?? `call_${index}`,
                name: tc.function.name,
                argumentsJson: tc.function.arguments
              }))
            : undefined;

        push({
          text: '',
          done: true,
          finishReason,
          ...(toolCalls ? { toolCalls } : {}),
          usage: {
            promptTokens: res?.tokens_evaluated ?? 0,
            completionTokens: res?.tokens_predicted ?? 0
          }
        });
      })
      .catch((err) => {
        completionError = err;
      })
      .finally(() => {
        completionDone = true;
        this.activeCompletionPromise = null;
        this.status = this.context ? 'ready' : 'unloaded';
        if (notifyNext) {
          const wake = notifyNext;
          notifyNext = null;
          wake();
        }
      });

    this.activeCompletionPromise = completionPromise;
    this.activeOpQueue = completionPromise.then(
      () => undefined,
      () => undefined
    );

    try {
      while (!completionDone || queue.length > 0) {
        if (queue.length > 0) {
          yield queue.shift()!;
          continue;
        }
        await new Promise<void>((resolve) => {
          notifyNext = resolve;
        });
      }

      if (completionError) {
        throw completionError;
      }
    } finally {
      if (!completionDone) {
        this.stop();
      }
      await completionPromise.catch(() => undefined);
    }
  }

  async runBenchmark(options: LocalBenchmarkOptions = {}): Promise<BenchmarkResult> {
    await this.stopAndWait();
    return this.runExclusive(async () => {
      const ctx = this.requireContext();
      const modelId = this.loadedModelId ?? 'unknown-local-model';
      const pp = options.promptTokens ?? 128;
      const tg = options.genTokens ?? 64;

      const bench = await ctx.bench(pp, tg, 1, 1);
      const speedPp = Number(bench?.speedPp);
      const speedTg = Number(bench?.speedTg);
      if (!Number.isFinite(speedPp) || !Number.isFinite(speedTg)) {
        throw new Error(
          'Benchmark failed: llama.rn returned invalid timing metrics. Ensure no completion is running.'
        );
      }

      return {
        id: `bench_${Date.now()}`,
        modelId,
        deviceSocModel: options.deviceSocModel,
        totalRamBytes: options.totalRamBytes ?? 0,
        nCtx: this._capabilities.maxCtx,
        promptTokensPerSec: Number(speedPp.toFixed(2)),
        decodeTokensPerSec: Number(speedTg.toFixed(2)),
        peakRamBytes: options.peakRamBytes ?? ctx.model.size,
        thermalStatus: options.thermalStatus ?? 'unknown',
        measuredAt: Date.now()
      };
    });
  }

  private requireContext(): LlamaContextHandle {
    if (!this.context) {
      throw new Error('LocalEngine: no model is currently loaded.');
    }
    return this.context;
  }
}
