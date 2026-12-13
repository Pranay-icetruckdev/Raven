import type { CatalogEntry } from '@raven/contracts';
import rawManifest from './manifest.json';
import {
  buildHfResolveUrl,
  validateCatalogEntry,
  validateCatalogManifest,
  type CatalogValidationResult
} from './validator';

const validation = validateCatalogManifest(rawManifest);
if (!validation.valid) {
  throw new Error(`Invalid @raven/catalog manifest: ${validation.errors.join('; ')}`);
}

export const CURATED_CATALOG: readonly CatalogEntry[] = validation.entries;

export function getCuratedCatalog(): readonly CatalogEntry[] {
  return CURATED_CATALOG;
}

export function getCatalogEntryById(id: string): CatalogEntry | undefined {
  return CURATED_CATALOG.find((entry) => entry.id === id);
}

export {
  buildHfResolveUrl,
  validateCatalogEntry,
  validateCatalogManifest,
  type CatalogValidationResult
};
