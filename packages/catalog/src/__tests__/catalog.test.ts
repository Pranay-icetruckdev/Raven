import {
  CURATED_CATALOG,
  buildHfResolveUrl,
  getCatalogEntryById,
  getCuratedCatalog,
  validateCatalogManifest
} from '../index';

describe('@raven/catalog', () => {
  it('loads 6–10 validated curated Q4_K_M entries spanning 4 GB to 8+ GB tiers', () => {
    const entries = getCuratedCatalog();
    expect(entries.length).toBeGreaterThanOrEqual(6);
    expect(entries.length).toBeLessThanOrEqual(10);

    const validation = validateCatalogManifest(entries);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    const minSizeMb = Math.min(...entries.map((e) => e.sizeBytes)) / (1024 * 1024);
    const maxSizeMb = Math.max(...entries.map((e) => e.sizeBytes)) / (1024 * 1024);
    expect(minSizeMb).toBeLessThan(500); // fits comfortably in 4 GB baseline
    expect(maxSizeMb).toBeGreaterThan(2000); // flagship 8+ GB tier present
  });

  it('pins commit hashes instead of mutable branches and builds resolve URLs', () => {
    for (const entry of CURATED_CATALOG) {
      expect(entry.hfRevision).toMatch(/^[a-f0-9]{40}$/);
      expect(entry.hfRevision).not.toBe('main');
      expect(entry.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(entry.quant).toBe('Q4_K_M');

      const url = buildHfResolveUrl(entry);
      expect(url).toBe(
        `https://huggingface.co/${entry.hfRepo}/resolve/${entry.hfRevision}/${encodeURIComponent(entry.file)}`
      );
    }

    expect(getCatalogEntryById('qwen2.5-0.5b-instruct-q4km')?.displayName).toBe(
      'Qwen 2.5 0.5B Instruct'
    );
  });

  it('rejects mutable branches, bad sha256 digests, and duplicate ids', () => {
    const first = { ...CURATED_CATALOG[0]!, hfRevision: 'main', sha256: 'bad' };
    const second = { ...CURATED_CATALOG[0]! };
    const res = validateCatalogManifest([first, second]);

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes('40-char'))).toBe(true);
    expect(res.errors.some((e) => e.includes('64-char'))).toBe(true);
    expect(res.errors.some((e) => e.includes('Duplicate catalog entry id'))).toBe(true);
  });
});
