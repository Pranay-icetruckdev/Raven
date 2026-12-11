import type {
  BenchmarkResult,
  CatalogEntry,
  CatalogTag,
  DeviceProfile,
  DeviceProfiler,
  Recommendation,
  Recommender,
  UseCaseIntent
} from '../index';

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;

export const MOCK_DEVICE_PROFILES: Record<string, DeviceProfile> = {
  low4Gb: {
    totalRamBytes: 4 * GB,
    availRamBytes: 2.3 * GB,
    freeStorageBytes: 12 * GB,
    abi: ['arm64-v8a', 'armeabi-v7a'],
    socModel: 'SM6225',
    androidApi: 34,
    cpuCores: 8,
    hasVulkan: true,
    isLowRamDevice: false,
    thermalStatus: 'none',
    isBatterySaverOn: false
  },
  mid6Gb: {
    totalRamBytes: 6 * GB,
    availRamBytes: 3.6 * GB,
    freeStorageBytes: 32 * GB,
    abi: ['arm64-v8a'],
    socModel: 'SM7325',
    androidApi: 34,
    cpuCores: 8,
    hasVulkan: true,
    isLowRamDevice: false,
    thermalStatus: 'none',
    isBatterySaverOn: false
  },
  upper8Gb: {
    totalRamBytes: 8 * GB,
    availRamBytes: 5.0 * GB,
    freeStorageBytes: 64 * GB,
    abi: ['arm64-v8a'],
    socModel: 'SM8475',
    androidApi: 35,
    cpuCores: 8,
    hasVulkan: true,
    isLowRamDevice: false,
    thermalStatus: 'none',
    isBatterySaverOn: false
  },
  flagship12Gb: {
    totalRamBytes: 12 * GB,
    availRamBytes: 7.5 * GB,
    freeStorageBytes: 128 * GB,
    abi: ['arm64-v8a'],
    socModel: 'SM8650',
    androidApi: 35,
    cpuCores: 8,
    hasVulkan: true,
    isLowRamDevice: false,
    thermalStatus: 'none',
    isBatterySaverOn: false
  }
};

/**
 * Starter mock catalog spanning 4 GB -> 8+ GB RAM tiers.
 * Note: hfRevision and sha256 values here are deterministic M0 mock placeholders;
 * Agent A2 pins real Hugging Face commit hashes and SHA-256 digests in @raven/catalog.
 */
export const MOCK_CATALOG: readonly CatalogEntry[] = [
  {
    id: 'qwen2.5-0.5b-instruct-q4km',
    displayName: 'Qwen 2.5 0.5B Instruct',
    family: 'qwen',
    paramsB: 0.5,
    hfRepo: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    hfRevision: 'mock-rev-qwen25-05b',
    file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    sha256: '0000000000000000000000000000000000000000000000000000000000000001',
    sizeBytes: 420 * MB,
    quant: 'Q4_K_M',
    trainedCtx: 32768,
    kvBytesPerToken: 12288,
    tags: ['chat', 'study', 'summarise'],
    qualityTier: 2,
    license: {
      name: 'Apache-2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      requiresAcceptance: false
    }
  },
  {
    id: 'llama-3.2-1b-instruct-q4km',
    displayName: 'Llama 3.2 1B Instruct',
    family: 'llama',
    paramsB: 1.0,
    hfRepo: 'bartowski/Llama-3.2-1B-Instruct-GGUF',
    hfRevision: 'mock-rev-llama32-1b',
    file: 'Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    sha256: '0000000000000000000000000000000000000000000000000000000000000002',
    sizeBytes: 808 * MB,
    quant: 'Q4_K_M',
    trainedCtx: 131072,
    kvBytesPerToken: 32768,
    tags: ['chat', 'study', 'writing', 'summarise'],
    qualityTier: 3,
    license: {
      name: 'Llama 3.2 Community License',
      url: 'https://www.llama.com/llama3_2/license/',
      requiresAcceptance: true
    }
  },
  {
    id: 'smollm2-1.7b-instruct-q4km',
    displayName: 'SmolLM2 1.7B Instruct',
    family: 'smollm',
    paramsB: 1.7,
    hfRepo: 'bartowski/SmolLM2-1.7B-Instruct-GGUF',
    hfRevision: 'mock-rev-smollm2-17b',
    file: 'SmolLM2-1.7B-Instruct-Q4_K_M.gguf',
    sha256: '0000000000000000000000000000000000000000000000000000000000000003',
    sizeBytes: 1050 * MB,
    quant: 'Q4_K_M',
    trainedCtx: 8192,
    kvBytesPerToken: 49152,
    tags: ['chat', 'study', 'writing'],
    qualityTier: 3,
    license: {
      name: 'Apache-2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      requiresAcceptance: false
    }
  },
  {
    id: 'qwen2.5-coder-1.5b-instruct-q4km',
    displayName: 'Qwen 2.5 Coder 1.5B',
    family: 'qwen',
    paramsB: 1.5,
    hfRepo: 'Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF',
    hfRevision: 'mock-rev-qwen25-coder-15b',
    file: 'qwen2.5-coder-1.5b-instruct-q4_k_m.gguf',
    sha256: '0000000000000000000000000000000000000000000000000000000000000004',
    sizeBytes: 1020 * MB,
    quant: 'Q4_K_M',
    trainedCtx: 32768,
    kvBytesPerToken: 28672,
    tags: ['coding', 'chat', 'study'],
    qualityTier: 3,
    license: {
      name: 'Apache-2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      requiresAcceptance: false
    }
  },
  {
    id: 'gemma-4-e2b-it-q4km',
    displayName: 'Gemma 4 E2B Vision',
    family: 'gemma',
    paramsB: 2.3,
    hfRepo: 'ggml-org/gemma-4-E2B-it-GGUF',
    hfRevision: 'mock-rev-gemma4-e2b',
    file: 'gemma-4-E2B-it-Q4_K_M.gguf',
    sha256: '0000000000000000000000000000000000000000000000000000000000000005',
    sizeBytes: 1550 * MB,
    quant: 'Q4_K_M',
    trainedCtx: 32768,
    kvBytesPerToken: 65536,
    tags: ['chat', 'study', 'writing', 'summarise', 'vision'],
    qualityTier: 4,
    mmproj: {
      file: 'mmproj-gemma-4-E2B-it-f16.gguf',
      sha256: '0000000000000000000000000000000000000000000000000000000000000105',
      sizeBytes: 320 * MB
    },
    license: {
      name: 'Apache-2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      requiresAcceptance: false
    }
  },
  {
    id: 'llama-3.2-3b-instruct-q4km',
    displayName: 'Llama 3.2 3B Instruct',
    family: 'llama',
    paramsB: 3.0,
    hfRepo: 'bartowski/Llama-3.2-3B-Instruct-GGUF',
    hfRevision: 'mock-rev-llama32-3b',
    file: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    sha256: '0000000000000000000000000000000000000000000000000000000000000006',
    sizeBytes: 2020 * MB,
    quant: 'Q4_K_M',
    trainedCtx: 131072,
    kvBytesPerToken: 114688,
    tags: ['chat', 'study', 'writing', 'summarise', 'tools'],
    qualityTier: 4,
    license: {
      name: 'Llama 3.2 Community License',
      url: 'https://www.llama.com/llama3_2/license/',
      requiresAcceptance: true
    }
  },
  {
    id: 'qwen2.5-coder-3b-instruct-q4km',
    displayName: 'Qwen 2.5 Coder 3B',
    family: 'qwen',
    paramsB: 3.0,
    hfRepo: 'Qwen/Qwen2.5-Coder-3B-Instruct-GGUF',
    hfRevision: 'mock-rev-qwen25-coder-3b',
    file: 'qwen2.5-coder-3b-instruct-q4_k_m.gguf',
    sha256: '0000000000000000000000000000000000000000000000000000000000000007',
    sizeBytes: 1930 * MB,
    quant: 'Q4_K_M',
    trainedCtx: 32768,
    kvBytesPerToken: 73728,
    tags: ['coding', 'chat', 'tools'],
    qualityTier: 4,
    license: {
      name: 'Apache-2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      requiresAcceptance: false
    }
  },
  {
    id: 'phi-4-mini-instruct-q4km',
    displayName: 'Phi-4 Mini 3.8B Instruct',
    family: 'phi',
    paramsB: 3.8,
    hfRepo: 'bartowski/Phi-4-mini-instruct-GGUF',
    hfRevision: 'mock-rev-phi4-mini',
    file: 'Phi-4-mini-instruct-Q4_K_M.gguf',
    sha256: '0000000000000000000000000000000000000000000000000000000000000008',
    sizeBytes: 2490 * MB,
    quant: 'Q4_K_M',
    trainedCtx: 131072,
    kvBytesPerToken: 131072,
    tags: ['chat', 'study', 'coding', 'writing', 'summarise', 'tools'],
    qualityTier: 5,
    license: {
      name: 'MIT',
      url: 'https://opensource.org/licenses/MIT',
      requiresAcceptance: false
    }
  }
];

export class MockDeviceProfiler implements DeviceProfiler {
  constructor(private readonly profile: DeviceProfile = MOCK_DEVICE_PROFILES.low4Gb!) {}

  async getProfile(): Promise<DeviceProfile> {
    return { ...this.profile, abi: [...this.profile.abi] };
  }

  async refreshMemoryAndThermals() {
    return {
      availRamBytes: this.profile.availRamBytes,
      freeStorageBytes: this.profile.freeStorageBytes,
      thermalStatus: this.profile.thermalStatus,
      isBatterySaverOn: this.profile.isBatterySaverOn
    };
  }
}

const INTENT_TO_TAGS: Record<UseCaseIntent, CatalogTag[]> = {
  chatting: ['chat'],
  study: ['chat', 'study'],
  coding: ['coding'],
  writing: ['writing'],
  summarise: ['summarise'],
  images: ['vision']
};

function defaultCtxForProfile(profile: DeviceProfile): number {
  const ramGb = profile.totalRamBytes / GB;
  if (ramGb <= 4.5) return 2048;
  if (ramGb <= 6.5) return 4096;
  if (ramGb <= 9) return 4096;
  return 8192;
}

export class MockRecommender implements Recommender {
  constructor(private readonly catalog: readonly CatalogEntry[] = MOCK_CATALOG) {}

  computeMemoryBudgetBytes(profile: DeviceProfile): number {
    return Math.min(0.45 * profile.totalRamBytes, 0.8 * profile.availRamBytes);
  }

  estimateModelMemoryBytes(entry: CatalogEntry, nCtx: number): number {
    const runtimeOverhead = 400 * MB;
    const mmproj = entry.mmproj ? entry.mmproj.sizeBytes : 0;
    return entry.sizeBytes + nCtx * entry.kvBytesPerToken + runtimeOverhead + mmproj;
  }

  recommend(
    profile: DeviceProfile,
    intents: UseCaseIntent[],
    prefersSpeed: boolean,
    benchmarks: BenchmarkResult[] = []
  ): Recommendation[] {
    const budget = this.computeMemoryBudgetBytes(profile);
    const nCtx = defaultCtxForProfile(profile);
    const requiredVision = intents.includes('images');
    const targetTps = intents.length === 1 && intents[0] === 'chatting' ? 8 : 5;

    const candidates = this.catalog
      .filter((m) => (m.sizeBytes + (m.mmproj?.sizeBytes ?? 0)) * 1.2 < profile.freeStorageBytes)
      .filter((m) => this.estimateModelMemoryBytes(m, nCtx) <= budget)
      .filter((m) => !requiredVision || m.tags.includes('vision'))
      .filter((m) => (m.minAndroidApi ? profile.androidApi >= m.minAndroidApi : true));

    if (candidates.length === 0) return [];

    const requiredTags = new Set<CatalogTag>();
    for (const intent of intents) {
      for (const t of INTENT_TO_TAGS[intent]) requiredTags.add(t);
    }

    const scored = candidates.map((entry) => {
      const matched =
        requiredTags.size === 0
          ? 1
          : [...requiredTags].filter((t) => entry.tags.includes(t)).length / requiredTags.size;
      const quality = entry.qualityTier / 5;

      const measured = benchmarks.find((b) => b.modelId === entry.id);
      const estTps = measured ? measured.decodeTokensPerSec : Math.max(2.5, 16 / Math.max(0.5, entry.paramsB));
      const speed = Math.min(estTps / targetTps, 1);

      const weights = prefersSpeed ? { a: 0.3, q: 0.2, s: 0.5 } : { a: 0.3, q: 0.5, s: 0.2 };
      const score = weights.a * matched + weights.q * quality + weights.s * speed;

      return {
        entry,
        score,
        recommendedCtx: Math.min(nCtx, entry.trainedCtx),
        estimatedMemoryBytes: this.estimateModelMemoryBytes(entry, Math.min(nCtx, entry.trainedCtx)),
        estimatedTokensPerSec: Number(estTps.toFixed(1))
      };
    });

    const byScore = [...scored].sort((a, b) => b.score - a.score);
    const best = byScore[0]!;
    const faster = [...scored].sort((a, b) => b.estimatedTokensPerSec - a.estimatedTokensPerSec)[0]!;
    const smarter = [...scored].sort((a, b) => b.entry.paramsB - a.entry.paramsB || b.score - a.score)[0]!;

    const result: Recommendation[] = [
      {
        slot: 'best_fit',
        ...best,
        reasons: ['Balanced fit for your RAM budget and selected goals']
      }
    ];

    if (faster.entry.id !== best.entry.id) {
      result.push({
        slot: 'faster',
        ...faster,
        reasons: ['Smallest footprint for quickest replies']
      });
    }

    if (smarter.entry.id !== best.entry.id && smarter.entry.id !== faster.entry.id) {
      result.push({
        slot: 'smarter',
        ...smarter,
        reasons: ['Largest capable model inside your memory ceiling']
      });
    }

    return result;
  }
}
