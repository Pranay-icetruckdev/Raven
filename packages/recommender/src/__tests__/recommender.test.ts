import { CURATED_CATALOG } from '@raven/catalog';
import type { BenchmarkResult, DeviceProfile, UseCaseIntent } from '@raven/contracts';
import { MOCK_CATALOG } from '@raven/contracts/mocks';
import { RavenRecommender } from '../index';

const MB = 1024 * 1024;
const GB = 1024 * MB;

interface ProfileFixture {
  name: string;
  profile: DeviceProfile;
  intents: UseCaseIntent[];
  prefersSpeed: boolean;
  expectEmpty?: boolean;
  expectedCtx?: number;
  expectedMaxBudgetGb?: number;
}

const FIXTURES: ProfileFixture[] = [
  {
    name: '01_4gb_chat_speed',
    profile: {
      totalRamBytes: 4 * GB,
      availRamBytes: 2.3 * GB,
      freeStorageBytes: 12 * GB,
      abi: ['arm64-v8a', 'armeabi-v7a'],
      androidApi: 34,
      cpuCores: 8,
      hasVulkan: true,
      isLowRamDevice: false,
      thermalStatus: 'none',
      isBatterySaverOn: false
    },
    intents: ['chatting'],
    prefersSpeed: true,
    expectedCtx: 2048,
    expectedMaxBudgetGb: 1.81
  },
  {
    name: '02_4gb_coding_quality',
    profile: {
      totalRamBytes: 4 * GB,
      availRamBytes: 2.25 * GB,
      freeStorageBytes: 10 * GB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      hasVulkan: false,
      isLowRamDevice: false,
      thermalStatus: 'none',
      isBatterySaverOn: false
    },
    intents: ['coding', 'study'],
    prefersSpeed: false,
    expectedCtx: 2048,
    expectedMaxBudgetGb: 1.81
  },
  {
    name: '03_4gb_tight_avail_ram',
    profile: {
      totalRamBytes: 4 * GB,
      availRamBytes: 1.5 * GB,
      freeStorageBytes: 16 * GB,
      abi: ['arm64-v8a'],
      androidApi: 33,
      cpuCores: 8,
      hasVulkan: true,
      isLowRamDevice: false,
      thermalStatus: 'light',
      isBatterySaverOn: false
    },
    intents: ['chatting', 'summarise'],
    prefersSpeed: true,
    expectedCtx: 2048,
    expectedMaxBudgetGb: 1.21
  },
  {
    name: '04_4gb_android_go_low_ram',
    profile: {
      totalRamBytes: 4 * GB,
      availRamBytes: 2.0 * GB,
      freeStorageBytes: 8 * GB,
      abi: ['arm64-v8a'],
      androidApi: 33,
      cpuCores: 4,
      hasVulkan: false,
      isLowRamDevice: true,
      thermalStatus: 'none',
      isBatterySaverOn: false
    },
    intents: ['chatting'],
    prefersSpeed: true,
    expectedCtx: 2048,
    expectedMaxBudgetGb: 1.45
  },
  {
    name: '05_4gb_low_storage_only_05b_fits',
    profile: {
      totalRamBytes: 4 * GB,
      availRamBytes: 2.3 * GB,
      freeStorageBytes: 600 * MB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      isLowRamDevice: false,
      thermalStatus: 'none'
    },
    intents: ['chatting', 'study'],
    prefersSpeed: false,
    expectedCtx: 2048
  },
  {
    name: '06_4gb_insufficient_storage_empty',
    profile: {
      totalRamBytes: 4 * GB,
      availRamBytes: 2.3 * GB,
      freeStorageBytes: 200 * MB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      isLowRamDevice: false
    },
    intents: ['chatting'],
    prefersSpeed: true,
    expectEmpty: true
  },
  {
    name: '07_4gb_severe_thermal_battery_saver',
    profile: {
      totalRamBytes: 4 * GB,
      availRamBytes: 2.1 * GB,
      freeStorageBytes: 15 * GB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      isLowRamDevice: false,
      thermalStatus: 'severe',
      isBatterySaverOn: true
    },
    intents: ['writing'],
    prefersSpeed: true,
    expectedCtx: 2048
  },
  {
    name: '08_6gb_balanced_study_speed',
    profile: {
      totalRamBytes: 6 * GB,
      availRamBytes: 3.6 * GB,
      freeStorageBytes: 32 * GB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      hasVulkan: true,
      isLowRamDevice: false,
      thermalStatus: 'none',
      isBatterySaverOn: false
    },
    intents: ['chatting', 'study'],
    prefersSpeed: true,
    expectedCtx: 4096
  },
  {
    name: '09_6gb_coding_quality',
    profile: {
      totalRamBytes: 6 * GB,
      availRamBytes: 3.7 * GB,
      freeStorageBytes: 32 * GB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      hasVulkan: true,
      isLowRamDevice: false,
      thermalStatus: 'none'
    },
    intents: ['coding'],
    prefersSpeed: false,
    expectedCtx: 4096
  },
  {
    name: '10_6gb_writing_summarise',
    profile: {
      totalRamBytes: 6 * GB,
      availRamBytes: 3.4 * GB,
      freeStorageBytes: 20 * GB,
      abi: ['arm64-v8a'],
      androidApi: 33,
      cpuCores: 8,
      isLowRamDevice: false
    },
    intents: ['writing', 'summarise'],
    prefersSpeed: false,
    expectedCtx: 4096
  },
  {
    name: '11_6gb_low_avail_ram_pressure',
    profile: {
      totalRamBytes: 6 * GB,
      availRamBytes: 2.0 * GB,
      freeStorageBytes: 24 * GB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      isLowRamDevice: false
    },
    intents: ['chatting'],
    prefersSpeed: true,
    expectedCtx: 4096,
    expectedMaxBudgetGb: 1.61
  },
  {
    name: '12_6gb_low_storage_1_5gb',
    profile: {
      totalRamBytes: 6 * GB,
      availRamBytes: 3.5 * GB,
      freeStorageBytes: 1.5 * GB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      isLowRamDevice: false
    },
    intents: ['coding'],
    prefersSpeed: false,
    expectedCtx: 4096
  },
  {
    name: '13_8gb_coding_quality',
    profile: {
      totalRamBytes: 8 * GB,
      availRamBytes: 5.2 * GB,
      freeStorageBytes: 64 * GB,
      abi: ['arm64-v8a'],
      androidApi: 35,
      cpuCores: 8,
      hasVulkan: true,
      isLowRamDevice: false,
      thermalStatus: 'none'
    },
    intents: ['coding', 'study', 'writing'],
    prefersSpeed: false,
    expectedCtx: 4096
  },
  {
    name: '14_8gb_chat_speed',
    profile: {
      totalRamBytes: 8 * GB,
      availRamBytes: 5.0 * GB,
      freeStorageBytes: 64 * GB,
      abi: ['arm64-v8a'],
      androidApi: 35,
      cpuCores: 8,
      hasVulkan: true,
      isLowRamDevice: false
    },
    intents: ['chatting'],
    prefersSpeed: true,
    expectedCtx: 4096
  },
  {
    name: '15_8gb_moderate_thermal',
    profile: {
      totalRamBytes: 8 * GB,
      availRamBytes: 4.5 * GB,
      freeStorageBytes: 40 * GB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      hasVulkan: true,
      isLowRamDevice: false,
      thermalStatus: 'moderate'
    },
    intents: ['summarise', 'writing'],
    prefersSpeed: true,
    expectedCtx: 4096
  },
  {
    name: '16_8gb_tight_avail_ram',
    profile: {
      totalRamBytes: 8 * GB,
      availRamBytes: 2.5 * GB,
      freeStorageBytes: 50 * GB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      isLowRamDevice: false
    },
    intents: ['coding'],
    prefersSpeed: false,
    expectedCtx: 4096,
    expectedMaxBudgetGb: 2.01
  },
  {
    name: '17_12gb_flagship_quality',
    profile: {
      totalRamBytes: 12 * GB,
      availRamBytes: 8.0 * GB,
      freeStorageBytes: 128 * GB,
      abi: ['arm64-v8a'],
      androidApi: 35,
      cpuCores: 8,
      hasVulkan: true,
      isLowRamDevice: false,
      thermalStatus: 'none'
    },
    intents: ['coding', 'writing', 'summarise'],
    prefersSpeed: false,
    expectedCtx: 8192
  },
  {
    name: '18_12gb_flagship_speed',
    profile: {
      totalRamBytes: 12 * GB,
      availRamBytes: 7.5 * GB,
      freeStorageBytes: 128 * GB,
      abi: ['arm64-v8a'],
      androidApi: 35,
      cpuCores: 8,
      hasVulkan: true,
      isLowRamDevice: false
    },
    intents: ['chatting'],
    prefersSpeed: true,
    expectedCtx: 8192
  },
  {
    name: '19_16gb_flagship_all_rounder',
    profile: {
      totalRamBytes: 16 * GB,
      availRamBytes: 11 * GB,
      freeStorageBytes: 256 * GB,
      abi: ['arm64-v8a'],
      androidApi: 36,
      cpuCores: 8,
      hasVulkan: true,
      isLowRamDevice: false
    },
    intents: ['study', 'summarise'],
    prefersSpeed: false,
    expectedCtx: 8192
  },
  {
    name: '20_4gb_critical_zero_ram_empty',
    profile: {
      totalRamBytes: 4 * GB,
      availRamBytes: 256 * MB,
      freeStorageBytes: 10 * GB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      isLowRamDevice: false
    },
    intents: ['chatting'],
    prefersSpeed: true,
    expectEmpty: true
  },
  {
    name: '21_4gb_images_intent_graceful_fallback',
    profile: {
      totalRamBytes: 4 * GB,
      availRamBytes: 2.3 * GB,
      freeStorageBytes: 12 * GB,
      abi: ['arm64-v8a'],
      androidApi: 34,
      cpuCores: 8,
      isLowRamDevice: false
    },
    intents: ['images', 'study'],
    prefersSpeed: true,
    expectedCtx: 2048
  },
  {
    name: '22_8gb_legacy_api_24',
    profile: {
      totalRamBytes: 8 * GB,
      availRamBytes: 5.0 * GB,
      freeStorageBytes: 32 * GB,
      abi: ['arm64-v8a'],
      androidApi: 24,
      cpuCores: 8,
      isLowRamDevice: false
    },
    intents: ['chatting'],
    prefersSpeed: false,
    expectedCtx: 4096
  }
];

describe('@raven/recommender', () => {
  const recommender = new RavenRecommender(CURATED_CATALOG);

  it.each(FIXTURES)(
    'validates memory & context bounds for fixture $name',
    (fixture) => {
      const budget = recommender.computeMemoryBudgetBytes(fixture.profile);
      if (fixture.expectedMaxBudgetGb !== undefined) {
        expect(budget).toBeLessThanOrEqual(fixture.expectedMaxBudgetGb * GB);
      }

      const recs = recommender.recommend(
        fixture.profile,
        fixture.intents,
        fixture.prefersSpeed
      );

      if (fixture.expectEmpty) {
        expect(recs).toEqual([]);
        return;
      }

      expect(recs.length).toBeGreaterThan(0);
      expect(recs[0]!.slot).toBe('best_fit');

      for (const rec of recs) {
        expect(rec.estimatedMemoryBytes).toBeLessThanOrEqual(budget);
        expect((rec.entry.sizeBytes + (rec.entry.mmproj?.sizeBytes ?? 0)) * 1.2).toBeLessThanOrEqual(
          fixture.profile.freeStorageBytes
        );
        if (fixture.expectedCtx !== undefined) {
          expect(rec.recommendedCtx).toBeLessThanOrEqual(fixture.expectedCtx);
        }
      }
    }
  );

  it('enforces vision tag filtering when vision-capable models fit the device', () => {
    const mockRec = new RavenRecommender(MOCK_CATALOG);
    const eightGb = FIXTURES.find((f) => f.name === '13_8gb_coding_quality')!.profile;
    const visionRecs = mockRec.recommend(eightGb, ['images'], false);
    expect(visionRecs.length).toBeGreaterThan(0);
    expect(visionRecs.every((r) => r.entry.tags.includes('vision'))).toBe(true);
  });

  it('adjusts recommendations using measured benchmark results and flags <3 tok/s', () => {
    const fourGb = FIXTURES[0]!.profile;
    const slowBench: BenchmarkResult = {
      id: 'bench_slow',
      modelId: 'qwen2.5-coder-1.5b-instruct-q4km',
      totalRamBytes: fourGb.totalRamBytes,
      nCtx: 2048,
      promptTokensPerSec: 8,
      decodeTokensPerSec: 2.1,
      peakRamBytes: 1.5 * GB,
      thermalStatus: 'none',
      measuredAt: Date.now()
    };
    const fastBench: BenchmarkResult = {
      id: 'bench_fast',
      modelId: 'qwen2.5-0.5b-instruct-q4km',
      totalRamBytes: fourGb.totalRamBytes,
      nCtx: 2048,
      promptTokensPerSec: 65,
      decodeTokensPerSec: 22.4,
      peakRamBytes: 750 * MB,
      thermalStatus: 'none',
      measuredAt: Date.now()
    };

    const recs = recommender.recommend(fourGb, ['chatting', 'coding'], true, [
      slowBench,
      fastBench
    ]);

    const qwen05 = recs.find((r) => r.entry.id === 'qwen2.5-0.5b-instruct-q4km');
    expect(qwen05?.estimatedTokensPerSec).toBe(22.4);
    expect(qwen05?.reasons.some((r) => r.includes('Calibrated from device bench'))).toBe(true);

    const coderRec = recs.find((r) => r.entry.id === 'qwen2.5-coder-1.5b-instruct-q4km');
    expect(coderRec?.slot).not.toBe('best_fit');
    if (coderRec) {
      expect(coderRec.reasons.some((r) => r.includes('<3 tok/s'))).toBe(true);
    }
  });

  it('prefers coding models for coding intent and smaller models when prefersSpeed is true on 4 GB', () => {
    const fourGb = FIXTURES[1]!.profile;
    const codingQuality = recommender.recommend(fourGb, ['coding'], false);
    expect(codingQuality[0]!.entry.id).toBe('qwen2.5-coder-1.5b-instruct-q4km');

    const chatSpeed = recommender.recommend(fourGb, ['chatting'], true);
    expect(chatSpeed[0]!.entry.paramsB).toBeLessThanOrEqual(1.0);
  });
});
