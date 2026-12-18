import type { RetrieverDocument } from '@raven/contracts';
import type { ChunkOptions, ChunkResult, ParsedSection } from './types';

const DEFAULT_MAX_TOKENS = 256;
const DEFAULT_OVERLAP_TOKENS = 32;

// Common abbreviations that must NOT trigger sentence breaks
const PROTECTED_ABBR_RE =
  /\b(e\.g|i\.e|Dr|Mr|Mrs|Ms|Prof|Sr|Jr|vs|etc|Fig|No|Vol|approx|Est)\.(?=\s)/gi;

// Decimal numbers like 3.14 or v1.2 must NOT trigger sentence breaks
const DECIMAL_DOT_RE = /(\d)\.(\d)/g;

const DOT_PLACEHOLDER = '\uE000';

/**
 * Token estimator aligned with `@raven/context` so ingested chunks never overflow budgets.
 */
export function estimateFileTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 3.6));
}

/**
 * Deterministic 64-bit FNV-1a hex digest safe in both Node and React Native Hermes.
 */
export function deterministicHashHex(input: string | Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  if (typeof input === 'string') {
    for (let i = 0; i < input.length; i += 1) {
      const code = input.charCodeAt(i);
      h1 ^= code;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= code + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
  } else {
    for (let i = 0; i < input.length; i += 1) {
      const byte = input[i]!;
      h1 ^= byte;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= byte + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function splitSentencesPreservingAbbreviations(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const masked = normalized
    .replace(PROTECTED_ABBR_RE, (full) => full.slice(0, -1) + DOT_PLACEHOLDER)
    .replace(DECIMAL_DOT_RE, `$1${DOT_PLACEHOLDER}$2`)
    // Also protect chained single-letter acronyms like U.S.A.
    .replace(/\b([A-Za-z])\.([A-Za-z])\./g, `$1${DOT_PLACEHOLDER}$2${DOT_PLACEHOLDER}`);

  // Split after sentence-ending punctuation (. ! ? or Devanagari danda । ॥) or blank lines
  const rawParts = masked
    .split(/(?<=[.!?।॥])\s+|\n{2,}/)
    .map((part) => part.replaceAll(DOT_PLACEHOLDER, '.').trim())
    .filter((part) => part.length > 0);

  return rawParts;
}

function splitIntoWholeWords(text: string): string[] {
  return text.trim().split(/\s+/).filter((w) => w.length > 0);
}

/**
 * Slices a single long unpunctuated block into word-safe pieces where each piece
 * stays strictly `<= maxTokens` and carries over `overlapTokens` worth of trailing words.
 */
function splitLongSegmentByWords(
  segment: string,
  maxTokens: number,
  overlapTokens: number
): string[] {
  const words = splitIntoWholeWords(segment);
  if (words.length === 0) return [];

  const out: string[] = [];
  let start = 0;

  while (start < words.length) {
    let end = start;
    let current = '';

    while (end < words.length) {
      const candidate = current ? `${current} ${words[end]!}` : words[end]!;
      if (estimateFileTokens(candidate) <= maxTokens) {
        current = candidate;
        end += 1;
      } else {
        break;
      }
    }

    // Guarantee forward progress if a single unbroken token exceeds maxTokens
    if (end === start) {
      const singleWord = words[start]!;
      const maxChars = Math.max(4, Math.floor(maxTokens * 3.5));
      const codepoints = Array.from(singleWord);
      out.push(codepoints.slice(0, maxChars).join(''));
      start += 1;
      continue;
    }

    out.push(current);
    if (end >= words.length) break;

    if (overlapTokens <= 0) {
      start = end;
      continue;
    }

    // Walk backward from `end` until overlap reaches target `overlapTokens` (stopping before `start + 1`)
    let overlapStart = end;
    let overlapBuf = '';
    for (let idx = end - 1; idx > start; idx -= 1) {
      const nextOverlap = overlapBuf ? `${words[idx]!} ${overlapBuf}` : words[idx]!;
      if (estimateFileTokens(nextOverlap) > overlapTokens) {
        break;
      }
      overlapBuf = nextOverlap;
      overlapStart = idx;
    }
    start = overlapStart < end ? overlapStart : end;
  }

  return out;
}

function buildOverlapPrefix(prevText: string, overlapTokens: number): string {
  if (overlapTokens <= 0) return '';
  const words = splitIntoWholeWords(prevText);
  if (words.length <= 1) return '';
  let buf = '';
  for (let i = words.length - 1; i >= 1; i -= 1) {
    const candidate = buf ? `${words[i]!} ${buf}` : words[i]!;
    if (estimateFileTokens(candidate) > overlapTokens) {
      break;
    }
    buf = candidate;
  }
  return buf;
}

export function chunkSections(
  sections: ParsedSection[],
  options: ChunkOptions = {}
): ChunkResult {
  const maxTokens = Math.max(16, options.maxTokens ?? DEFAULT_MAX_TOKENS);
  const overlapTokens = Math.max(
    0,
    Math.min(Math.floor(maxTokens * 0.45), options.overlapTokens ?? DEFAULT_OVERLAP_TOKENS)
  );
  const createdAt = options.createdAt ?? Date.now();

  const nonEmptySections = sections
    .map((s) => ({ ...s, text: s.text.replace(/\r\n?/g, '\n').trim() }))
    .filter((s) => s.text.length > 0);

  if (nonEmptySections.length === 0) {
    return { status: 'empty', chunks: [], totalTokens: 0 };
  }

  const normalizedCombined = nonEmptySections
    .map((s) => `${s.label ?? ''}:${s.page ?? ''}:${s.text}`)
    .join('\n');
  const stableFileId = options.fileId ?? `file_${deterministicHashHex(normalizedCombined)}`;

  const chunks: RetrieverDocument[] = [];
  let globalIndex = 0;
  let totalTokens = 0;

  for (const section of nonEmptySections) {
    const sentences = splitSentencesPreservingAbbreviations(section.text);
    const units: string[] = [];
    for (const sentence of sentences) {
      if (estimateFileTokens(sentence) <= maxTokens) {
        units.push(sentence);
      } else {
        units.push(...splitLongSegmentByWords(sentence, maxTokens, overlapTokens));
      }
    }

    const sectionChunks: string[] = [];
    let buffer = '';

    const pushBuffer = (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      sectionChunks.push(trimmed);
    };

    for (let uIdx = 0; uIdx < units.length; uIdx += 1) {
      const unit = units[uIdx]!;
      const candidate = buffer ? `${buffer} ${unit}` : unit;
      if (estimateFileTokens(candidate) <= maxTokens) {
        buffer = candidate;
      } else {
        if (buffer) {
          pushBuffer(buffer);
          const overlap = buildOverlapPrefix(buffer, overlapTokens);
          const withOverlap = overlap ? `${overlap} ${unit}` : unit;
          if (estimateFileTokens(withOverlap) <= maxTokens) {
            buffer = withOverlap;
          } else {
            buffer = unit;
          }
        } else {
          pushBuffer(unit);
          buffer = '';
        }
      }
    }
    if (buffer) {
      pushBuffer(buffer);
    }

    for (const chunkBody of sectionChunks) {
      const chunkId = `fchunk_${stableFileId}_${globalIndex}`;
      const tokens = estimateFileTokens(chunkBody);
      totalTokens += tokens;
      chunks.push({
        id: chunkId,
        sourceType: 'file_chunk',
        sourceId: stableFileId,
        fileId: stableFileId,
        ...(options.chatId ? { chatId: options.chatId } : {}),
        text: chunkBody,
        createdAt,
        metadata: {
          ...(section.label ? { label: section.label } : {}),
          ...(section.page !== undefined ? { page: section.page } : {}),
          ...(options.fileName ? { fileName: options.fileName } : {}),
          chunkIndex: globalIndex,
          tokenCount: tokens,
        },
      });
      globalIndex += 1;
    }
  }

  if (chunks.length === 0) {
    return { status: 'empty', chunks: [], totalTokens: 0 };
  }

  return { status: 'ok', chunks, totalTokens };
}

export function chunkText(text: string, options: ChunkOptions = {}): ChunkResult {
  return chunkSections([{ text }], options);
}
