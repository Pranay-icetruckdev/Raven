import type {
  RetrievedChunk,
  Retriever,
  RetrieverDocument,
  RetrieverQueryOptions,
} from '@raven/contracts';
import { estimateTextTokens } from './tokenizer';

const DEFAULT_TOP_K = 4;
const DEFAULT_MAX_TOKENS = 384;
const DEFAULT_RECENCY_WEIGHT = 0.15;
const BM25_K1 = 1.2;
const BM25_B = 0.75;
const HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1000;

const STOPWORDS = new Set([
  'a', 'an', 'am', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'doing', 'done', 'for', 'from', 'get', 'got',
  'had', 'has', 'have', 'he', 'her', 'here', 'hers', 'him', 'his', 'how', 'i', 'if',
  'in', 'into', 'is', 'it', 'its', 'just', 'let', 'me', 'more', 'my', 'no', 'not',
  'now', 'of', 'on', 'or', 'our', 'ours', 'please', 'she', 'should', 'so', 'some',
  'tell', 'than', 'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they',
  'this', 'those', 'to', 'too', 'us', 'use', 'used', 'using', 'very', 'was', 'we',
  'were', 'what', 'when', 'where', 'which', 'who', 'why', 'will', 'with', 'would',
  'yes', 'you', 'your', 'yours',
]);

function tokenizeTerms(text: string): string[] {
  const raw = text
    .toLowerCase()
    .split(/[^a-z0-9_+.#-]+/)
    .filter((t) => t.length >= 2);
  const filtered = raw.filter((t) => !STOPWORDS.has(t));
  return filtered.length > 0 ? filtered : raw;
}

interface IndexedEntry {
  doc: RetrieverDocument;
  terms: string[];
  termFreq: Map<string, number>;
  tokensEstimated: number;
}

/**
 * Local in-memory BM25 + recency hybrid retriever implementing `@raven/contracts` `Retriever`.
 */
export class LocalRetriever implements Retriever {
  private readonly docs = new Map<string, IndexedEntry>();

  get size(): number {
    return this.docs.size;
  }

  clear(): void {
    this.docs.clear();
  }

  async index(docs: RetrieverDocument[]): Promise<void> {
    for (const doc of docs) {
      const terms = tokenizeTerms(doc.text);
      const termFreq = new Map<string, number>();
      for (const term of terms) {
        termFreq.set(term, (termFreq.get(term) ?? 0) + 1);
      }
      this.docs.set(doc.id, {
        doc: { ...doc },
        terms,
        termFreq,
        tokensEstimated: Math.max(1, estimateTextTokens(doc.text)),
      });
    }
  }

  async deleteBySource(sourceType: 'message' | 'file_chunk', sourceId: string): Promise<void> {
    for (const [id, entry] of this.docs.entries()) {
      if (entry.doc.sourceType === sourceType && entry.doc.sourceId === sourceId) {
        this.docs.delete(id);
      }
    }
  }

  async query(queryText: string, options: RetrieverQueryOptions = {}): Promise<RetrievedChunk[]> {
    const queryTerms = Array.from(new Set(tokenizeTerms(queryText)));
    if (queryTerms.length === 0 || this.docs.size === 0) {
      return [];
    }

    const candidates: IndexedEntry[] = [];
    for (const entry of this.docs.values()) {
      if (options.chatId && entry.doc.chatId !== options.chatId) {
        continue;
      }
      if (options.fileIds && options.fileIds.length > 0) {
        if (!entry.doc.fileId || !options.fileIds.includes(entry.doc.fileId)) {
          continue;
        }
      }
      candidates.push(entry);
    }

    if (candidates.length === 0) {
      return [];
    }

    const totalLen = candidates.reduce((acc, item) => acc + item.terms.length, 0);
    const avgDocLen = Math.max(1, totalLen / candidates.length);
    const totalDocs = candidates.length;

    const docFreq = new Map<string, number>();
    for (const term of queryTerms) {
      let df = 0;
      for (const entry of candidates) {
        if (entry.termFreq.has(term)) df += 1;
      }
      if (df > 0) docFreq.set(term, df);
    }

    if (docFreq.size === 0) {
      return [];
    }

    const now = Date.now();
    const recencyWeight = options.recencyWeight ?? DEFAULT_RECENCY_WEIGHT;
    const scored: Array<{ entry: IndexedEntry; score: number }> = [];

    for (const entry of candidates) {
      let bm25 = 0;
      const dl = entry.terms.length;
      for (const term of queryTerms) {
        const tf = entry.termFreq.get(term) ?? 0;
        if (tf === 0) continue;
        const df = docFreq.get(term) ?? 1;
        const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
        const denom = tf + BM25_K1 * (1 - BM25_B + BM25_B * (dl / avgDocLen));
        bm25 += idf * ((tf * (BM25_K1 + 1)) / Math.max(0.0001, denom));
      }

      if (bm25 <= 0) continue;

      const ageMs = Math.max(0, now - entry.doc.createdAt);
      const recencyDecay = Math.exp(-ageMs / HALF_LIFE_MS);
      const finalScore = bm25 * (1 + recencyWeight * recencyDecay);
      scored.push({ entry, score: Number(finalScore.toFixed(4)) });
    }

    scored.sort((a, b) => b.score - a.score || b.entry.doc.createdAt - a.entry.doc.createdAt);

    const topK = options.topK ?? DEFAULT_TOP_K;
    const maxTokens = options.maxTokens ?? DEFAULT_MAX_TOKENS;

    const selected: RetrievedChunk[] = [];
    let tokenSum = 0;

    for (const item of scored) {
      if (selected.length >= topK) break;
      const chunkTokens = item.entry.tokensEstimated;
      if (selected.length > 0 && tokenSum + chunkTokens > maxTokens) {
        continue;
      }
      if (selected.length === 0 && chunkTokens > maxTokens) {
        // Still allow a compact excerpt of the highest-scoring chunk
        const maxChars = Math.max(60, Math.floor(maxTokens * 3.5));
        selected.push({
          id: item.entry.doc.id,
          sourceType: item.entry.doc.sourceType,
          sourceId: item.entry.doc.sourceId,
          text: `${item.entry.doc.text.slice(0, maxChars).trimEnd()}…`,
          score: item.score,
          createdAt: item.entry.doc.createdAt,
          label: item.entry.doc.sourceType === 'file_chunk' ? 'Document' : 'Past turn',
        });
        break;
      }
      selected.push({
        id: item.entry.doc.id,
        sourceType: item.entry.doc.sourceType,
        sourceId: item.entry.doc.sourceId,
        text: item.entry.doc.text,
        score: item.score,
        createdAt: item.entry.doc.createdAt,
        label: item.entry.doc.sourceType === 'file_chunk' ? 'Document' : 'Past turn',
      });
      tokenSum += chunkTokens;
    }

    return selected;
  }
}
