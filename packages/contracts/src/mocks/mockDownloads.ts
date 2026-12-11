import type {
  CatalogEntry,
  DownloadManager,
  DownloadPreflightResult,
  DownloadProgress,
  DownloadProgressListener,
  DownloadStartOptions
} from '../index';

export class MockDownloadManager implements DownloadManager {
  private readonly progressById = new Map<string, DownloadProgress>();
  private readonly listeners = new Map<string, Set<DownloadProgressListener>>();

  constructor(private readonly freeStorageBytes: number = 10 * 1024 * 1024 * 1024) {}

  async preflight(
    entry: CatalogEntry,
    options: DownloadStartOptions = {}
  ): Promise<DownloadPreflightResult> {
    const totalNeeded = entry.sizeBytes + (entry.mmproj?.sizeBytes ?? 0);
    const requiredBytes = Math.ceil(totalNeeded * 1.2);
    const warnings: DownloadPreflightResult['warnings'] = [];

    if (totalNeeded > 200 * 1024 * 1024 && !options.allowMobileData) {
      warnings.push('mobile_data_over_200mb');
    }
    if (entry.license.requiresAcceptance && !options.acceptedLicense) {
      warnings.push('license_acceptance_required');
    }

    if (this.freeStorageBytes < requiredBytes) {
      return {
        ok: false,
        requiredBytes,
        freeBytes: this.freeStorageBytes,
        warnings,
        blockingReason: 'insufficient_storage'
      };
    }

    if (entry.license.requiresAcceptance && !options.acceptedLicense) {
      return {
        ok: false,
        requiredBytes,
        freeBytes: this.freeStorageBytes,
        warnings,
        blockingReason: 'missing_license_acceptance'
      };
    }

    return {
      ok: true,
      requiredBytes,
      freeBytes: this.freeStorageBytes,
      warnings
    };
  }

  async start(entry: CatalogEntry, options?: DownloadStartOptions): Promise<void> {
    const check = await this.preflight(entry, options);
    if (!check.ok) {
      const failed: DownloadProgress = {
        modelId: entry.id,
        status: 'failed',
        bytesDownloaded: 0,
        totalBytes: entry.sizeBytes,
        progress: 0,
        errorMessage: `Preflight failed: ${check.blockingReason ?? 'unknown'}`
      };
      this.emit(failed);
      return;
    }

    this.emit({
      modelId: entry.id,
      status: 'downloading',
      bytesDownloaded: Math.floor(entry.sizeBytes * 0.5),
      totalBytes: entry.sizeBytes,
      progress: 0.5,
      speedBytesPerSec: 12 * 1024 * 1024
    });

    this.emit({
      modelId: entry.id,
      status: 'completed',
      bytesDownloaded: entry.sizeBytes,
      totalBytes: entry.sizeBytes,
      progress: 1
    });
  }

  async pause(modelId: string): Promise<void> {
    const current = this.progressById.get(modelId);
    if (!current) return;
    this.emit({ ...current, status: 'paused' });
  }

  async resume(modelId: string): Promise<void> {
    const current = this.progressById.get(modelId);
    if (!current) return;
    this.emit({
      ...current,
      status: 'completed',
      bytesDownloaded: current.totalBytes,
      progress: 1
    });
  }

  async cancel(modelId: string): Promise<void> {
    const current = this.progressById.get(modelId);
    this.emit({
      modelId,
      status: 'cancelled',
      bytesDownloaded: 0,
      totalBytes: current?.totalBytes ?? 0,
      progress: 0
    });
  }

  async getProgress(modelId: string): Promise<DownloadProgress | null> {
    return this.progressById.get(modelId) ?? null;
  }

  onProgress(modelId: string, listener: DownloadProgressListener): () => void {
    const set = this.listeners.get(modelId) ?? new Set<DownloadProgressListener>();
    set.add(listener);
    this.listeners.set(modelId, set);
    return () => {
      set.delete(listener);
    };
  }

  private emit(progress: DownloadProgress): void {
    this.progressById.set(progress.modelId, progress);
    const set = this.listeners.get(progress.modelId);
    if (!set) return;
    for (const listener of set) {
      listener(progress);
    }
  }
}
