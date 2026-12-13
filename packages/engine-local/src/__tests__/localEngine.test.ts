import type { BenchResult, CompletionParams, TokenData } from 'llama.rn';
import { LocalEngine } from '../localEngine';
import type { LlamaContextHandle, LlamaRuntimeAdapter } from '../types';

function createFakeContext(
  overrides: Partial<LlamaContextHandle> = {}
): LlamaContextHandle {
  return {
    model: {
      desc: 'Test Qwen 0.5B Q4_K_M',
      size: 420 * 1024 * 1024,
      nParams: 500_000_000,
      chatTemplates: {
        llamaChat: true,
        jinja: {
          default: true,
          defaultCaps: { tools: false, toolCalls: false },
          toolUse: false
        }
      }
    },
    tokenize: jest.fn(async (text: string) => ({
      tokens: text.trim().split(/\s+/).map((_, i) => i + 1),
      has_media: false,
      bitmap_hashes: [],
      chunk_pos: [],
      chunk_pos_media: []
    })),
    completion: jest.fn(
      async (_params: CompletionParams, callback?: (data: TokenData) => void) => {
        callback?.({ token: 'Hello' });
        callback?.({ token: ' world' });
        return {
          text: 'Hello world',
          reasoning_content: '',
          tool_calls: [],
          content: 'Hello world',
          chat_format: 0,
          tokens_predicted: 2,
          tokens_evaluated: 5,
          draft_tokens: 0,
          draft_tokens_accepted: 0,
          truncated: false,
          stopped_eos: true,
          stopped_word: '',
          stopped_limit: 0,
          stopping_word: '',
          context_full: false,
          interrupted: false,
          tokens_cached: 7,
          timings: {
            cache_n: 0,
            prompt_n: 5,
            prompt_ms: 100,
            prompt_per_token_ms: 20,
            prompt_per_second: 50,
            predicted_n: 2,
            predicted_ms: 200,
            predicted_per_token_ms: 100,
            predicted_per_second: 10
          }
        };
      }
    ),
    stopCompletion: jest.fn(async () => undefined),
    embedding: jest.fn(async () => ({ embedding: [0.1, 0.2, 0.3] })),
    bench: jest.fn(
      async (): Promise<BenchResult> => ({
        nKvMax: 2048,
        nBatch: 256,
        nUBatch: 256,
        flashAttn: 0,
        isPpShared: 0,
        nGpuLayers: 0,
        nThreads: 4,
        nThreadsBatch: 4,
        pp: 128,
        tg: 64,
        pl: 1,
        nKv: 192,
        tPp: 2000,
        speedPp: 64,
        tTg: 6400,
        speedTg: 10,
        t: 8400,
        speed: 22.8
      })
    ),
    saveSession: jest.fn(async () => 12),
    loadSession: jest.fn(async () => ({ tokens_loaded: 12, prompt: 'restored' })),
    initMultimodal: jest.fn(async () => false),
    getMultimodalSupport: jest.fn(async () => ({ vision: false, audio: false })),
    release: jest.fn(async () => undefined),
    ...overrides
  };
}

describe('@raven/engine-local LocalEngine', () => {
  it('rejects loading when estimated memory exceeds safe available RAM ratio', async () => {
    const adapter: LlamaRuntimeAdapter = {
      initLlama: jest.fn(async () => createFakeContext())
    };
    const engine = new LocalEngine(adapter);

    await expect(
      engine.load({
        modelId: 'too-big',
        modelPath: '/models/too-big.gguf',
        estimatedMemoryBytes: 2_000_000_000,
        availRamBytes: 1_800_000_000
      })
    ).rejects.toThrow(/Insufficient available RAM/);

    expect(adapter.initLlama).not.toHaveBeenCalled();
    expect(engine.state).toBe('unloaded');
  });

  it('loads model with quantized KV cache options, tokenizes, streams, and unloads', async () => {
    const ctx = createFakeContext();
    const initLlama = jest.fn(async () => ctx);
    const engine = new LocalEngine({ initLlama });

    await engine.load({
      modelId: 'qwen-0.5b',
      modelPath: 'file:///data/models/qwen.gguf',
      nCtx: 2048,
      useQuantizedKv: true
    });

    expect(initLlama).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'file:///data/models/qwen.gguf',
        n_ctx: 2048,
        flash_attn_type: 'on',
        cache_type_k: 'q8_0',
        cache_type_v: 'q8_0'
      }),
      undefined
    );

    expect(await engine.tokenize('one two three')).toBe(3);

    const streamed: string[] = [];
    let finalUsage: { promptTokens: number; completionTokens: number } | undefined;
    for await (const chunk of engine.generate({
      messages: [{ role: 'user', content: 'hi' }]
    })) {
      if (chunk.text) streamed.push(chunk.text);
      if (chunk.done) finalUsage = chunk.usage;
    }

    expect(streamed.join('')).toBe('Hello world');
    expect(finalUsage).toEqual({ promptTokens: 5, completionTokens: 2 });

    await engine.unload();
    expect(ctx.release).toHaveBeenCalledTimes(1);
    expect(engine.state).toBe('unloaded');
  });

  it('invokes stopCompletion() when stop() is called mid-stream', async () => {
    let resolveCompletion!: (value: Awaited<ReturnType<LlamaContextHandle['completion']>>) => void;
    const stopCompletion = jest.fn(async () => {
      resolveCompletion({
        text: 'Hello',
        reasoning_content: '',
        tool_calls: [],
        content: 'Hello',
        chat_format: 0,
        tokens_predicted: 1,
        tokens_evaluated: 3,
        draft_tokens: 0,
        draft_tokens_accepted: 0,
        truncated: false,
        stopped_eos: false,
        stopped_word: '',
        stopped_limit: 0,
        stopping_word: '',
        context_full: false,
        interrupted: true,
        tokens_cached: 4,
        timings: {
          cache_n: 0,
          prompt_n: 3,
          prompt_ms: 50,
          prompt_per_token_ms: 16,
          prompt_per_second: 60,
          predicted_n: 1,
          predicted_ms: 100,
          predicted_per_token_ms: 100,
          predicted_per_second: 10
        }
      });
    });

    const ctx = createFakeContext({
      stopCompletion,
      completion: jest.fn((_params, cb) => {
        cb?.({ token: 'Hello' });
        return new Promise((resolve) => {
          resolveCompletion = resolve;
        });
      })
    });

    const engine = new LocalEngine({ initLlama: async () => ctx });
    await engine.load({ modelId: 'qwen-0.5b', modelPath: '/models/qwen.gguf' });

    const reasons: Array<string | undefined> = [];
    for await (const chunk of engine.generate({
      messages: [{ role: 'user', content: 'cancel me' }]
    })) {
      if (chunk.text === 'Hello') {
        engine.stop();
      }
      if (chunk.done) {
        reasons.push(chunk.finishReason);
      }
    }

    expect(stopCompletion).toHaveBeenCalledTimes(1);
    expect(reasons).toEqual(['cancelled']);
  });

  it('maps llama.rn bench() metrics to BenchmarkResult', async () => {
    const ctx = createFakeContext();
    const engine = new LocalEngine({ initLlama: async () => ctx });
    await engine.load({ modelId: 'qwen-0.5b', modelPath: '/models/qwen.gguf', nCtx: 2048 });

    const result = await engine.runBenchmark({
      totalRamBytes: 4 * 1024 * 1024 * 1024,
      deviceSocModel: 'SM6225',
      thermalStatus: 'none'
    });

    expect(ctx.bench).toHaveBeenCalledWith(128, 64, 1, 1);
    expect(result.modelId).toBe('qwen-0.5b');
    expect(result.promptTokensPerSec).toBe(64);
    expect(result.decodeTokensPerSec).toBe(10);
    expect(result.nCtx).toBe(2048);
  });

  it('throws a clear error instead of crashing if bench returns empty object', async () => {
    const ctx = createFakeContext({
      bench: jest.fn(async () => ({}) as Awaited<ReturnType<LlamaContextHandle['bench']>>)
    });
    const engine = new LocalEngine({ initLlama: async () => ctx });
    await engine.load({ modelId: 'qwen-0.5b', modelPath: '/models/qwen.gguf', nCtx: 2048 });

    await expect(engine.runBenchmark()).rejects.toThrow(/invalid timing metrics/);
  });

  it('handles undefined tool_calls on NativeCompletionResult without throwing', async () => {
    const ctx = createFakeContext({
      completion: jest.fn(async (_params, cb) => {
        cb?.({ token: 'Hi' });
        return {
          text: 'Hi',
          reasoning_content: '',
          content: 'Hi',
          chat_format: 0,
          tokens_predicted: 1,
          tokens_evaluated: 2,
          draft_tokens: 0,
          draft_tokens_accepted: 0,
          truncated: false,
          stopped_eos: true,
          stopped_word: '',
          stopped_limit: 0,
          stopping_word: '',
          context_full: false,
          interrupted: false,
          tokens_cached: 3,
          timings: {
            cache_n: 0,
            prompt_n: 2,
            prompt_ms: 20,
            prompt_per_token_ms: 10,
            prompt_per_second: 100,
            predicted_n: 1,
            predicted_ms: 50,
            predicted_per_token_ms: 50,
            predicted_per_second: 20
          }
        } as unknown as Awaited<ReturnType<LlamaContextHandle['completion']>>;
      })
    });

    const engine = new LocalEngine({ initLlama: async () => ctx });
    await engine.load({ modelId: 'qwen-0.5b', modelPath: '/models/qwen.gguf' });

    const tokens: string[] = [];
    let finishReason: string | undefined;
    for await (const tok of engine.generate({
      messages: [{ role: 'user', content: 'ping' }]
    })) {
      if (tok.text) tokens.push(tok.text);
      if (tok.done) finishReason = tok.finishReason;
    }

    expect(tokens.join('')).toBe('Hi');
    expect(finishReason).toBe('stop');
  });
});
