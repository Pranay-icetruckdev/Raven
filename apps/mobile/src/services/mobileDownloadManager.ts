import * as Battery from 'expo-battery';
import * as Device from 'expo-device';
import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFS from 'expo-file-system/legacy';
import * as Network from 'expo-network';
import type { CatalogEntry, DownloadProgress, InstalledModel } from '@raven/contracts';
import {
  RavenDownloadManager,
  type DownloadEnvironmentAdapter,
  type DownloadStorageAdapter,
  type DownloadTransferRequest
} from '@raven/downloads';

const MODELS_DIR_NAME = 'models';

function ensureModelsDirectory(): Directory {
  const dir = new Directory(Paths.document, MODELS_DIR_NAME);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

async function resolveRedirectUrl(url: string): Promise<string> {
  try {
    const resp = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      headers: { 'User-Agent': 'Raven/0.1.0 (Android)' }
    });
    if (resp.url && resp.url.startsWith('http')) {
      return resp.url;
    }
  } catch {
    // Fall back to direct URL if HEAD fails; DownloadResumable also follows redirects.
  }
  return url;
}

export function createMobileDownloadManager(options?: {
  onModelInstalled?: (installed: InstalledModel, entry: CatalogEntry) => Promise<void> | void;
}): RavenDownloadManager {
  const modelsDir = ensureModelsDirectory().uri;
  const activeResumables = new Map<string, LegacyFS.DownloadResumable>();

  const env: DownloadEnvironmentAdapter = {
    getFreeStorageBytes: async () => {
      try {
        if (typeof Paths.availableDiskSpace === 'number' && Paths.availableDiskSpace > 0) {
          return Paths.availableDiskSpace;
        }
      } catch {
        // Fallback when running in web/test environments without native disk API.
      }
      return 8 * 1024 * 1024 * 1024;
    },
    isMeteredOrCellular: async () => {
      try {
        const net = await Network.getNetworkStateAsync();
        return net.type === Network.NetworkStateType.CELLULAR;
      } catch {
        return false;
      }
    },
    isBatterySaverOrLow: async () => {
      try {
        const [lowPower, level] = await Promise.all([
          Battery.isLowPowerModeEnabledAsync(),
          Battery.getBatteryLevelAsync()
        ]);
        return Boolean(lowPower) || (level > 0 && level <= 0.15);
      } catch {
        return false;
      }
    },
    getAndroidApiLevel: async () => Device.platformApiLevel ?? undefined
  };

  const storage: DownloadStorageAdapter = {
    modelsDir,
    joinPath: (dir, fileName) => `${dir.replace(/\/+$/, '')}/${fileName}`,
    ensureDir: async () => {
      ensureModelsDirectory();
    },
    fileExists: async (filePath) => {
      try {
        return new File(filePath).exists;
      } catch {
        return false;
      }
    },
    getFileSizeBytes: async (filePath) => {
      try {
        const f = new File(filePath);
        return f.exists ? f.size : 0;
      } catch {
        return 0;
      }
    },
    downloadToPart: async (req: DownloadTransferRequest) => {
      const targetUrl = await resolveRedirectUrl(req.url);
      let lastTickAt = Date.now();
      let lastBytes = req.existingBytes;
      let speedBytesPerSec: number | undefined;
      let abortedBySignal = false;

      const resumable = LegacyFS.createDownloadResumable(
        targetUrl,
        req.partPath,
        {
          headers: {
            'User-Agent': 'Raven/0.1.0 (Android)'
          }
        },
        (progressData) => {
          if (req.signal.aborted) return;
          const now = Date.now();
          const dtSec = (now - lastTickAt) / 1000;
          if (dtSec >= 0.4) {
            const deltaBytes = Math.max(0, progressData.totalBytesWritten - lastBytes);
            speedBytesPerSec = Math.round(deltaBytes / dtSec);
            lastTickAt = now;
            lastBytes = progressData.totalBytesWritten;
          }
          const total =
            progressData.totalBytesExpectedToWrite > 0
              ? progressData.totalBytesExpectedToWrite
              : req.expectedBytes;
          req.onProgress(progressData.totalBytesWritten, total, speedBytesPerSec);
        },
        req.existingBytes > 0 ? String(req.existingBytes) : undefined
      );

      activeResumables.set(req.partPath, resumable);

      const onAbort = () => {
        abortedBySignal = true;
        void resumable.pauseAsync().catch(() => undefined);
      };
      req.signal.addEventListener('abort', onAbort, { once: true });

      try {
        const result = await resumable.downloadAsync();
        if (abortedBySignal || req.signal.aborted) {
          throw new Error('Download aborted');
        }
        if (!result || result.status < 200 || result.status >= 300) {
          throw new Error(`HTTP ${result?.status ?? 'error'} while downloading model`);
        }
      } finally {
        req.signal.removeEventListener('abort', onAbort);
        activeResumables.delete(req.partPath);
      }
    },
    computeSha256: async (filePath) => {
      const nativeFile = new File(filePath) as File & {
        digest?: (algorithm: string) => Promise<string>;
      };
      if (typeof nativeFile.digest !== 'function') {
        throw new Error('Native streamed SHA-256 digest API is unavailable on this platform');
      }
      return nativeFile.digest('SHA-256');
    },
    renamePartToFinal: async (partPath, finalPath) => {
      const existing = new File(finalPath);
      if (existing.exists) {
        existing.delete();
      }
      await LegacyFS.moveAsync({ from: partPath, to: finalPath });
    },
    deleteFile: async (filePath) => {
      await LegacyFS.deleteAsync(filePath, { idempotent: true });
    }
  };

  return new RavenDownloadManager({
    storage,
    env,
    onModelInstalled: options?.onModelInstalled
  });
}

export function detectPausedCatalogDownloads(
  catalog: readonly CatalogEntry[]
): Record<string, DownloadProgress> {
  const paused: Record<string, DownloadProgress> = {};
  try {
    const dir = ensureModelsDirectory();
    for (const entry of catalog) {
      const partFile = new File(dir, `${entry.file}.part`);
      if (partFile.exists && partFile.size > 0) {
        paused[entry.id] = {
          modelId: entry.id,
          status: 'paused',
          bytesDownloaded: partFile.size,
          totalBytes: entry.sizeBytes,
          progress: entry.sizeBytes > 0 ? Math.min(1, partFile.size / entry.sizeBytes) : 0
        };
      }
    }
  } catch {
    // Ignore scan failure on non-native environments.
  }
  return paused;
}
