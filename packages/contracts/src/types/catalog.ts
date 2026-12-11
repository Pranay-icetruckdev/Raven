import type { UseCaseIntent } from './common';
import type { DeviceProfile } from './device';

export type CatalogTag =
  | 'chat'
  | 'coding'
  | 'study'
  | 'writing'
  | 'summarise'
  | 'vision'
  | 'tools';

export type QualityTier = 1 | 2 | 3 | 4 | 5;

export interface CatalogMmproj {
  file: string;
  sha256: string;
  sizeBytes: number;
}

export interface CatalogLicense {
  name: string;
  url: string;
  requiresAcceptance: boolean;
}

export interface CatalogEntry {
  id: string;
  displayName: string;
  /** e.g. 'qwen' | 'gemma' | 'llama' | 'phi' | 'smollm' */
  family: string;
  paramsB: number;
  /** Pinned Hugging Face repository (e.g. 'bartowski/Llama-3.2-1B-Instruct-GGUF') */
  hfRepo: string;
  /** Pinned commit hash (never 'main') */
  hfRevision: string;
  /** Single GGUF file name */
  file: string;
  /** Streamed SHA-256 hex computed at curation time */
  sha256: string;
  sizeBytes: number;
  /** e.g. 'Q4_K_M' */
  quant: string;
  trainedCtx: number;
  /** Pre-computed bytes per token for KV cache sizing */
  kvBytesPerToken: number;
  chatTemplate?: string;
  tags: CatalogTag[];
  qualityTier: QualityTier;
  mmproj?: CatalogMmproj;
  license: CatalogLicense;
  minAndroidApi?: number;
}

export interface InstalledModel {
  id: string;
  catalogId: string;
  displayName: string;
  filePath: string;
  mmprojPath?: string;
  sha256: string;
  sizeBytes: number;
  installedAt: number;
  lastUsedAt?: number;
  isBroken?: boolean;
}

export type RecommendationSlot = 'best_fit' | 'faster' | 'smarter';

export interface Recommendation {
  slot: RecommendationSlot;
  entry: CatalogEntry;
  score: number;
  recommendedCtx: number;
  estimatedMemoryBytes: number;
  estimatedTokensPerSec: number;
  reasons: string[];
}

export interface BenchmarkResult {
  id: string;
  modelId: string;
  deviceSocModel?: string;
  totalRamBytes: number;
  nCtx: number;
  promptTokensPerSec: number;
  decodeTokensPerSec: number;
  peakRamBytes: number;
  thermalStatus: string;
  measuredAt: number;
}

export interface Recommender {
  recommend(
    profile: DeviceProfile,
    intents: UseCaseIntent[],
    prefersSpeed: boolean,
    benchmarks?: BenchmarkResult[]
  ): Recommendation[];
  computeMemoryBudgetBytes(profile: DeviceProfile): number;
  estimateModelMemoryBytes(entry: CatalogEntry, nCtx: number): number;
}
