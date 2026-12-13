import type { CatalogEntry, CatalogTag } from '@raven/contracts';

const VALID_TAGS: ReadonlySet<CatalogTag> = new Set<CatalogTag>([
  'chat',
  'coding',
  'study',
  'writing',
  'summarise',
  'vision',
  'tools'
]);

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const HF_COMMIT_SHA_RE = /^[a-f0-9]{40}$/;
const HF_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export interface CatalogValidationResult {
  valid: boolean;
  errors: string[];
  entries: CatalogEntry[];
}

export function validateCatalogEntry(raw: unknown, index = 0): string[] {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return [`Entry[${index}]: must be an object`];
  }

  const e = raw as Record<string, unknown>;
  const label = typeof e.id === 'string' && e.id.trim() ? e.id : `Entry[${index}]`;

  if (typeof e.id !== 'string' || e.id.trim().length < 3) {
    errors.push(`${label}: id must be a non-empty string`);
  }
  if (typeof e.displayName !== 'string' || !e.displayName.trim()) {
    errors.push(`${label}: displayName is required`);
  }
  if (typeof e.family !== 'string' || !e.family.trim()) {
    errors.push(`${label}: family is required`);
  }
  if (typeof e.paramsB !== 'number' || !Number.isFinite(e.paramsB) || e.paramsB <= 0) {
    errors.push(`${label}: paramsB must be a positive number`);
  }
  if (typeof e.hfRepo !== 'string' || !HF_REPO_RE.test(e.hfRepo)) {
    errors.push(`${label}: hfRepo must look like "owner/repo"`);
  }
  if (typeof e.hfRevision !== 'string' || !HF_COMMIT_SHA_RE.test(e.hfRevision)) {
    errors.push(`${label}: hfRevision must be a pinned 40-char lowercase commit hash (never "main")`);
  }
  if (typeof e.file !== 'string' || !e.file.toLowerCase().endsWith('.gguf')) {
    errors.push(`${label}: file must end with .gguf`);
  }
  if (typeof e.sha256 !== 'string' || !SHA256_HEX_RE.test(e.sha256)) {
    errors.push(`${label}: sha256 must be a 64-char lowercase hex digest`);
  }
  if (typeof e.sizeBytes !== 'number' || !Number.isInteger(e.sizeBytes) || e.sizeBytes <= 1024) {
    errors.push(`${label}: sizeBytes must be a positive integer > 1024`);
  }
  if (typeof e.quant !== 'string' || !e.quant.trim()) {
    errors.push(`${label}: quant is required`);
  }
  if (typeof e.trainedCtx !== 'number' || !Number.isInteger(e.trainedCtx) || e.trainedCtx < 512) {
    errors.push(`${label}: trainedCtx must be >= 512`);
  }
  if (
    typeof e.kvBytesPerToken !== 'number' ||
    !Number.isFinite(e.kvBytesPerToken) ||
    e.kvBytesPerToken <= 0
  ) {
    errors.push(`${label}: kvBytesPerToken must be > 0`);
  }
  if (
    !Array.isArray(e.tags) ||
    e.tags.length === 0 ||
    !e.tags.every((t) => typeof t === 'string' && VALID_TAGS.has(t as CatalogTag))
  ) {
    errors.push(`${label}: tags must be a non-empty array of valid CatalogTag values`);
  }
  if (
    typeof e.qualityTier !== 'number' ||
    ![1, 2, 3, 4, 5].includes(e.qualityTier)
  ) {
    errors.push(`${label}: qualityTier must be an integer 1..5`);
  }

  if (!e.license || typeof e.license !== 'object') {
    errors.push(`${label}: license object is required`);
  } else {
    const lic = e.license as Record<string, unknown>;
    if (typeof lic.name !== 'string' || !lic.name.trim()) {
      errors.push(`${label}: license.name is required`);
    }
    if (typeof lic.url !== 'string' || !lic.url.startsWith('https://')) {
      errors.push(`${label}: license.url must be an https URL`);
    }
    if (typeof lic.requiresAcceptance !== 'boolean') {
      errors.push(`${label}: license.requiresAcceptance must be boolean`);
    }
  }

  if (e.mmproj !== undefined) {
    if (!e.mmproj || typeof e.mmproj !== 'object') {
      errors.push(`${label}: mmproj must be an object when present`);
    } else {
      const mm = e.mmproj as Record<string, unknown>;
      if (typeof mm.file !== 'string' || !mm.file.toLowerCase().endsWith('.gguf')) {
        errors.push(`${label}: mmproj.file must end with .gguf`);
      }
      if (typeof mm.sha256 !== 'string' || !SHA256_HEX_RE.test(mm.sha256)) {
        errors.push(`${label}: mmproj.sha256 must be a 64-char hex digest`);
      }
      if (typeof mm.sizeBytes !== 'number' || mm.sizeBytes <= 0) {
        errors.push(`${label}: mmproj.sizeBytes must be > 0`);
      }
    }
  }

  return errors;
}

export function validateCatalogManifest(raw: unknown): CatalogValidationResult {
  if (!Array.isArray(raw)) {
    return {
      valid: false,
      errors: ['Catalog manifest must be a JSON array'],
      entries: []
    };
  }

  const errors: string[] = [];
  if (raw.length < 6 || raw.length > 10) {
    errors.push(`Catalog must contain 6–10 curated entries (found ${raw.length})`);
  }

  const seenIds = new Set<string>();
  const entries: CatalogEntry[] = [];

  raw.forEach((item, index) => {
    const itemErrors = validateCatalogEntry(item, index);
    errors.push(...itemErrors);
    if (item && typeof item === 'object') {
      const id = (item as Record<string, unknown>).id;
      if (typeof id === 'string') {
        if (seenIds.has(id)) {
          errors.push(`Duplicate catalog entry id "${id}"`);
        }
        seenIds.add(id);
      }
      if (itemErrors.length === 0) {
        entries.push(item as CatalogEntry);
      }
    }
  });

  return {
    valid: errors.length === 0,
    errors,
    entries
  };
}

export function buildHfResolveUrl(entry: CatalogEntry, fileName: string = entry.file): string {
  return `https://huggingface.co/${entry.hfRepo}/resolve/${entry.hfRevision}/${encodeURIComponent(fileName)}`;
}
