import {
  AndroidDeviceProfiler,
  classifyRamTier,
  computeSafeMemoryBudgetBytes,
  normalizeThermalStatus,
  parseDeviceProfile,
  type RavenDeviceNativeModule
} from '../index';

const GB = 1024 * 1024 * 1024;

describe('@raven/device AndroidDeviceProfiler', () => {
  it('parses native Android DeviceProfile and computes conservative memory budget', async () => {
    const nativeMock: RavenDeviceNativeModule = {
      getDeviceProfileAsync: async () => ({
        totalRamBytes: 4 * GB,
        availRamBytes: 2.1 * GB,
        freeStorageBytes: 9.5 * GB,
        totalStorageBytes: 64 * GB,
        abi: ['arm64-v8a', 'armeabi-v7a'],
        socModel: 'SM6225',
        androidApi: 34,
        cpuCores: 8,
        hasVulkan: true,
        isLowRamDevice: false,
        thermalStatus: 'light',
        isBatterySaverOn: false,
        modelName: 'Moto G42'
      }),
      refreshMemoryAndThermalsAsync: async () => ({
        totalRamBytes: 4 * GB,
        availRamBytes: 1.7 * GB,
        freeStorageBytes: 8.8 * GB,
        thermalStatus: 'moderate',
        isBatterySaverOn: true
      })
    };

    const profiler = new AndroidDeviceProfiler(nativeMock);
    const snapshot = await profiler.getSnapshot();

    expect(snapshot.modelName).toBe('Moto G42');
    expect(snapshot.ramTier).toBe('4gb');
    expect(snapshot.profile.socModel).toBe('SM6225');
    expect(snapshot.profile.hasVulkan).toBe(true);
    expect(snapshot.profile.thermalStatus).toBe('light');
    expect(snapshot.safeMemoryBudgetBytes).toBeCloseTo(0.8 * 2.1 * GB, -2);

    const refreshed = await profiler.refreshMemoryAndThermals();
    expect(refreshed.availRamBytes).toBeCloseTo(1.7 * GB, -2);
    expect(refreshed.thermalStatus).toBe('moderate');
    expect(refreshed.isBatterySaverOn).toBe(true);
  });

  it('falls back safely when native module is absent or throws', async () => {
    const brokenNative: RavenDeviceNativeModule = {
      getDeviceProfileAsync: async () => {
        throw new Error('Bridge unavailable');
      },
      refreshMemoryAndThermalsAsync: async () => {
        throw new Error('Bridge unavailable');
      }
    };

    const profiler = new AndroidDeviceProfiler(brokenNative);
    const profile = await profiler.getProfile();
    expect(profile.totalRamBytes).toBe(4 * GB);
    expect(profile.abi).toContain('arm64-v8a');
    expect(computeSafeMemoryBudgetBytes(profile)).toBeLessThanOrEqual(0.45 * 4 * GB + 1);
  });

  it('classifies RAM tiers and sanitizes malformed payloads', () => {
    expect(classifyRamTier(4 * GB)).toBe('4gb');
    expect(classifyRamTier(6 * GB)).toBe('6gb');
    expect(classifyRamTier(8 * GB)).toBe('8gb');
    expect(classifyRamTier(12 * GB)).toBe('12gb_plus');

    expect(normalizeThermalStatus('SEVERE')).toBe('severe');
    expect(normalizeThermalStatus('bogus')).toBe('unknown');

    const parsed = parseDeviceProfile({
      totalRamBytes: 6 * GB,
      availRamBytes: 9 * GB, // clamped to totalRamBytes
      abi: [],
      androidApi: 35.8,
      cpuCores: 8
    });
    expect(parsed.availRamBytes).toBe(6 * GB);
    expect(parsed.androidApi).toBe(35);
    expect(parsed.abi.length).toBeGreaterThan(0);
  });
});
