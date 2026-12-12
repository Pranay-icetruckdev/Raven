import type { ContextParams } from 'llama.rn';
import type { LlamaContextHandle, LlamaRuntimeAdapter } from './types';

interface LlamaRnModuleShape {
  initLlama(
    params: ContextParams,
    onProgress?: (progress: number) => void
  ): Promise<LlamaContextHandle>;
}

/**
 * Lazily loads `llama.rn` at runtime so `@raven/engine-local` can be imported
 * and unit-tested in Node/Jest without native JSI bindings present.
 */
export function createLlamaRnAdapter(): LlamaRuntimeAdapter {
  return {
    async initLlama(params, onProgress) {
      const mod = (await import('llama.rn')) as unknown as LlamaRnModuleShape;
      return mod.initLlama(params, onProgress);
    }
  };
}
