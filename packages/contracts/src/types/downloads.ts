import type { CatalogEntry } from './catalog';

export type DownloadStatus =
  | 'queued'
  | 'preflight'
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'installing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadProgress {
  modelId: string;
  status: DownloadStatus;
  bytesDownloaded: number;
  totalBytes: number;
  progress: number;
  speedBytesPerSec?: number;
  errorMessage?: string;
}

export interface DownloadPreflightResult {
  ok: boolean;
  requiredBytes: number;
  freeBytes: number;
  warnings: Array<'mobile_data_over_200mb' | 'battery_saver_or_low_battery' | 'license_acceptance_required'>;
  blockingReason?: 'insufficient_storage' | 'unsupported_abi' | 'missing_license_acceptance';
}

export interface DownloadStartOptions {
  allowMobileData?: boolean;
  acceptedLicense?: boolean;
  /** When false on a vision entry with mmproj, only the base GGUF is downloaded. */
  includeMmproj?: boolean;
}

export type DownloadProgressListener = (progress: DownloadProgress) => void;

export interface DownloadManager {
  preflight(entry: CatalogEntry, options?: DownloadStartOptions): Promise<DownloadPreflightResult>;
  start(entry: CatalogEntry, options?: DownloadStartOptions): Promise<void>;
  pause(modelId: string): Promise<void>;
  resume(modelId: string): Promise<void>;
  cancel(modelId: string): Promise<void>;
  getProgress(modelId: string): Promise<DownloadProgress | null>;
  onProgress(modelId: string, listener: DownloadProgressListener): () => void;
}
