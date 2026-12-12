import type {
  BenchResult,
  CompletionParams,
  ContextParams,
  NativeCompletionResult,
  NativeEmbeddingResult,
  NativeSessionLoadResult,
  NativeTokenizeResult,
  TokenData
} from 'llama.rn';

export type LocalEngineStatus = 'unloaded' | 'loading' | 'ready' | 'generating' | 'error';

export interface LlamaContextHandle {
  readonly model: {
    desc: string;
    size: number;
    nParams: number;
    chatTemplates: {
      llamaChat: boolean;
      jinja: {
        default: boolean;
        defaultCaps: {
          tools: boolean;
          toolCalls: boolean;
        };
        toolUse: boolean;
        toolUseCaps?: {
          tools: boolean;
          toolCalls: boolean;
        };
      };
    };
  };
  tokenize(text: string): Promise<NativeTokenizeResult>;
  completion(
    params: CompletionParams,
    callback?: (data: TokenData) => void
  ): Promise<NativeCompletionResult>;
  stopCompletion(): Promise<void>;
  embedding(text: string): Promise<NativeEmbeddingResult>;
  bench(pp: number, tg: number, pl: number, nr: number): Promise<BenchResult>;
  saveSession(filepath: string, options?: { tokenSize: number }): Promise<number>;
  loadSession(filepath: string): Promise<NativeSessionLoadResult>;
  initMultimodal(params: { path: string; use_gpu?: boolean }): Promise<boolean>;
  getMultimodalSupport(): Promise<{ vision: boolean; audio: boolean }>;
  release(): Promise<void>;
}

export interface LlamaRuntimeAdapter {
  initLlama(
    params: ContextParams,
    onProgress?: (progress: number) => void
  ): Promise<LlamaContextHandle>;
}

export interface LocalEngineLoadOptions {
  modelId: string;
  modelPath: string;
  mmprojPath?: string;
  sessionPath?: string;
  nCtx?: number;
  nThreads?: number;
  nBatch?: number;
  nGpuLayers?: number;
  useMmap?: boolean;
  useQuantizedKv?: boolean;
  estimatedMemoryBytes?: number;
  availRamBytes?: number;
  onProgress?: (progress: number) => void;
}

export interface LocalBenchmarkOptions {
  promptTokens?: number;
  genTokens?: number;
  totalRamBytes?: number;
  deviceSocModel?: string;
  peakRamBytes?: number;
  thermalStatus?: string;
}
