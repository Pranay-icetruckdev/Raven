import type { CatalogEntry, InstalledModel } from '@raven/contracts';

export interface DownloadEnvironmentAdapter {
  getFreeStorageBytes(): Promise<number>;
  isMeteredOrCellular(): Promise<boolean>;
  isBatterySaverOrLow(): Promise<boolean>;
  getAndroidApiLevel?: () => Promise<number | undefined>;
}

export interface DownloadTransferRequest {
  url: string;
  partPath: string;
  expectedBytes: number;
  existingBytes: number;
  signal: AbortSignal;
  onProgress: (bytesDownloaded: number, totalBytes: number, speedBytesPerSec?: number) => void;
}

export interface DownloadStorageAdapter {
  modelsDir: string;
  joinPath: (dir: string, fileName: string) => string;
  ensureDir: (dir: string) => Promise<void>;
  fileExists: (path: string) => Promise<boolean>;
  getFileSizeBytes: (path: string) => Promise<number>;
  downloadToPart: (req: DownloadTransferRequest) => Promise<void>;
  computeSha256: (path: string) => Promise<string>;
  renamePartToFinal: (partPath: string, finalPath: string) => Promise<void>;
  deleteFile: (path: string) => Promise<void>;
}

export interface RavenDownloadManagerOptions {
  storage: DownloadStorageAdapter;
  env: DownloadEnvironmentAdapter;
  resolveUrl?: (entry: CatalogEntry, fileName?: string) => string;
  onModelInstalled?: (installed: InstalledModel, entry: CatalogEntry) => Promise<void> | void;
}
