import { CURATED_CATALOG } from '@raven/catalog';
import { resolveSafeContextLength } from '../contextSizing';

describe('resolveSafeContextLength (adaptive nCtx)', () => {
  it('scales context to 3072/4096 when 4 GB phone budget has ample headroom for compact GGUFs', () => {
    const budget4Gb = 1.8 * 1024 * 1024 * 1024;
    const qwen05b = CURATED_CATALOG.find((m) => m.id === 'qwen2.5-0.5b-instruct-q4km');
    expect(
      resolveSafeContextLength({
        modelSizeBytes: 397_808_192,
        safeMemoryBudgetBytes: budget4Gb,
        catalogEntry: qwen05b,
      })
    ).toBe(4096);

    // Imported ~800 MB external model (e.g. Qwen3.5-0.8B-Q6_K) on 4 GB phone scales safely above 2048
    const imported08bCtx = resolveSafeContextLength({
      modelSizeBytes: 800 * 1024 * 1024,
      safeMemoryBudgetBytes: budget4Gb,
    });
    expect(imported08bCtx).toBeGreaterThanOrEqual(3072);
  });

  it('drops safely back to 2048 when heavy weights leave tight RAM headroom', () => {
    const tightBudget = 1.8 * 1024 * 1024 * 1024;
    expect(
      resolveSafeContextLength({
        modelSizeBytes: 1_550 * 1024 * 1024,
        safeMemoryBudgetBytes: tightBudget,
      })
    ).toBe(2048);
  });
});
