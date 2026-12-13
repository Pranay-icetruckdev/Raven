import type { DeviceProfile, DeviceProfiler, RamTier, ThermalStatus } from '@raven/contracts';

export interface RawNativeDevicePayload {
  totalRamBytes?: number;
  availRamBytes?: number;
  freeStorageBytes?: number;
  totalStorageBytes?: number;
  abi?: string[];
  socModel?: string | null;
  androidApi?: number;
  cpuCores?: number;
  hasVulkan?: boolean;
  isLowRamDevice?: boolean;
  thermalStatus?: string;
  isBatterySaverOn?: boolean;
  modelName?: string | null;
}

export interface RavenDeviceNativeModule {
  getDeviceProfileAsync(): Promise<RawNativeDevicePayload>;
  refreshMemoryAndThermalsAsync(): Promise<RawNativeDevicePayload>;
}

export interface ExtendedDeviceSnapshot {
  profile: DeviceProfile;
  totalStorageBytes: number;
  modelName?: string;
  ramTier: RamTier;
  safeMemoryBudgetBytes: number;
}

const GB = 1024 * 1024 * 1024;

const VALID_THERMAL: ReadonlySet<ThermalStatus> = new Set<ThermalStatus>([
  'none',
  'light',
  'moderate',
  'severe',
  'critical',
  'emergency',
  'shutdown',
  'unknown'
]);

const FALLBACK_PROFILE: DeviceProfile = {
  totalRamBytes: 4 * GB,
  availRamBytes: 2.3 * GB,
  freeStorageBytes: 12 * GB,
  abi: ['arm64-v8a', 'armeabi-v7a'],
  socModel: 'Android-Fallback',
  androidApi: 34,
  cpuCores: 8,
  hasVulkan: false,
  isLowRamDevice: false,
  thermalStatus: 'unknown',
  isBatterySaverOn: false
};

export function normalizeThermalStatus(raw?: string | null): ThermalStatus {
  if (!raw) return 'unknown';
  const normalized = raw.toLowerCase() as ThermalStatus;
  return VALID_THERMAL.has(normalized) ? normalized : 'unknown';
}

export function classifyRamTier(totalRamBytes: number): RamTier {
  const gb = totalRamBytes / GB;
  if (gb <= 4.5) return '4gb';
  if (gb <= 6.5) return '6gb';
  if (gb <= 9.0) return '8gb';
  return '12gb_plus';
}

export function computeSafeMemoryBudgetBytes(profile: DeviceProfile): number {
  return Math.min(0.45 * profile.totalRamBytes, 0.8 * profile.availRamBytes);
}

export function parseDeviceProfile(
  raw: RawNativeDevicePayload | null | undefined,
  fallback: DeviceProfile = FALLBACK_PROFILE
): DeviceProfile {
  if (!raw) {
    return { ...fallback, abi: [...fallback.abi] };
  }

  const totalRamBytes =
    typeof raw.totalRamBytes === 'number' && raw.totalRamBytes > 0
      ? raw.totalRamBytes
      : fallback.totalRamBytes;
  const availRamBytes =
    typeof raw.availRamBytes === 'number' && raw.availRamBytes > 0
      ? Math.min(raw.availRamBytes, totalRamBytes)
      : Math.min(fallback.availRamBytes, totalRamBytes);
  const freeStorageBytes =
    typeof raw.freeStorageBytes === 'number' && raw.freeStorageBytes >= 0
      ? raw.freeStorageBytes
      : fallback.freeStorageBytes;
  const abi =
    Array.isArray(raw.abi) && raw.abi.length > 0
      ? raw.abi.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [...fallback.abi];

  return {
    totalRamBytes,
    availRamBytes,
    freeStorageBytes,
    abi: abi.length > 0 ? abi : [...fallback.abi],
    socModel: typeof raw.socModel === 'string' && raw.socModel.trim() ? raw.socModel.trim() : fallback.socModel,
    androidApi:
      typeof raw.androidApi === 'number' && raw.androidApi > 0
        ? Math.floor(raw.androidApi)
        : fallback.androidApi,
    cpuCores:
      typeof raw.cpuCores === 'number' && raw.cpuCores > 0
        ? Math.floor(raw.cpuCores)
        : fallback.cpuCores,
    hasVulkan: typeof raw.hasVulkan === 'boolean' ? raw.hasVulkan : fallback.hasVulkan,
    isLowRamDevice:
      typeof raw.isLowRamDevice === 'boolean' ? raw.isLowRamDevice : fallback.isLowRamDevice,
    thermalStatus: normalizeThermalStatus(raw.thermalStatus),
    isBatterySaverOn:
      typeof raw.isBatterySaverOn === 'boolean' ? raw.isBatterySaverOn : fallback.isBatterySaverOn
  };
}

export function loadOptionalRavenDeviceModule(): RavenDeviceNativeModule | null {
  try {
    // Dynamic lookup avoids hard-requiring React Native / Expo runtime during Node unit tests.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expoCore = require('expo-modules-core') as {
      requireOptionalNativeModule?: <T>(name: string) => T | null;
    };
    if (typeof expoCore.requireOptionalNativeModule === 'function') {
      return expoCore.requireOptionalNativeModule<RavenDeviceNativeModule>('RavenDevice');
    }
  } catch {
    // Expected in non-RN environments (Node Jest, web SSR).
  }
  return null;
}

export class AndroidDeviceProfiler implements DeviceProfiler {
  constructor(
    private readonly nativeModule: RavenDeviceNativeModule | null = loadOptionalRavenDeviceModule(),
    private readonly fallbackProfile: DeviceProfile = FALLBACK_PROFILE
  ) {}

  async getSnapshot(): Promise<ExtendedDeviceSnapshot> {
    let raw: RawNativeDevicePayload | null = null;
    if (this.nativeModule) {
      try {
        raw = await this.nativeModule.getDeviceProfileAsync();
      } catch {
        raw = null;
      }
    }

    const profile = parseDeviceProfile(raw, this.fallbackProfile);
    const totalStorageBytes =
      raw && typeof raw.totalStorageBytes === 'number' && raw.totalStorageBytes > 0
        ? raw.totalStorageBytes
        : Math.max(profile.freeStorageBytes * 2, 64 * GB);

    return {
      profile,
      totalStorageBytes,
      modelName:
        raw && typeof raw.modelName === 'string' && raw.modelName.trim()
          ? raw.modelName.trim()
          : undefined,
      ramTier: classifyRamTier(profile.totalRamBytes),
      safeMemoryBudgetBytes: computeSafeMemoryBudgetBytes(profile)
    };
  }

  async getProfile(): Promise<DeviceProfile> {
    const snap = await this.getSnapshot();
    return snap.profile;
  }

  async refreshMemoryAndThermals() {
    if (this.nativeModule) {
      try {
        const raw = await this.nativeModule.refreshMemoryAndThermalsAsync();
        const parsed = parseDeviceProfile(raw, this.fallbackProfile);
        return {
          availRamBytes: parsed.availRamBytes,
          freeStorageBytes: parsed.freeStorageBytes,
          thermalStatus: parsed.thermalStatus,
          isBatterySaverOn: parsed.isBatterySaverOn
        };
      } catch {
        // Fall back to safe static snapshot on error.
      }
    }
    return {
      availRamBytes: this.fallbackProfile.availRamBytes,
      freeStorageBytes: this.fallbackProfile.freeStorageBytes,
      thermalStatus: this.fallbackProfile.thermalStatus,
      isBatterySaverOn: this.fallbackProfile.isBatterySaverOn
    };
  }
}

export function createDeviceProfiler(
  fallbackProfile?: DeviceProfile
): AndroidDeviceProfiler {
  return new AndroidDeviceProfiler(loadOptionalRavenDeviceModule(), fallbackProfile);
}
