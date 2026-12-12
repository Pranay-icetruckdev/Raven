import { Directory, DownloadTask, File, Paths } from 'expo-file-system';

export const M1_STARTER_MODEL = {
  id: 'qwen2.5-0.5b-instruct-q4km',
  displayName: 'Qwen 2.5 0.5B Instruct (Q4_K_M)',
  fileName: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
  url: 'https://huggingface.co/bartowski/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
  approxSizeMb: 400,
  nCtx: 2048
} as const;

let activeDownloadTask: DownloadTask | null = null;

function ensureModelsDir(): Directory {
  const dir = new Directory(Paths.document, 'models');
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

export function getStarterModelFile(): File {
  const dir = ensureModelsDir();
  return new File(dir, M1_STARTER_MODEL.fileName);
}

export function isStarterModelInstalled(): boolean {
  try {
    const file = getStarterModelFile();
    return file.exists && file.size > 50 * 1024 * 1024;
  } catch {
    return false;
  }
}

export async function downloadStarterModel(
  onProgress: (fraction: number, bytesWritten: number, totalBytes: number) => void
): Promise<File> {
  const target = getStarterModelFile();
  if (target.exists && target.size > 50 * 1024 * 1024) {
    onProgress(1, target.size, target.size);
    return target;
  }

  const dir = ensureModelsDir();
  const partFile = new File(dir, `${M1_STARTER_MODEL.fileName}.part`);
  if (partFile.exists) {
    partFile.delete();
  }

  const task = new DownloadTask(M1_STARTER_MODEL.url, partFile);
  activeDownloadTask = task;

  const sub = task.addListener('progress', (ev) => {
    const total = ev.totalBytes > 0 ? ev.totalBytes : M1_STARTER_MODEL.approxSizeMb * 1024 * 1024;
    const fraction = Math.min(1, Math.max(0, ev.bytesWritten / total));
    onProgress(fraction, ev.bytesWritten, total);
  });

  try {
    const downloaded = await task.downloadAsync();
    if (!downloaded) {
      throw new Error('Starter model download was paused or cancelled.');
    }
    if (target.exists) {
      target.delete();
    }
    partFile.move(target);
    onProgress(1, target.size, target.size);
    return target;
  } finally {
    sub.remove();
    activeDownloadTask = null;
  }
}

export function cancelStarterDownload(): void {
  activeDownloadTask?.cancel();
  activeDownloadTask = null;
}

export async function pickLocalGgufFile(): Promise<File | null> {
  const result = await File.pickFileAsync({
    multipleFiles: false,
    mimeTypes: ['application/octet-stream', '*/*']
  });
  if (result.canceled) {
    return null;
  }
  const picked = result.result;
  if (!picked.name.toLowerCase().endsWith('.gguf')) {
    throw new Error(`Expected a .gguf file, got "${picked.name}".`);
  }
  return picked;
}

export function deleteStarterModel(): void {
  const target = getStarterModelFile();
  if (target.exists) {
    target.delete();
  }
}
