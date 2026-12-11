export type ThermalStatus =
  | 'none'
  | 'light'
  | 'moderate'
  | 'severe'
  | 'critical'
  | 'emergency'
  | 'shutdown'
  | 'unknown';

export type RamTier = '4gb' | '6gb' | '8gb' | '12gb_plus';

export interface DeviceProfile {
  /** ActivityManager.MemoryInfo.totalMem */
  totalRamBytes: number;
  /** Available RAM at scan time; re-checked before loading a model */
  availRamBytes: number;
  /** Free internal app storage in bytes */
  freeStorageBytes: number;
  /** Supported ABIs, preferring arm64-v8a */
  abi: string[];
  /** Build.SOC_MODEL on Android 12+ */
  socModel?: string;
  androidApi: number;
  cpuCores: number;
  hasVulkan?: boolean;
  isLowRamDevice: boolean;
  thermalStatus?: ThermalStatus;
  isBatterySaverOn?: boolean;
}

export interface DeviceProfiler {
  getProfile(): Promise<DeviceProfile>;
  refreshMemoryAndThermals(): Promise<
    Pick<DeviceProfile, 'availRamBytes' | 'freeStorageBytes' | 'thermalStatus' | 'isBatterySaverOn'>
  >;
}
