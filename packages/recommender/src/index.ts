import { CURATED_CATALOG } from '@raven/catalog';
import type {
  BenchmarkResult,
  CatalogEntry,
  CatalogTag,
  DeviceProfile,
  Recommendation,
  Recommender,
  UseCaseIntent
} from '@raven/contracts';

const MB = 1024 * 1024;
const GB = 1024 * MB;
const RUNTIME_OVERHEAD_BYTES = 380 * MB;

const INTENT_TO_TAGS: Record<UseCaseIntent, CatalogTag[]> = {
  chatting: ['chat'],
  study: ['chat', 'study'],
  coding: ['coding'],
  writing: ['writing'],
  summarise: ['summarise'],
  images: ['vision']
};

export function targetContextForDevice(profile: DeviceProfile): number {
  const ramGb = profile.totalRamBytes / GB;
  if (profile.isLowRamDevice || ramGb <= 4.5) return 2048;
  if (ramGb <= 6.5) return 4096;
  if (ramGb <= 9.0) return 4096;
  return 8192;
}

export function estimatePriorTokensPerSec(
  entry: CatalogEntry,
  profile: DeviceProfile
): number {
  const baseByParams = 14 / Math.max(0.45, entry.paramsB);
  const quantFactor = entry.quant === 'Q8_0' ? 0.58 : 1.0;
  const coreFactor = Math.min(1.25, Math.max(0.65, profile.cpuCores / 8));
  const gpuBonus = profile.hasVulkan ? 1.12 : 1.0;
  const thermalPenalty =
    profile.thermalStatus === 'severe' ||
    profile.thermalStatus === 'critical' ||
    profile.thermalStatus === 'emergency'
      ? 0.65
      : profile.thermalStatus === 'moderate'
        ? 0.85
        : 1.0;
  const batteryPenalty = profile.isBatterySaverOn ? 0.85 : 1.0;
  const lowRamPenalty = profile.isLowRamDevice ? 0.8 : 1.0;

  const est =
    baseByParams * quantFactor * coreFactor * gpuBonus * thermalPenalty * batteryPenalty * lowRamPenalty;
  return Number(Math.max(1.5, Math.min(60, est)).toFixed(1));
}

export class RavenRecommender implements Recommender {
  constructor(private readonly catalog: readonly CatalogEntry[] = CURATED_CATALOG) {}

  computeMemoryBudgetBytes(profile: DeviceProfile): number {
    const raw = Math.min(0.45 * profile.totalRamBytes, 0.8 * profile.availRamBytes);
    return profile.isLowRamDevice ? raw * 0.88 : raw;
  }

  estimateModelMemoryBytes(entry: CatalogEntry, nCtx: number): number {
    const mmprojBytes = entry.mmproj ? entry.mmproj.sizeBytes : 0;
    return entry.sizeBytes + nCtx * entry.kvBytesPerToken + RUNTIME_OVERHEAD_BYTES + mmprojBytes;
  }

  recommend(
    profile: DeviceProfile,
    intents: UseCaseIntent[],
    prefersSpeed: boolean,
    benchmarks: BenchmarkResult[] = []
  ): Recommendation[] {
    if (profile.totalRamBytes <= 0 || profile.availRamBytes <= 0 || profile.freeStorageBytes <= 0) {
      return [];
    }

    const budget = this.computeMemoryBudgetBytes(profile);
    const deviceCtx = targetContextForDevice(profile);
    const requiresVision = intents.includes('images');
    const targetTps = intents.length === 1 && intents[0] === 'chatting' ? 8 : 5;

    const baseCandidates = this.catalog
      .filter((m) => (m.sizeBytes + (m.mmproj?.sizeBytes ?? 0)) * 1.2 <= profile.freeStorageBytes)
      .filter((m) => {
        const ctx = Math.min(deviceCtx, m.trainedCtx);
        return this.estimateModelMemoryBytes(m, ctx) <= budget;
      })
      .filter((m) => (m.minAndroidApi !== undefined ? profile.androidApi >= m.minAndroidApi : true));

    if (baseCandidates.length === 0) {
      return [];
    }

    const hasVisionCandidate = baseCandidates.some((m) => m.tags.includes('vision'));
    const candidates =
      requiresVision && hasVisionCandidate
        ? baseCandidates.filter((m) => m.tags.includes('vision'))
        : baseCandidates;

    const requiredTags = new Set<CatalogTag>();
    for (const intent of intents) {
      for (const tag of INTENT_TO_TAGS[intent]) {
        if (tag === 'vision' && !hasVisionCandidate) continue;
        requiredTags.add(tag);
      }
    }

    const latestBenchByModel = new Map<string, BenchmarkResult>();
    for (const bench of benchmarks) {
      const prev = latestBenchByModel.get(bench.modelId);
      if (!prev || bench.measuredAt >= prev.measuredAt) {
        latestBenchByModel.set(bench.modelId, bench);
      }
    }

    const scored = candidates.map((entry) => {
      const matched =
        requiredTags.size === 0
          ? 1
          : [...requiredTags].filter((t) => entry.tags.includes(t)).length / requiredTags.size;
      const quality = entry.qualityTier / 5;

      const measured = latestBenchByModel.get(entry.id);
      const estTps = measured
        ? measured.decodeTokensPerSec
        : estimatePriorTokensPerSec(entry, profile);

      // Penalize models measured below 3 tok/s so faster models win Best Fit automatically.
      const speedScore =
        measured && measured.decodeTokensPerSec < 3
          ? Math.max(0.05, (measured.decodeTokensPerSec / targetTps) * 0.4)
          : Math.min(estTps / targetTps, 1);

      const weights = prefersSpeed ? { a: 0.3, q: 0.2, s: 0.5 } : { a: 0.3, q: 0.5, s: 0.2 };
      const score = Number((weights.a * matched + weights.q * quality + weights.s * speedScore).toFixed(4));
      const recommendedCtx = Math.min(deviceCtx, entry.trainedCtx);
      const estimatedMemoryBytes = this.estimateModelMemoryBytes(entry, recommendedCtx);

      return {
        entry,
        score,
        recommendedCtx,
        estimatedMemoryBytes,
        estimatedTokensPerSec: Number(estTps.toFixed(1)),
        measured
      };
    });

    const byScore = [...scored].sort((a, b) => b.score - a.score || a.entry.sizeBytes - b.entry.sizeBytes);
    const best = byScore[0]!;
    const faster = [...scored].sort(
      (a, b) =>
        b.estimatedTokensPerSec - a.estimatedTokensPerSec || a.entry.sizeBytes - b.entry.sizeBytes
    )[0]!;
    const smarter = [...scored].sort(
      (a, b) => b.entry.qualityTier - a.entry.qualityTier || b.entry.paramsB - a.entry.paramsB || b.score - a.score
    )[0]!;

    const buildReasons = (
      item: (typeof scored)[number],
      baseReason: string,
      isBestFit = false
    ): string[] => {
      const reasons = [baseReason];
      if (item.measured) {
        if (item.measured.decodeTokensPerSec < 3) {
          reasons.push(
            `Measured ${item.measured.decodeTokensPerSec} tok/s (<3 tok/s); consider Faster tier`
          );
        } else {
          reasons.push(`Calibrated from device bench (${item.measured.decodeTokensPerSec} tok/s)`);
        }
      }
      if (requiresVision && !hasVisionCandidate) {
        reasons.push('Text/OCR fit (cloud or OCR needed for raw images)');
      }
      const headroomRatio = (budget - item.estimatedMemoryBytes) / Math.max(1, budget);
      if (
        isBestFit &&
        smarter.entry.id !== item.entry.id &&
        headroomRatio >= 0.35 &&
        (!item.measured || item.measured.decodeTokensPerSec >= 8)
      ) {
        reasons.push(`Headroom allows stepping up to ${smarter.entry.displayName}`);
      }
      return reasons;
    };

    const result: Recommendation[] = [
      {
        slot: 'best_fit',
        entry: best.entry,
        score: best.score,
        recommendedCtx: best.recommendedCtx,
        estimatedMemoryBytes: best.estimatedMemoryBytes,
        estimatedTokensPerSec: best.estimatedTokensPerSec,
        reasons: buildReasons(
          best,
          prefersSpeed
            ? 'Balanced fit prioritizing snappy token speed within RAM budget'
            : 'Balanced fit prioritizing higher answer quality within RAM budget',
          true
        )
      }
    ];

    if (faster.entry.id !== best.entry.id) {
      result.push({
        slot: 'faster',
        entry: faster.entry,
        score: faster.score,
        recommendedCtx: faster.recommendedCtx,
        estimatedMemoryBytes: faster.estimatedMemoryBytes,
        estimatedTokensPerSec: faster.estimatedTokensPerSec,
        reasons: buildReasons(faster, 'Smallest RAM footprint for fastest token generation')
      });
    }

    if (smarter.entry.id !== best.entry.id && smarter.entry.id !== faster.entry.id) {
      result.push({
        slot: 'smarter',
        entry: smarter.entry,
        score: smarter.score,
        recommendedCtx: smarter.recommendedCtx,
        estimatedMemoryBytes: smarter.estimatedMemoryBytes,
        estimatedTokensPerSec: smarter.estimatedTokensPerSec,
        reasons: buildReasons(smarter, 'Highest capability model inside your safe memory ceiling')
      });
    }

    return result;
  }
}
