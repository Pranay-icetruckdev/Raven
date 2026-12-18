import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { CatalogEntry, DownloadProgress } from '@raven/contracts';
import { RavenDownloadManager } from '../downloadManager';
import { createNodeDownloadStorageAdapter } from '../nodeStorageAdapter';
import type { DownloadEnvironmentAdapter } from '../types';

function makeEntry(payload: Buffer, overrides: Partial<CatalogEntry> = {}): CatalogEntry {
  const sha256 = createHash('sha256').update(payload).digest('hex');
  return {
    id: 'test-model-q4km',
    displayName: 'Test Model',
    family: 'qwen',
    paramsB: 0.5,
    hfRepo: 'raven/test-model',
    hfRevision: '41ba88dbac95fed2528c92514c131d73eb5a174b',
    file: 'test-model.gguf',
    sha256,
    sizeBytes: payload.length,
    quant: 'Q4_K_M',
    trainedCtx: 2048,
    kvBytesPerToken: 12288,
    tags: ['chat'],
    qualityTier: 2,
    license: {
      name: 'Apache-2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      requiresAcceptance: false
    },
    ...overrides
  };
}

function makeEnv(overrides: Partial<DownloadEnvironmentAdapter> = {}): DownloadEnvironmentAdapter {
  return {
    getFreeStorageBytes: async () => 10 * 1024 * 1024 * 1024,
    isMeteredOrCellular: async () => false,
    isBatterySaverOrLow: async () => false,
    getAndroidApiLevel: async () => 34,
    ...overrides
  };
}

async function startRangeServer(handler: {
  getPayload: () => Buffer;
  onRequest?: (rangeHeader: string | undefined, attempt: number) => void;
}) {
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests += 1;
    const range = req.headers.range;
    handler.onRequest?.(typeof range === 'string' ? range : undefined, requests);
    const payload = handler.getPayload();

    if (typeof range === 'string' && range.startsWith('bytes=')) {
      const start = Number(range.replace('bytes=', '').split('-')[0] || '0');
      const slice = payload.subarray(start);
      res.writeHead(206, {
        'Content-Type': 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
        'Content-Length': String(slice.length)
      });
      res.end(slice);
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(payload.length)
    });
    res.end(payload);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/test-model.gguf`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  };
}

describe('@raven/downloads RavenDownloadManager', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'raven-downloads-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('blocks insufficient storage and enforces >200 MB mobile-data & license preflight checks', async () => {
    const payload = Buffer.from('GGUF-TEST-DATA');
    const bigEntry = makeEntry(payload, {
      sizeBytes: 250 * 1024 * 1024,
      license: {
        name: 'Llama 3.2 Community License',
        url: 'https://www.llama.com/llama3_2/license/',
        requiresAcceptance: true
      }
    });

    const lowStorageMgr = new RavenDownloadManager({
      storage: createNodeDownloadStorageAdapter(tmpDir),
      env: makeEnv({
        getFreeStorageBytes: async () => 200 * 1024 * 1024, // < 1.2x of 250 MB
        isMeteredOrCellular: async () => true,
        isBatterySaverOrLow: async () => true
      })
    });

    const lowStorageRes = await lowStorageMgr.preflight(bigEntry);
    expect(lowStorageRes.ok).toBe(false);
    expect(lowStorageRes.blockingReason).toBe('insufficient_storage');
    expect(lowStorageRes.warnings).toEqual(
      expect.arrayContaining([
        'mobile_data_over_200mb',
        'battery_saver_or_low_battery',
        'license_acceptance_required'
      ])
    );

    const okStorageMgr = new RavenDownloadManager({
      storage: createNodeDownloadStorageAdapter(tmpDir),
      env: makeEnv({ isMeteredOrCellular: async () => true })
    });
    const licenseBlocked = await okStorageMgr.preflight(bigEntry);
    expect(licenseBlocked.ok).toBe(false);
    expect(licenseBlocked.blockingReason).toBe('missing_license_acceptance');

    const passed = await okStorageMgr.preflight(bigEntry, {
      acceptedLicense: true,
      allowMobileData: true
    });
    expect(passed.ok).toBe(true);
    expect(passed.warnings).toEqual([]);
  });

  it('resumes from an existing .part byte offset using Range requests and renames atomically', async () => {
    const payload = Buffer.alloc(64 * 1024, 0x47);
    const entry = makeEntry(payload);
    const seenRanges: Array<string | undefined> = [];

    const server = await startRangeServer({
      getPayload: () => payload,
      onRequest: (range) => seenRanges.push(range)
    });

    try {
      // Simulate partial download interrupted mid-stream
      const partPath = path.join(tmpDir, `${entry.file}.part`);
      await fs.writeFile(partPath, payload.subarray(0, 16 * 1024));

      const installedCalls: string[] = [];
      const mgr = new RavenDownloadManager({
        storage: createNodeDownloadStorageAdapter(tmpDir),
        env: makeEnv(),
        resolveUrl: () => server.url,
        onModelInstalled: (installed) => {
          installedCalls.push(installed.filePath);
        }
      });

      const statuses: DownloadProgress['status'][] = [];
      mgr.onProgress(entry.id, (p) => statuses.push(p.status));

      await mgr.start(entry);

      expect(seenRanges).toEqual([`bytes=${16 * 1024}-`]);
      expect(statuses).toContain('verifying');
      expect(statuses).toContain('installing');
      expect(statuses[statuses.length - 1]).toBe('completed');

      const finalPath = path.join(tmpDir, entry.file);
      expect(installedCalls).toEqual([finalPath]);
      expect(await fs.readFile(finalPath)).toEqual(payload);
      await expect(fs.access(partPath)).rejects.toThrow();
    } finally {
      await server.close();
    }
  });

  it('deletes tampered .part file and retries once on SHA-256 mismatch', async () => {
    const validPayload = Buffer.from('GGUF_VALID_WEIGHTS_CONTENT_1234567890');
    const tamperedPayload = Buffer.from('GGUF_BAD_XXWEIGHTS_CONTENT_1234567890');
    const entry = makeEntry(validPayload);

    let attempt = 0;
    const server = await startRangeServer({
      getPayload: () => (attempt === 1 ? tamperedPayload : validPayload),
      onRequest: () => {
        attempt += 1;
      }
    });

    try {
      const mgr = new RavenDownloadManager({
        storage: createNodeDownloadStorageAdapter(tmpDir),
        env: makeEnv(),
        resolveUrl: () => server.url
      });

      await mgr.start(entry);

      expect(attempt).toBe(2);
      const progress = await mgr.getProgress(entry.id);
      expect(progress?.status).toBe('completed');
      expect(await fs.readFile(path.join(tmpDir, entry.file))).toEqual(validPayload);
    } finally {
      await server.close();
    }
  });

  it('supports pause/resume and cancel while cleaning up .part on cancel', async () => {
    const payload = Buffer.alloc(256 * 1024, 0x41);
    const entry = makeEntry(payload);

    let holdSecondChunk = true;

    const server = http.createServer((req, res) => {
      const range = req.headers.range;
      if (typeof range === 'string' && range.startsWith('bytes=')) {
        const start = Number(range.replace('bytes=', '').split('-')[0] || '0');
        const slice = payload.subarray(start);
        res.writeHead(206, {
          'Content-Type': 'application/octet-stream',
          'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
          'Content-Length': String(slice.length)
        });
        res.end(slice);
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(payload.length)
      });
      res.write(payload.subarray(0, 32 * 1024));
      if (!holdSecondChunk) {
        res.end(payload.subarray(32 * 1024));
      }
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const mgr = new RavenDownloadManager({
        storage: createNodeDownloadStorageAdapter(tmpDir),
        env: makeEnv(),
        resolveUrl: () => `http://127.0.0.1:${port}/model.gguf`
      });

      const firstChunkSeen = new Promise<void>((resolve) => {
        mgr.onProgress(entry.id, (p) => {
          if (p.status === 'downloading' && p.bytesDownloaded >= 32 * 1024) {
            resolve();
          }
        });
      });

      const startPromise = mgr.start(entry);
      await firstChunkSeen;
      await mgr.pause(entry.id);
      await startPromise;

      const paused = await mgr.getProgress(entry.id);
      expect(paused?.status).toBe('paused');
      expect(paused?.bytesDownloaded).toBeGreaterThanOrEqual(32 * 1024);

      // Resume from .part and finish
      holdSecondChunk = false;
      await mgr.resume(entry.id);
      expect((await mgr.getProgress(entry.id))?.status).toBe('completed');

      // Test cancel deletes .part
      const entry2 = makeEntry(payload, { id: 'cancel-test', file: 'cancel-test.gguf' });
      const part2 = path.join(tmpDir, 'cancel-test.gguf.part');
      await fs.writeFile(part2, payload.subarray(0, 1024));
      await mgr.start({ ...entry2, sha256: 'f'.repeat(64) }).catch(() => undefined);
      await fs.writeFile(part2, payload.subarray(0, 1024));
      await mgr.cancel(entry2.id);
      await expect(fs.access(part2)).rejects.toThrow();
    } finally {
      await server.close();
    }
  });

  it('supports optional companion mmproj download (GGUF only vs GGUF + mmproj vision)', async () => {
    const modelPayload = Buffer.alloc(24 * 1024, 0x41);
    const mmprojPayload = Buffer.alloc(12 * 1024, 0x4d);
    const mmSha = createHash('sha256').update(mmprojPayload).digest('hex');

    const entry = makeEntry(modelPayload, {
      id: 'vlm-test',
      file: 'vlm-test-q4km.gguf',
      tags: ['vision', 'chat'],
      mmproj: {
        file: 'mmproj-F16.gguf',
        sha256: mmSha,
        sizeBytes: mmprojPayload.length,
      },
    });

    const server = http.createServer((req, res) => {
      const target = (req.url ?? '').includes('mmproj-F16.gguf') ? mmprojPayload : modelPayload;
      res.writeHead(200, { 'Content-Length': String(target.length) });
      res.end(target);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const installedHistory: Array<{ filePath: string; mmprojPath?: string }> = [];
      const mgr = new RavenDownloadManager({
        storage: createNodeDownloadStorageAdapter(tmpDir),
        env: makeEnv(),
        resolveUrl: (_e, fileName) => `http://127.0.0.1:${port}/${fileName}`,
        onModelInstalled: (installed) => {
          installedHistory.push({ filePath: installed.filePath, mmprojPath: installed.mmprojPath });
        },
      });

      // 1. User selects GGUF only (includeMmproj: false)
      await mgr.start(entry, { includeMmproj: false });
      expect(installedHistory[0]?.mmprojPath).toBeUndefined();
      await expect(fs.access(path.join(tmpDir, 'vlm-test-q4km.mmproj.gguf'))).rejects.toThrow();

      // 2. User later upgrades to GGUF + mmproj (includeMmproj: true) — reuses existing GGUF & installs mmproj
      await mgr.start(entry, { includeMmproj: true });
      const expectedMmPath = path.join(tmpDir, 'vlm-test-q4km.mmproj.gguf');
      expect(installedHistory[1]?.mmprojPath).toBe(expectedMmPath);
      await expect(fs.access(expectedMmPath)).resolves.toBeUndefined();
    } finally {
      server.close();
    }
  });
});
