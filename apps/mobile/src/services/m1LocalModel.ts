import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as LegacyFS from 'expo-file-system/legacy';
import { CURATED_CATALOG } from '@raven/catalog';

export const M1_STARTER_MODEL = {
  id: 'qwen2.5-0.5b-instruct-q4km',
  displayName: 'Qwen 2.5 0.5B Instruct (Q4_K_M)',
  fileName: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
  url: 'https://huggingface.co/bartowski/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
  approxSizeMb: 400,
  nCtx: 2048
} as const;

export interface LocalGgufRecord {
  id: string;
  displayName: string;
  fileName: string;
  uri: string;
  sizeBytes: number;
  mmprojUri?: string;
  mmprojFileName?: string;
}

export function isMmprojFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.gguf') &&
    (lower.startsWith('mmproj') ||
      lower.endsWith('.mmproj.gguf') ||
      lower.endsWith('-mmproj.gguf') ||
      lower.endsWith('_mmproj.gguf'))
  );
}

export function getPairedMmprojFileName(modelFileName: string): string {
  const base = modelFileName.replace(/\.gguf$/i, '');
  return `${base}.mmproj.gguf`;
}

export function resolveMmprojForModel(
  modelFileName: string,
  catalogMmprojFile?: string,
  persistedMmprojUri?: string
): { uri: string; fileName: string } | undefined {
  try {
    const dir = ensureModelsDir();
    const deterministicName = getPairedMmprojFileName(modelFileName);
    const deterministicFile = new File(dir, deterministicName);
    if (deterministicFile.exists && deterministicFile.size > 1024) {
      return { uri: deterministicFile.uri, fileName: deterministicFile.name };
    }
    if (catalogMmprojFile) {
      const catFile = new File(dir, catalogMmprojFile);
      if (catFile.exists && catFile.size > 1024) {
        return { uri: catFile.uri, fileName: catFile.name };
      }
    }
    if (persistedMmprojUri) {
      const persisted = new File(persistedMmprojUri);
      if (persisted.exists && persisted.size > 1024) {
        return { uri: persisted.uri, fileName: persisted.name };
      }
    }
  } catch {
    // Ignore file probing errors on non-native environments.
  }
  return undefined;
}

const GGUF_MAGIC = [0x47, 0x47, 0x55, 0x46] as const; // "GGUF"
let activeDownloadResumable: LegacyFS.DownloadResumable | null = null;
let downloadCancelled = false;

function ensureModelsDir(): Directory {
  const dir = new Directory(Paths.document, 'models');
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

export function isValidGgufFile(file: File): boolean {
  if (!file.exists || file.size < 1024) {
    return false;
  }
  const handle = file.open(FileMode.ReadOnly);
  try {
    const header = handle.readBytesSync(4);
    return (
      header.length === 4 &&
      header[0] === GGUF_MAGIC[0] &&
      header[1] === GGUF_MAGIC[1] &&
      header[2] === GGUF_MAGIC[2] &&
      header[3] === GGUF_MAGIC[3]
    );
  } finally {
    handle.close();
  }
}

export function getStarterModelFile(): File {
  const dir = ensureModelsDir();
  return new File(dir, M1_STARTER_MODEL.fileName);
}

export function isStarterModelInstalled(): boolean {
  try {
    const file = getStarterModelFile();
    return file.exists && file.size > 50 * 1024 * 1024 && isValidGgufFile(file);
  } catch {
    return false;
  }
}

export function listInstalledGgufModels(
  persistedMmprojByFileOrId?: Record<string, string | undefined>
): LocalGgufRecord[] {
  try {
    const dir = ensureModelsDir();
    const entries = dir.list();
    const models: LocalGgufRecord[] = [];
    for (const entry of entries) {
      if (
        entry instanceof File &&
        entry.name.toLowerCase().endsWith('.gguf') &&
        entry.size > 1024 &&
        !isMmprojFileName(entry.name)
      ) {
        const catalogMatch = CURATED_CATALOG.find(
          (c) => c.file.toLowerCase() === entry.name.toLowerCase()
        );
        const isStarter = entry.name === M1_STARTER_MODEL.fileName;
        const id = catalogMatch ? catalogMatch.id : isStarter ? M1_STARTER_MODEL.id : entry.name;
        const persistedMmproj =
          persistedMmprojByFileOrId?.[id] ?? persistedMmprojByFileOrId?.[entry.name];
        const mmproj = resolveMmprojForModel(
          entry.name,
          catalogMatch?.mmproj?.file,
          persistedMmproj
        );
        models.push({
          id,
          displayName: catalogMatch
            ? catalogMatch.displayName
            : isStarter
              ? M1_STARTER_MODEL.displayName
              : entry.name.replace(/\.gguf$/i, ''),
          fileName: entry.name,
          uri: entry.uri,
          sizeBytes: entry.size,
          ...(mmproj ? { mmprojUri: mmproj.uri, mmprojFileName: mmproj.fileName } : {}),
        });
      }
    }
    return models;
  } catch {
    return [];
  }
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
    // Fall back to original URL if HEAD probe is blocked or offline.
  }
  return url;
}

export async function downloadStarterModel(
  onProgress: (fraction: number, bytesWritten: number, totalBytes: number) => void
): Promise<File> {
  const target = getStarterModelFile();
  if (isStarterModelInstalled()) {
    onProgress(1, target.size, target.size);
    return target;
  }

  downloadCancelled = false;
  const dir = ensureModelsDir();
  const partFile = new File(dir, `${M1_STARTER_MODEL.fileName}.part`);
  if (partFile.exists) {
    partFile.delete();
  }

  const resolvedUrl = await resolveRedirectUrl(M1_STARTER_MODEL.url);
  let lastError: unknown = null;
  let resumeState: string | undefined;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (downloadCancelled) {
      throw new Error('Download cancelled.');
    }

    const resumable = LegacyFS.createDownloadResumable(
      resolvedUrl,
      partFile.uri,
      {
        headers: {
          'Accept-Encoding': 'identity',
          'User-Agent': 'Raven/0.1.0 (Android)'
        }
      },
      (data) => {
        const total =
          data.totalBytesExpectedToWrite > 0
            ? data.totalBytesExpectedToWrite
            : M1_STARTER_MODEL.approxSizeMb * 1024 * 1024;
        const fraction = Math.min(1, Math.max(0, data.totalBytesWritten / total));
        onProgress(fraction, data.totalBytesWritten, total);
      },
      resumeState
    );

    activeDownloadResumable = resumable;

    try {
      const result = resumeState
        ? await resumable.resumeAsync()
        : await resumable.downloadAsync();

      if (downloadCancelled || !result) {
        throw new Error('Download cancelled.');
      }

      if (result.status < 200 || result.status >= 300) {
        throw new Error(`HTTP ${result.status} downloading starter model.`);
      }

      if (!isValidGgufFile(partFile)) {
        throw new Error('Downloaded file failed GGUF header check.');
      }

      if (target.exists) {
        target.delete();
      }
      partFile.move(target);
      onProgress(1, target.size, target.size);
      activeDownloadResumable = null;
      return target;
    } catch (err) {
      lastError = err;
      if (downloadCancelled) {
        throw new Error('Download cancelled.');
      }
      try {
        const saved = resumable.savable();
        resumeState = saved.resumeData;
      } catch {
        resumeState = undefined;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    } finally {
      activeDownloadResumable = null;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError ?? 'Download failed'));
}

export function cancelStarterDownload(): void {
  downloadCancelled = true;
  if (activeDownloadResumable) {
    void activeDownloadResumable.cancelAsync().catch(() => undefined);
    activeDownloadResumable = null;
  }
}

function sanitizeImportedFilename(rawName: string): string {
  const cleaned = rawName
    .replace(/^msf:/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = cleaned || `imported_${Date.now()}`;
  return base.toLowerCase().endsWith('.gguf') ? base : `${base}.gguf`;
}

export async function pickLocalGgufFile(): Promise<LocalGgufRecord | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false
  });
  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const cachedFile = new File(asset.uri);
  const displayLabel = asset.name || cachedFile.name || 'selected file';

  try {
    if (!isValidGgufFile(cachedFile)) {
      const sizeKb = cachedFile.exists ? Math.round(cachedFile.size / 1024) : 0;
      throw new Error(
        `Selected file "${displayLabel}" (${sizeKb} KB) is not a valid GGUF model (missing GGUF header).`
      );
    }

    const dir = ensureModelsDir();
    const destName = sanitizeImportedFilename(asset.name || `model_${Date.now()}.gguf`);
    const destFile = new File(dir, destName);
    if (destFile.exists) {
      destFile.delete();
    }

    try {
      await LegacyFS.moveAsync({ from: cachedFile.uri, to: destFile.uri });
    } catch {
      await LegacyFS.copyAsync({ from: cachedFile.uri, to: destFile.uri });
    }

    const installedFile = new File(dir, destName);
    if (!isValidGgufFile(installedFile)) {
      if (installedFile.exists) {
        installedFile.delete();
      }
      throw new Error(
        `Failed to import "${displayLabel}" into app storage.`
      );
    }

    return {
      id: installedFile.name,
      displayName: installedFile.name.replace(/\.gguf$/i, ''),
      fileName: installedFile.name,
      uri: installedFile.uri,
      sizeBytes: installedFile.size
    };
  } finally {
    try {
      if (cachedFile.exists) {
        cachedFile.delete();
      }
    } catch {
      // Ignore cleanup errors on already-moved cache files.
    }
  }
}

export async function pickLocalMmprojForModel(
  modelFileName: string
): Promise<{ mmprojUri: string; mmprojFileName: string } | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false
  });
  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const cachedFile = new File(asset.uri);
  const displayLabel = asset.name || cachedFile.name || 'selected mmproj';

  try {
    if (!isValidGgufFile(cachedFile)) {
      const sizeKb = cachedFile.exists ? Math.round(cachedFile.size / 1024) : 0;
      throw new Error(
        `Selected projector "${displayLabel}" (${sizeKb} KB) is not a valid GGUF file (missing GGUF header).`
      );
    }

    const dir = ensureModelsDir();
    const destName = getPairedMmprojFileName(modelFileName);
    const destFile = new File(dir, destName);
    if (destFile.exists) {
      destFile.delete();
    }

    try {
      await LegacyFS.moveAsync({ from: cachedFile.uri, to: destFile.uri });
    } catch {
      await LegacyFS.copyAsync({ from: cachedFile.uri, to: destFile.uri });
    }

    const installedFile = new File(dir, destName);
    if (!isValidGgufFile(installedFile)) {
      if (installedFile.exists) {
        installedFile.delete();
      }
      throw new Error(`Failed to pair "${displayLabel}" as mmproj.`);
    }

    return {
      mmprojUri: installedFile.uri,
      mmprojFileName: installedFile.name
    };
  } finally {
    try {
      if (cachedFile.exists) {
        cachedFile.delete();
      }
    } catch {
      // Ignore cleanup errors on already-moved cache files.
    }
  }
}

export function removePairedMmprojFile(modelFileName: string): void {
  const dir = ensureModelsDir();
  const mmprojTarget = new File(dir, getPairedMmprojFileName(modelFileName));
  if (mmprojTarget.exists) {
    mmprojTarget.delete();
  }
}

export function deleteLocalModelFile(fileName: string): void {
  const dir = ensureModelsDir();
  const target = new File(dir, fileName);
  if (target.exists) {
    target.delete();
  }
  removePairedMmprojFile(fileName);
}

export function deleteStarterModel(): void {
  deleteLocalModelFile(M1_STARTER_MODEL.fileName);
}
