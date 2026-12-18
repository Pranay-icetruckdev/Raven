import type { CatalogEntry } from '@raven/contracts';

const DEFAULT_SAFE_CTX = 2048;
const RUNTIME_OVERHEAD_BYTES = 240 * 1024 * 1024;
const CONTEXT_CANDIDATES = [4096, 3072, 2048] as const;

export interface ContextSizingInput {
  modelSizeBytes?: number;
  safeMemoryBudgetBytes: number;
  catalogEntry?: CatalogEntry;
}

/**
 * Selects the largest safe context window (4096, 3072, or 2048) that fits inside
 * the device's conservative RAM ceiling using q8_0 quantized KV cache estimates.
 */
export function resolveSafeContextLength({
  modelSizeBytes = 0,
  safeMemoryBudgetBytes,
  catalogEntry,
}: ContextSizingInput): number {
  const effectiveModelBytes = modelSizeBytes > 0 ? modelSizeBytes : catalogEntry?.sizeBytes ?? 0;
  if (effectiveModelBytes <= 0 || safeMemoryBudgetBytes <= 0) {
    return DEFAULT_SAFE_CTX;
  }

  const trainedLimit = catalogEntry?.trainedCtx ?? 4096;
  const kvPerTok =
    catalogEntry?.kvBytesPerToken ??
    Math.max(24 * 1024, Math.round(effectiveModelBytes * 0.00008));
  // q8_0 KV cache roughly halves FP16 KV memory footprint
  const effectiveKvPerTok = Math.round(kvPerTok * 0.65);
  const spareRamBytes = safeMemoryBudgetBytes - effectiveModelBytes - RUNTIME_OVERHEAD_BYTES;

  if (spareRamBytes <= 0) {
    return DEFAULT_SAFE_CTX;
  }

  for (const candidate of CONTEXT_CANDIDATES) {
    if (candidate > trainedLimit) continue;
    if (candidate * effectiveKvPerTok <= spareRamBytes) {
      return candidate;
    }
  }

  return DEFAULT_SAFE_CTX;
}
