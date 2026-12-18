import { LocalRetriever } from '../../context/src/retriever';
import { chunkSections } from '../src/chunker';
import type { ParsedSection } from '../src/types';

interface QaPair {
  question: string;
  answerSubstring: string;
}

function buildTwentyPageFixture(): { sections: ParsedSection[]; qas: QaPair[] } {
  const facts: Array<{ page: number; topic: string; fact: string; q: string; a: string }> = [
    {
      page: 2,
      topic: 'Storage Architecture',
      fact: 'Raven writes conversation records into an on-device SQLite WAL database named raven.db.',
      q: 'What is the filename of Raven SQLite database?',
      a: 'raven.db',
    },
    {
      page: 4,
      topic: 'Memory Guardrails',
      fact: 'For a 4 GB RAM handset, the safe model ceiling uses min(0.45 * totalRam, 0.80 * availRam).',
      q: 'What formula limits the RAM ceiling on 4 GB devices?',
      a: '0.45 * totalRam',
    },
    {
      page: 6,
      topic: 'KV Cache Quantization',
      fact: 'Quantized q8_0 KV caching enables flash attention while preserving deterministic prefix reuse.',
      q: 'Which KV cache quantization format preserves prefix reuse?',
      a: 'q8_0',
    },
    {
      page: 8,
      topic: 'Download Integrity',
      fact: 'Every curated GGUF artifact requires SHA-256 verification before renaming the .part file.',
      q: 'What checksum algorithm verifies downloaded GGUF .part files?',
      a: 'SHA-256',
    },
    {
      page: 10,
      topic: 'Reasoning Ceiling',
      fact: 'When Think Mode is active, Raven sets thinking_budget_tokens to 40 percent of maxTokens.',
      q: 'What percentage of maxTokens is allocated to Think Mode reasoning?',
      a: '40 percent',
    },
    {
      page: 12,
      topic: 'OCR Fallback',
      fact: 'Text-only models invoke Google ML Kit Text Recognition when an image lacks vision support.',
      q: 'Which library handles OCR fallback for text-only GGUF models?',
      a: 'ML Kit Text Recognition',
    },
    {
      page: 14,
      topic: 'Free Tier Rate Guard',
      fact: 'Groq free-tier preset requests enforce an 8,000 tokens-per-minute ceiling.',
      q: 'What is the Groq free-tier tokens-per-minute cap?',
      a: '8,000',
    },
    {
      page: 16,
      topic: 'Prompt Boundary',
      fact: 'External documents are injected inside a labelled Document excerpts section rather than system.',
      q: 'How are document chunks labelled so prompt injection cannot enter system prompt?',
      a: 'Document excerpts',
    },
    {
      page: 18,
      topic: 'Tool Trust Level',
      fact: 'All MCP and native tool outputs carry isUntrusted: true and write actions require confirmation.',
      q: 'Which flag marks all MCP tool outputs as untrusted?',
      a: 'isUntrusted: true',
    },
    {
      page: 20,
      topic: 'Package Identifier',
      fact: 'The official Android release package ID for Raven is com.pranay.raven under MIT license.',
      q: 'What is Raven Android package identifier?',
      a: 'com.pranay.raven',
    },
  ];

  const factByPage = new Map(facts.map((f) => [f.page, f]));
  const sections: ParsedSection[] = [];

  for (let p = 1; p <= 20; p += 1) {
    const f = factByPage.get(p);
    const fillerParagraphs = [
      `Page ${p} covers engineering design patterns for offline-first mobile inference engines across Android devices.`,
      `Latency profiling balances token throughput, thermal throttling thresholds, and filesystem paging overhead during sustained workloads.`,
      `Background tasks avoid blocking UI threads by scheduling short batches with explicit cancellation points and deterministic telemetry.`,
      `Module boundaries isolate contracts, catalog metadata, hardware discovery, and persistence behind strict TypeScript interfaces.`,
    ];
    const body = f
      ? [fillerParagraphs[0], fillerParagraphs[1], f.fact, fillerParagraphs[2], fillerParagraphs[3]].join('\n\n')
      : fillerParagraphs.join('\n\n');

    sections.push({
      label: `Page ${p}${f ? ` • ${f.topic}` : ''}`,
      page: p,
      text: body,
    });
  }

  return {
    sections,
    qas: facts.map((f) => ({ question: f.q, answerSubstring: f.a })),
  };
}

async function runEval() {
  const { sections, qas } = buildTwentyPageFixture();
  const chunkSizes = [200, 400] as const;
  const topKs = [3, 5] as const;

  const rows: Array<{
    chunkSize: number;
    topK: number;
    chunksCount: number;
    hits: number;
    total: number;
    recallPct: string;
  }> = [];

  for (const chunkSize of chunkSizes) {
    const chunked = chunkSections(sections, {
      fileId: `eval_20p_${chunkSize}`,
      maxTokens: chunkSize,
      overlapTokens: Math.round(chunkSize * 0.15),
    });

    const retriever = new LocalRetriever();
    await retriever.index(chunked.chunks);

    for (const topK of topKs) {
      let hits = 0;
      for (const qa of qas) {
        const results = await retriever.query(qa.question, {
          fileIds: [`eval_20p_${chunkSize}`],
          topK,
          maxTokens: chunkSize * topK,
        });
        const found = results.some((r) =>
          r.text.toLowerCase().includes(qa.answerSubstring.toLowerCase())
        );
        if (found) hits += 1;
      }
      rows.push({
        chunkSize,
        topK,
        chunksCount: chunked.chunks.length,
        hits,
        total: qas.length,
        recallPct: `${((hits / qas.length) * 100).toFixed(0)}%`,
      });
    }
  }

  console.log('\nRetrieval Quality Evaluation (20-page fixture, 10 questions)');
  console.table(rows);
}

void runEval();
