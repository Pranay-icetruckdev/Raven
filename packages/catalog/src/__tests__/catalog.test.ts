import {
  CURATED_CATALOG,
  buildHfResolveUrl,
  getCatalogEntryById,
  getCuratedCatalog,
  validateCatalogManifest
} from '../index';

describe('@raven/catalog', () => {
  it('loads 14 validated curated entries spanning 4 GB to 8+ GB tiers including 6 vision VLMs', () => {
    const entries = getCuratedCatalog();
    expect(entries.length).toBe(14);

    const validation = validateCatalogManifest(entries);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    const visionEntries = entries.filter((e) => e.tags.includes('vision'));
    expect(visionEntries.length).toBe(6);
    for (const v of visionEntries) {
      expect(v.mmproj).toBeDefined();
      expect(v.mmproj?.sha256).toMatch(/^[a-f0-9]{64}$/);
    }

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
      expect(['Q4_K_M', 'Q8_0']).toContain(entry.quant);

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
