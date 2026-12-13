import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import type { DownloadStorageAdapter, DownloadTransferRequest } from './types';

function requestStream(
  targetUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  redirectCount = 0
): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Download aborted'));
      return;
    }

    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      targetUrl,
      { headers, signal },
      (res) => {
        const status = res.statusCode ?? 0;
        if (
          [301, 302, 303, 307, 308].includes(status) &&
          res.headers.location &&
          redirectCount < 6
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          resolve(requestStream(nextUrl, headers, signal, redirectCount + 1));
          return;
        }
        resolve(res);
      }
    );

    req.on('error', reject);
  });
}

export function createNodeDownloadStorageAdapter(modelsDir: string): DownloadStorageAdapter {
  return {
    modelsDir,
    joinPath: (dir, fileName) => path.join(dir, fileName),
    ensureDir: async (dir) => {
      await fs.mkdir(dir, { recursive: true });
    },
    fileExists: async (filePath) => {
      try {
        await fs.access(filePath);
        return true;
      } catch {
        return false;
      }
    },
    getFileSizeBytes: async (filePath) => {
      try {
        const stat = await fs.stat(filePath);
        return stat.size;
      } catch {
        return 0;
      }
    },
    downloadToPart: async (req: DownloadTransferRequest) => {
      const headers: Record<string, string> = {};
      if (req.existingBytes > 0) {
        headers.Range = `bytes=${req.existingBytes}-`;
      }

      const res = await requestStream(req.url, headers, req.signal);
      const status = res.statusCode ?? 0;

      if (status === 416) {
        res.resume();
        return;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        throw new Error(`HTTP ${status} downloading ${req.url}`);
      }

      const isPartial = status === 206 && req.existingBytes > 0;
      let bytesDownloaded = isPartial ? req.existingBytes : 0;
      const contentLenHeader = Number(res.headers['content-length'] ?? 0);
      const totalBytes = isPartial
        ? bytesDownloaded + contentLenHeader
        : contentLenHeader || req.expectedBytes;

      const out = createWriteStream(req.partPath, { flags: isPartial ? 'a' : 'w' });
      const startedAt = Date.now();
      let transferredThisRun = 0;

      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          res.unpipe(out);
          res.destroy();
          out.end(() => reject(new Error('Download aborted')));
        };
        req.signal.addEventListener('abort', onAbort, { once: true });

        res.on('data', (chunk: Buffer) => {
          bytesDownloaded += chunk.length;
          transferredThisRun += chunk.length;
          const elapsedSec = Math.max(0.01, (Date.now() - startedAt) / 1000);
          req.onProgress(bytesDownloaded, totalBytes, Math.round(transferredThisRun / elapsedSec));
        });

        res.on('error', (err) => {
          req.signal.removeEventListener('abort', onAbort);
          out.close(() => reject(err));
        });

        out.on('error', (err) => {
          req.signal.removeEventListener('abort', onAbort);
          reject(err);
        });

        out.on('finish', () => {
          req.signal.removeEventListener('abort', onAbort);
          resolve();
        });

        res.pipe(out);
      });
    },
    computeSha256: async (filePath) => {
      const hash = createHash('sha256');
      await new Promise<void>((resolve, reject) => {
        const stream = createReadStream(filePath);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve());
      });
      return hash.digest('hex');
    },
    renamePartToFinal: async (partPath, finalPath) => {
      await fs.rename(partPath, finalPath);
    },
    deleteFile: async (filePath) => {
      await fs.rm(filePath, { force: true });
    }
  };
}
