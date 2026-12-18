import fs from 'fs';
import path from 'path';
import {
  chunkSections,
  chunkText,
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_PDF_PAGES,
  estimateFileTokens,
  parseFileBytes,
} from '../index';

const FIXTURES_DIR = path.resolve(__dirname, '../../__fixtures__');

function readFixture(name: string): Uint8Array {
  return new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, name)));
}

describe('@raven/files — Chunker (Tests 1–7)', () => {
  it('1. respects configured max chunk size and overlap between consecutive chunks', () => {
    const words = Array.from({ length: 180 }, (_, i) => `word${i}`);
    const text = words.join(' ');
    const res = chunkText(text, {
      fileId: 'file_1',
      fileName: 'overlap.txt',
      maxTokens: 60,
      overlapTokens: 15,
    });

    expect(res.status).toBe('ok');
    expect(res.chunks.length).toBeGreaterThan(2);

    for (let i = 0; i < res.chunks.length; i += 1) {
      const c = res.chunks[i]!;
      const tokenCount = Number(c.metadata?.tokenCount ?? estimateFileTokens(c.text));
      expect(tokenCount).toBeLessThanOrEqual(60);
      expect(estimateFileTokens(c.text)).toBeLessThanOrEqual(60);

      if (i > 0) {
        const prevWords = res.chunks[i - 1]!.text.trim().split(/\s+/);
        const currWords = c.text.trim().split(/\s+/);
        let sharedLen = 0;
        for (let k = 1; k <= Math.min(prevWords.length, currWords.length); k += 1) {
          const tail = prevWords.slice(prevWords.length - k).join(' ');
          const head = currWords.slice(0, k).join(' ');
          if (tail === head) sharedLen = k;
        }
        expect(sharedLen).toBeGreaterThan(0);
        const overlapText = currWords.slice(0, sharedLen).join(' ');
        expect(estimateFileTokens(overlapText)).toBeLessThanOrEqual(15);
      }
    }
  });

  it('2. never splits mid-word and keeps "e.g.", "Dr.", and "3.14" intact (not sentence boundaries)', () => {
    const sample =
      'See e.g. Dr. Sharma at 3.14 rad/sec in Lab 2. Another sentence uses internationalization and microarchitecture cleanly.';
    const res = chunkText(sample, {
      fileId: 'file_abbrev',
      fileName: 'abbrev.txt',
      maxTokens: 28,
      overlapTokens: 6,
    });

    expect(res.status).toBe('ok');
    const joined = res.chunks.map((c) => c.text).join(' ');
    expect(joined).toContain('e.g.');
    expect(joined).toContain('Dr.');
    expect(joined).toContain('3.14');
    for (const chunk of res.chunks) {
      expect(chunk.text).not.toMatch(/\binternation\b|\balization\b/);
    }
    const firstLarger = chunkText(sample, {
      fileId: 'file_abbrev_2',
      fileName: 'abbrev2.txt',
      maxTokens: 45,
      overlapTokens: 8,
    });
    expect(firstLarger.chunks[0]?.text).toContain('e.g. Dr. Sharma at 3.14 rad/sec in Lab 2.');
  });

  it('3. empty file returns [] chunks and typed "empty" result instead of throwing', () => {
    const parsed = parseFileBytes({ fileName: 'empty.txt', bytes: readFixture('empty.txt') });
    expect(parsed.status).toBe('empty');
    expect(parsed.sections).toEqual([]);

    const chunked = chunkSections(parsed.sections, {
      fileId: 'file_empty',
      fileName: 'empty.txt',
    });
    expect(chunked.status).toBe('empty');
    expect(chunked.chunks).toEqual([]);
  });

  it('4. splits a single 5,000-word no-punctuation paragraph within configured token limits', () => {
    const parsed = parseFileBytes({
      fileName: 'no-punctuation.txt',
      bytes: readFixture('no-punctuation.txt'),
    });
    expect(parsed.status).toBe('ok');

    const res = chunkSections(parsed.sections, {
      fileId: 'file_5k',
      fileName: 'no-punctuation.txt',
      maxTokens: 200,
      overlapTokens: 32,
    });

    expect(res.status).toBe('ok');
    expect(res.chunks.length).toBeGreaterThan(20);
    for (const chunk of res.chunks) {
      const tokenCount = Number(chunk.metadata?.tokenCount ?? estimateFileTokens(chunk.text));
      expect(tokenCount).toBeLessThanOrEqual(200);
      expect(chunk.text.trim().length).toBeGreaterThan(0);
    }
  });

  it('5. chunks Hindi (Devanagari) text cleanly without UTF-8 or grapheme corruption', () => {
    const bytes = readFixture('hindi.txt');
    const rawUtf8 = new TextDecoder('utf-8').decode(bytes).trim();
    const parsed = parseFileBytes({ fileName: 'hindi.txt', bytes });
    expect(parsed.status).toBe('ok');

    const res = chunkSections(parsed.sections, {
      fileId: 'file_hi',
      fileName: 'hindi.txt',
      maxTokens: 48,
      overlapTokens: 0,
    });

    expect(res.status).toBe('ok');
    expect(res.chunks.length).toBeGreaterThanOrEqual(1);
    const roundTrip = res.chunks.map((c) => c.text).join(' ').replace(/\s+/g, ' ').trim();
    expect(roundTrip).toBe(rawUtf8.replace(/\s+/g, ' ').trim());
    expect(roundTrip).not.toContain('\uFFFD');
  });

  it('6. assigns accurate page and section labels matching text.pdf and sample.docx', () => {
    const pdfParsed = parseFileBytes({ fileName: 'text.pdf', bytes: readFixture('text.pdf') });
    expect(pdfParsed.status).toBe('ok');
    const pdfChunks = chunkSections(pdfParsed.sections, {
      fileId: 'file_pdf',
      fileName: 'text.pdf',
      maxTokens: 200,
      overlapTokens: 24,
    });
    expect(
      pdfChunks.chunks.some(
        (c) => c.metadata?.label === 'Page 1' && c.text.includes('Raven Alpha Telemetry')
      )
    ).toBe(true);
    expect(
      pdfChunks.chunks.some(
        (c) => c.metadata?.label === 'Page 2' && c.text.includes('Dr. Smith found pi = 3.14')
      )
    ).toBe(true);
    expect(
      pdfChunks.chunks.some(
        (c) => c.metadata?.label === 'Page 3' && c.text.includes('Closing summary section')
      )
    ).toBe(true);

    const docxParsed = parseFileBytes({ fileName: 'sample.docx', bytes: readFixture('sample.docx') });
    expect(docxParsed.status).toBe('ok');
    const docxChunks = chunkSections(docxParsed.sections, {
      fileId: 'file_docx',
      fileName: 'sample.docx',
      maxTokens: 200,
      overlapTokens: 24,
    });
    expect(
      docxChunks.chunks.some(
        (c) =>
          c.metadata?.label === 'Section: Architecture Overview' &&
          c.text.includes('Architecture Overview')
      )
    ).toBe(true);
    expect(
      docxChunks.chunks.some(
        (c) => c.metadata?.label === 'Section: Safety Rules' && c.text.includes('Offline-first')
      )
    ).toBe(true);
  });

  it('7. generates deterministic chunk IDs when the same file is chunked twice (no duplicates)', () => {
    const parsed = parseFileBytes({ fileName: 'notes.md', bytes: readFixture('notes.md') });
    expect(parsed.status).toBe('ok');

    const first = chunkSections(parsed.sections, {
      fileId: 'file_same',
      fileName: 'notes.md',
      maxTokens: 80,
      overlapTokens: 16,
    });
    const second = chunkSections(parsed.sections, {
      fileId: 'file_same',
      fileName: 'notes.md',
      maxTokens: 80,
      overlapTokens: 16,
    });

    expect(first.chunks.map((c) => c.id)).toEqual(second.chunks.map((c) => c.id));
    expect(new Set(first.chunks.map((c) => c.id)).size).toBe(first.chunks.length);
  });
});

describe('@raven/files — Parsers & Limits (Tests 8–11)', () => {
  it('8. TXT/MD/CSV normalize BOM and CRLF and handle CSV quoted commas and newlines', () => {
    const bom = parseFileBytes({ fileName: 'utf8-bom.txt', bytes: readFixture('utf8-bom.txt') });
    expect(bom.status).toBe('ok');
    expect(bom.sections[0]?.text.charCodeAt(0)).not.toBe(0xfeff);
    expect(bom.sections[0]?.text).toBe('Raven BOM test: UTF-8 byte order mark stripped cleanly.');

    const crlf = parseFileBytes({ fileName: 'crlf.txt', bytes: readFixture('crlf.txt') });
    expect(crlf.status).toBe('ok');
    expect(crlf.sections[0]?.text).not.toContain('\r');
    expect(crlf.sections[0]?.text).toBe('Line one with CRLF.\nLine two with CRLF.\nLine three.');

    const md = parseFileBytes({ fileName: 'notes.md', bytes: readFixture('notes.md') });
    expect(md.status).toBe('ok');
    expect(md.sections.length).toBeGreaterThanOrEqual(2);

    const csv = parseFileBytes({ fileName: 'data.csv', bytes: readFixture('data.csv') });
    expect(csv.status).toBe('ok');
    const csvText = csv.sections.map((s) => s.text).join('\n');
    expect(csvText).not.toContain('\r');
    expect(csvText).toContain('Alpha, Team');
    expect(csvText).toContain('Line A\nLine B');
    expect(csvText).toContain('Beta "Core"');
    expect(csvText).toContain('Quoted, value');
  });

  it('9. DOCX extracts headings, table cells, and list items in document order', () => {
    const parsed = parseFileBytes({ fileName: 'sample.docx', bytes: readFixture('sample.docx') });
    expect(parsed.status).toBe('ok');
    const fullText = parsed.sections.map((s) => s.text).join('\n');

    const idxHeading1 = fullText.indexOf('Architecture Overview');
    const idxPara = fullText.indexOf('Raven stores embeddings and SQLite records locally on Android.');
    const idxTable = fullText.indexOf('Inference | llama.rn');
    const idxHeading2 = fullText.indexOf('Safety Rules');
    const idxList1 = fullText.indexOf('- Offline-first by default');
    const idxList2 = fullText.indexOf('- Respect 4 GB memory ceilings');

    expect(idxHeading1).toBeGreaterThanOrEqual(0);
    expect(idxPara).toBeGreaterThan(idxHeading1);
    expect(idxTable).toBeGreaterThan(idxPara);
    expect(idxHeading2).toBeGreaterThan(idxTable);
    expect(idxList1).toBeGreaterThan(idxHeading2);
    expect(idxList2).toBeGreaterThan(idxList1);
  });

  it('10. PDF handles text, image-only scanned ("no_text_layer"), encrypted ("encrypted"), and corrupt ("corrupt") without throwing', () => {
    const textPdf = parseFileBytes({ fileName: 'text.pdf', bytes: readFixture('text.pdf') });
    expect(textPdf.status).toBe('ok');
    expect(textPdf.pageCount).toBe(3);
    expect(textPdf.sections[0]?.text).toContain('Raven Alpha Telemetry');
    expect(textPdf.sections[1]?.text).toContain('Dr. Smith found pi = 3.14');
    expect(textPdf.sections[2]?.text).toContain('Closing summary section');

    const scanned = parseFileBytes({ fileName: 'scanned.pdf', bytes: readFixture('scanned.pdf') });
    expect(scanned.status).toBe('no_text_layer');
    expect(scanned.message).toMatch(/image-only|scanned/i);

    const encrypted = parseFileBytes({ fileName: 'encrypted.pdf', bytes: readFixture('encrypted.pdf') });
    expect(encrypted.status).toBe('encrypted');
    expect(encrypted.message).toMatch(/password|encrypted/i);

    const corrupt = parseFileBytes({ fileName: 'corrupt.pdf', bytes: readFixture('corrupt.pdf') });
    expect(corrupt.status).toBe('corrupt');
    expect(corrupt.message).toMatch(/corrupt|incomplete/i);

    // Programmatic OLE2 / EncryptedPackage guard check (protected.docx binary signature)
    const oleHeader = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
    const protectedDocx = parseFileBytes({ fileName: 'protected.docx', bytes: oleHeader });
    expect(protectedDocx.status).toBe('encrypted');
  });

  it('11. enforces file byte limit and PDF page limit cleanly with typed "too_large" results', () => {
    const encoder = new TextEncoder();
    const justUnderBytes = encoder.encode('a'.repeat(500));
    const overBytes = encoder.encode('a'.repeat(501));

    const underRes = parseFileBytes(
      { fileName: 'ok.txt', bytes: justUnderBytes },
      { maxFileBytes: 500 }
    );
    expect(underRes.status).toBe('ok');

    const overRes = parseFileBytes(
      { fileName: 'big.txt', bytes: overBytes },
      { maxFileBytes: 500 }
    );
    expect(overRes.status).toBe('too_large');
    expect(overRes.message).toBeTruthy();

    expect(DEFAULT_MAX_FILE_BYTES).toBe(10 * 1024 * 1024);
    expect(DEFAULT_MAX_PDF_PAGES).toBe(80);

    const pageLimitPass = parseFileBytes(
      { fileName: 'text.pdf', bytes: readFixture('text.pdf') },
      { maxPdfPages: 3 }
    );
    expect(pageLimitPass.status).toBe('ok');

    const pageLimitFail = parseFileBytes(
      { fileName: 'text.pdf', bytes: readFixture('text.pdf') },
      { maxPdfPages: 2 }
    );
    expect(pageLimitFail.status).toBe('too_large');
    expect(pageLimitFail.message).toMatch(/2-page limit/);
  });
});
