import { buildHfResolveUrl } from '@raven/catalog';
import type {
  CatalogEntry,
  DownloadManager,
  DownloadPreflightResult,
  DownloadProgress,
  DownloadProgressListener,
  DownloadStartOptions,
  InstalledModel
} from '@raven/contracts';
import type { RavenDownloadManagerOptions } from './types';

const MOBILE_DATA_THRESHOLD_BYTES = 200 * 1024 * 1024;
const STORAGE_HEADROOM_MULTIPLIER = 1.2;

interface ActiveTaskControl {
  abortController: AbortController;
  intent: 'run' | 'pause' | 'cancel';
  entry: CatalogEntry;
  options: DownloadStartOptions;
}

export class RavenDownloadManager implements DownloadManager {
  private readonly progressById = new Map<string, DownloadProgress>();
  private readonly listeners = new Map<string, Set<DownloadProgressListener>>();
  private readonly activeTasks = new Map<string, ActiveTaskControl>();
  private readonly rememberedEntries = new Map<
    string,
    { entry: CatalogEntry; options: DownloadStartOptions }
  >();

  constructor(private readonly deps: RavenDownloadManagerOptions) {}

  async preflight(
    entry: CatalogEntry,
    options: DownloadStartOptions = {}
  ): Promise<DownloadPreflightResult> {
    const includeMmproj = Boolean(entry.mmproj) && options.includeMmproj !== false;
    const totalNeeded = entry.sizeBytes + (includeMmproj && entry.mmproj ? entry.mmproj.sizeBytes : 0);
    const requiredBytes = Math.ceil(totalNeeded * STORAGE_HEADROOM_MULTIPLIER);
    const [freeBytes, isMetered, isBatteryLow, apiLevel] = await Promise.all([
      this.deps.env.getFreeStorageBytes(),
      this.deps.env.isMeteredOrCellular(),
      this.deps.env.isBatterySaverOrLow(),
      this.deps.env.getAndroidApiLevel ? this.deps.env.getAndroidApiLevel() : Promise.resolve(undefined)
    ]);

    const warnings: DownloadPreflightResult['warnings'] = [];
    if (isMetered && totalNeeded > MOBILE_DATA_THRESHOLD_BYTES && !options.allowMobileData) {
      warnings.push('mobile_data_over_200mb');
    }
    if (isBatteryLow) {
      warnings.push('battery_saver_or_low_battery');
    }
    if (entry.license.requiresAcceptance && !options.acceptedLicense) {
      warnings.push('license_acceptance_required');
    }

    if (
      entry.minAndroidApi !== undefined &&
      apiLevel !== undefined &&
      apiLevel < entry.minAndroidApi
    ) {
      return {
        ok: false,
        requiredBytes,
        freeBytes,
        warnings,
        blockingReason: 'unsupported_abi'
      };
    }

    if (freeBytes < requiredBytes) {
      return {
        ok: false,
        requiredBytes,
        freeBytes,
        warnings,
        blockingReason: 'insufficient_storage'
      };
    }

    if (entry.license.requiresAcceptance && !options.acceptedLicense) {
      return {
        ok: false,
        requiredBytes,
        freeBytes,
        warnings,
        blockingReason: 'missing_license_acceptance'
      };
    }

    return {
      ok: true,
      requiredBytes,
      freeBytes,
      warnings
    };
  }

  async start(entry: CatalogEntry, options: DownloadStartOptions = {}): Promise<void> {
    if (this.activeTasks.has(entry.id)) {
      return;
    }

    const includeMmproj = Boolean(entry.mmproj) && options.includeMmproj !== false;
    const totalBytesWithMmproj =
      entry.sizeBytes + (includeMmproj && entry.mmproj ? entry.mmproj.sizeBytes : 0);
    this.rememberedEntries.set(entry.id, { entry, options });
    this.emit({
      modelId: entry.id,
      status: 'preflight',
      bytesDownloaded: 0,
      totalBytes: totalBytesWithMmproj,
      progress: 0
    });

    const check = await this.preflight(entry, options);
    if (!check.ok) {
      this.emit({
        modelId: entry.id,
        status: 'failed',
        bytesDownloaded: 0,
        totalBytes: totalBytesWithMmproj,
        progress: 0,
        errorMessage: this.formatBlockingReason(check)
      });
      return;
    }

    await this.deps.storage.ensureDir(this.deps.storage.modelsDir);

    const finalPath = this.deps.storage.joinPath(this.deps.storage.modelsDir, entry.file);
    const partPath = `${finalPath}.part`;
    const mmprojTargetName = `${entry.file.replace(/\.gguf$/i, '')}.mmproj.gguf`;
    const mmprojFinalPath =
      includeMmproj && entry.mmproj
        ? this.deps.storage.joinPath(this.deps.storage.modelsDir, mmprojTargetName)
        : undefined;
    const mmprojPartPath = mmprojFinalPath ? `${mmprojFinalPath}.part` : undefined;

    const abortController = new AbortController();
    const control: ActiveTaskControl = {
      abortController,
      intent: 'run',
      entry,
      options
    };
    this.activeTasks.set(entry.id, control);

    try {
      let baseReady = false;
      if (await this.deps.storage.fileExists(finalPath)) {
        const existingSha = (await this.deps.storage.computeSha256(finalPath)).toLowerCase();
        if (existingSha === entry.sha256.toLowerCase()) {
          baseReady = true;
        } else {
          await this.deps.storage.deleteFile(finalPath);
        }
      }

      if (!baseReady) {
        await this.downloadFileWithVerificationRetry(
          entry,
          entry.file,
          entry.sha256,
          entry.sizeBytes,
          partPath,
          finalPath,
          control,
          0,
          totalBytesWithMmproj
        );
      }

      let installedMmprojPath: string | undefined;
      if (includeMmproj && entry.mmproj && mmprojFinalPath && mmprojPartPath) {
        let mmprojReady = false;
        if (await this.deps.storage.fileExists(mmprojFinalPath)) {
          const existingMmSha = (await this.deps.storage.computeSha256(mmprojFinalPath)).toLowerCase();
          if (existingMmSha === entry.mmproj.sha256.toLowerCase()) {
            mmprojReady = true;
          } else {
            await this.deps.storage.deleteFile(mmprojFinalPath);
          }
        }
        if (!mmprojReady) {
          await this.downloadFileWithVerificationRetry(
            entry,
            entry.mmproj.file,
            entry.mmproj.sha256,
            entry.mmproj.sizeBytes,
            mmprojPartPath,
            mmprojFinalPath,
            control,
            entry.sizeBytes,
            totalBytesWithMmproj
          );
        }
        installedMmprojPath = mmprojFinalPath;
      }

      await this.finishInstall(entry, finalPath, installedMmprojPath, totalBytesWithMmproj);
    } catch (err) {
      if (control.intent === 'pause') {
        const basePartBytes = await this.deps.storage.getFileSizeBytes(partPath).catch(() => 0);
        const mmPartBytes = mmprojPartPath
          ? await this.deps.storage.getFileSizeBytes(mmprojPartPath).catch(() => 0)
          : 0;
        const downloadedTotal =
          (await this.deps.storage.fileExists(finalPath).catch(() => false))
            ? entry.sizeBytes + mmPartBytes
            : basePartBytes;
        this.emit({
          modelId: entry.id,
          status: 'paused',
          bytesDownloaded: downloadedTotal,
          totalBytes: totalBytesWithMmproj,
          progress: totalBytesWithMmproj > 0 ? Math.min(1, downloadedTotal / totalBytesWithMmproj) : 0
        });
        return;
      }
      if (control.intent === 'cancel') {
        await this.deps.storage.deleteFile(partPath).catch(() => undefined);
        if (mmprojPartPath) {
          await this.deps.storage.deleteFile(mmprojPartPath).catch(() => undefined);
        }
        this.emit({
          modelId: entry.id,
          status: 'cancelled',
          bytesDownloaded: 0,
          totalBytes: totalBytesWithMmproj,
          progress: 0
        });
        return;
      }

      const message = err instanceof Error ? err.message : String(err);
      const current = this.progressById.get(entry.id);
      this.emit({
        modelId: entry.id,
        status: 'failed',
        bytesDownloaded: current?.bytesDownloaded ?? 0,
        totalBytes: totalBytesWithMmproj,
        progress: current?.progress ?? 0,
        errorMessage: message
      });
    } finally {
      this.activeTasks.delete(entry.id);
    }
  }

  async pause(modelId: string): Promise<void> {
    const task = this.activeTasks.get(modelId);
    if (task) {
      task.intent = 'pause';
      task.abortController.abort();
      return;
    }
    const current = this.progressById.get(modelId);
    if (current && current.status === 'downloading') {
      this.emit({ ...current, status: 'paused' });
    }
  }

  async resume(modelId: string): Promise<void> {
    const saved = this.rememberedEntries.get(modelId);
    if (!saved) {
      throw new Error(`No paused download record found for "${modelId}".`);
    }
    await this.start(saved.entry, saved.options);
  }

  async cancel(modelId: string): Promise<void> {
    const task = this.activeTasks.get(modelId);
    if (task) {
      task.intent = 'cancel';
      task.abortController.abort();
      return;
    }

    const saved = this.rememberedEntries.get(modelId);
    if (saved) {
      const partPath = `${this.deps.storage.joinPath(
        this.deps.storage.modelsDir,
        saved.entry.file
      )}.part`;
      await this.deps.storage.deleteFile(partPath).catch(() => undefined);
    }

    const current = this.progressById.get(modelId);
    if (current) {
      this.emit({
        ...current,
        status: 'cancelled',
        bytesDownloaded: 0,
        progress: 0
      });
    }
  }

  async getProgress(modelId: string): Promise<DownloadProgress | null> {
    return this.progressById.get(modelId) ?? null;
  }

  onProgress(modelId: string, listener: DownloadProgressListener): () => void {
    const set = this.listeners.get(modelId) ?? new Set<DownloadProgressListener>();
    set.add(listener);
    this.listeners.set(modelId, set);
    const current = this.progressById.get(modelId);
    if (current) {
      listener(current);
    }
    return () => {
      set.delete(listener);
    };
  }

  private async downloadFileWithVerificationRetry(
    entry: CatalogEntry,
    remoteFileName: string,
    expectedSha256: string,
    fileBytes: number,
    partPath: string,
    finalPath: string,
    control: ActiveTaskControl,
    byteOffsetBase: number,
    totalBundleBytes: number
  ): Promise<void> {
    const url = (this.deps.resolveUrl ?? buildHfResolveUrl)(entry, remoteFileName);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      let existingBytes = await this.deps.storage.getFileSizeBytes(partPath);
      if (existingBytes > fileBytes) {
        await this.deps.storage.deleteFile(partPath);
        existingBytes = 0;
      }

      this.emit({
        modelId: entry.id,
        status: 'downloading',
        bytesDownloaded: byteOffsetBase + existingBytes,
        totalBytes: totalBundleBytes,
        progress: totalBundleBytes > 0 ? Math.min(1, (byteOffsetBase + existingBytes) / totalBundleBytes) : 0
      });

      if (existingBytes < fileBytes) {
        await this.deps.storage.downloadToPart({
          url,
          partPath,
          expectedBytes: fileBytes,
          existingBytes,
          signal: control.abortController.signal,
          onProgress: (bytesDownloaded, totalBytes, speedBytesPerSec) => {
            const currentFileTotal = totalBytes > 0 ? totalBytes : fileBytes;
            const aggregateDownloaded = byteOffsetBase + Math.min(bytesDownloaded, currentFileTotal);
            this.emit({
              modelId: entry.id,
              status: 'downloading',
              bytesDownloaded: aggregateDownloaded,
              totalBytes: totalBundleBytes,
              progress:
                totalBundleBytes > 0 ? Math.min(1, aggregateDownloaded / totalBundleBytes) : 0,
              speedBytesPerSec
            });
          }
        });
      }

      if (control.abortController.signal.aborted) {
        throw new Error('Download aborted');
      }

      this.emit({
        modelId: entry.id,
        status: 'verifying',
        bytesDownloaded: byteOffsetBase + fileBytes,
        totalBytes: totalBundleBytes,
        progress: totalBundleBytes > 0 ? Math.min(1, (byteOffsetBase + fileBytes) / totalBundleBytes) : 1
      });

      const actualSha = (await this.deps.storage.computeSha256(partPath)).toLowerCase();
      if (actualSha === expectedSha256.toLowerCase()) {
        this.emit({
          modelId: entry.id,
          status: 'installing',
          bytesDownloaded: byteOffsetBase + fileBytes,
          totalBytes: totalBundleBytes,
          progress: totalBundleBytes > 0 ? Math.min(1, (byteOffsetBase + fileBytes) / totalBundleBytes) : 1
        });
        await this.deps.storage.renamePartToFinal(partPath, finalPath);
        return;
      }

      // Checksum mismatch: wipe corrupted .part and retry once from byte 0.
      await this.deps.storage.deleteFile(partPath).catch(() => undefined);
      if (attempt === 1) {
        throw new Error(
          `SHA-256 verification failed after retry for ${remoteFileName} (expected ${expectedSha256.slice(0, 12)}..., got ${actualSha.slice(0, 12)}...).`
        );
      }
    }
  }

  private async finishInstall(
    entry: CatalogEntry,
    finalPath: string,
    mmprojPath?: string,
    totalBytesOverride?: number
  ): Promise<void> {
    const installed: InstalledModel = {
      id: entry.id,
      catalogId: entry.id,
      displayName: entry.displayName,
      filePath: finalPath,
      ...(mmprojPath ? { mmprojPath } : {}),
      sha256: entry.sha256,
      sizeBytes: entry.sizeBytes,
      installedAt: Date.now()
    };
    if (this.deps.onModelInstalled) {
      await this.deps.onModelInstalled(installed, entry);
    }
    const finalTotal = totalBytesOverride ?? entry.sizeBytes;
    this.emit({
      modelId: entry.id,
      status: 'completed',
      bytesDownloaded: finalTotal,
      totalBytes: finalTotal,
      progress: 1
    });
  }

  private formatBlockingReason(check: DownloadPreflightResult): string {
    switch (check.blockingReason) {
      case 'insufficient_storage': {
        const reqMb = Math.ceil(check.requiredBytes / (1024 * 1024));
        const freeMb = Math.floor(check.freeBytes / (1024 * 1024));
        return `Insufficient internal storage: needs ${reqMb} MB (1.2x headroom), only ${freeMb} MB free.`;
      }
      case 'missing_license_acceptance':
        return 'Model license acceptance is required before downloading.';
      case 'unsupported_abi':
        return 'This model requires a newer Android API level than this device supports.';
      default:
        return 'Download preflight check failed.';
    }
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
