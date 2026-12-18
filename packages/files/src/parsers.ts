import { unzlibSync, inflateSync, unzipSync } from 'fflate';
import { deterministicHashHex } from './chunker';
import type { FileIngestOptions, ParsedFileResult, ParsedSection } from './types';

export const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const DEFAULT_MAX_PDF_PAGES = 80;

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

function decodeUtf8(bytes: Uint8Array): string {
  const decoder = new TextDecoder('utf-8', { fatal: false });
  return decoder.decode(bytes).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function decodeLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

function hasOle2Magic(bytes: Uint8Array): boolean {
  if (bytes.length < OLE2_MAGIC.length) return false;
  for (let i = 0; i < OLE2_MAGIC.length; i += 1) {
    if (bytes[i] !== OLE2_MAGIC[i]) return false;
  }
  return true;
}

function getExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot === -1 ? '' : fileName.slice(dot).toLowerCase();
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

/**
 * RFC-4180 compliant CSV parser handling quoted commas, escaped quotes (`""`), and embedded newlines.
 */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

function parseMarkdownSections(text: string): ParsedSection[] {
  const lines = text.split('\n');
  const sections: ParsedSection[] = [];
  let currentLabel: string | undefined = 'Section: Intro';
  let buffer: string[] = [];

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (body.length > 0) {
      sections.push({ label: currentLabel, text: body });
    }
    buffer = [];
  };

  for (const line of lines) {
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading && heading[2]) {
      flush();
      currentLabel = `Section: ${heading[2].trim()}`;
      buffer.push(heading[2].trim());
    } else {
      buffer.push(line);
    }
  }
  flush();
  return sections;
}

function extractParagraphTextFromXml(pXml: string): {
  text: string;
  headingLevel?: number;
  isListItem: boolean;
} {
  const styleMatch = pXml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/i);
  const styleVal = styleMatch?.[1] ?? '';
  const headingMatch = styleVal.match(/Heading(\d)/i);
  const headingLevel = headingMatch ? Number(headingMatch[1]) : undefined;
  const isListItem = /<w:numPr\b/i.test(pXml);

  const normalizedXml = pXml
    .replace(/<w:tab\s*\/>/gi, '\t')
    .replace(/<w:br\s*\/>/gi, '\n');

  const pieces: string[] = [];
  const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
  let match: RegExpExecArray | null;
  while ((match = tRe.exec(normalizedXml)) !== null) {
    pieces.push(decodeXmlEntities(match[1] ?? ''));
  }

  const text = pieces.join('').replace(/[ \t]+/g, ' ').trim();
  return { text, headingLevel, isListItem };
}

function extractTableTextFromXml(tblXml: string): string {
  const rows: string[] = [];
  const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRe.exec(tblXml)) !== null) {
    const cells: string[] = [];
    const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/gi;
    let tcMatch: RegExpExecArray | null;
    while ((tcMatch = tcRe.exec(trMatch[1] ?? '')) !== null) {
      const cellParts: string[] = [];
      const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
      let pMatch: RegExpExecArray | null;
      while ((pMatch = pRe.exec(tcMatch[1] ?? '')) !== null) {
        const parsed = extractParagraphTextFromXml(pMatch[1] ?? '');
        if (parsed.text) cellParts.push(parsed.text);
      }
      cells.push(cellParts.join(' '));
    }
    if (cells.some((c) => c.length > 0)) {
      rows.push(`| ${cells.join(' | ')} |`);
    }
  }
  return rows.join('\n');
}

function parseDocxBytes(
  fileName: string,
  fileId: string,
  bytes: Uint8Array,
  mimeType?: string
): ParsedFileResult {
  if (hasOle2Magic(bytes)) {
    return {
      ok: false,
      status: 'encrypted',
      message: 'This DOCX file is encrypted or password-protected.',
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      sections: [],
    };
  }

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    return {
      ok: false,
      status: 'corrupt',
      message: 'This DOCX archive appears corrupted or unreadable.',
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      sections: [],
    };
  }

  if (files['EncryptedPackage'] || files['EncryptionInfo']) {
    return {
      ok: false,
      status: 'encrypted',
      message: 'This DOCX file is password-protected.',
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      sections: [],
    };
  }

  const docEntry = files['word/document.xml'];
  if (!docEntry) {
    return {
      ok: false,
      status: 'corrupt',
      message: 'DOCX is missing word/document.xml.',
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      sections: [],
    };
  }

  const xml = decodeUtf8(docEntry);
  const bodyMatch = xml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i);
  const bodyXml = bodyMatch ? bodyMatch[1] ?? '' : xml;

  const sections: ParsedSection[] = [];
  let activeLabel: string | undefined = 'Section: Document';
  let currentLines: string[] = [];

  const flushSection = () => {
    const joined = currentLines.join('\n').trim();
    if (joined) {
      sections.push({ label: activeLabel, text: joined });
    }
    currentLines = [];
  };

  // Match top-level paragraphs and tables in exact document order
  const blockRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(bodyXml)) !== null) {
    const node = match[0];
    if (node.startsWith('<w:tbl')) {
      const tblText = extractTableTextFromXml(node);
      if (tblText) currentLines.push(tblText);
    } else {
      const parsed = extractParagraphTextFromXml(node);
      if (!parsed.text) continue;
      if (parsed.headingLevel !== undefined) {
        flushSection();
        activeLabel = `Section: ${parsed.text}`;
        currentLines.push(parsed.text);
      } else if (parsed.isListItem) {
        currentLines.push(`- ${parsed.text}`);
      } else {
        currentLines.push(parsed.text);
      }
    }
  }
  flushSection();

  if (sections.length === 0) {
    return {
      ok: false,
      status: 'empty',
      message: 'No readable text found inside this DOCX file.',
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      sections: [],
    };
  }

  return {
    ok: true,
    status: 'ok',
    fileName,
    fileId,
    mimeType,
    sizeBytes: bytes.byteLength,
    sections,
  };
}

function unescapePdfLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (!next) break;
    if (next === 'n') {
      out += '\n';
      i += 1;
    } else if (next === 'r') {
      out += '\r';
      i += 1;
    } else if (next === 't') {
      out += '\t';
      i += 1;
    } else if (next === 'b') {
      out += '\b';
      i += 1;
    } else if (next === 'f') {
      out += '\f';
      i += 1;
    } else if (next === '\\' || next === '(' || next === ')') {
      out += next;
      i += 1;
    } else if (/[0-7]/.test(next)) {
      const oct = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? next;
      out += String.fromCharCode(parseInt(oct, 8));
      i += oct.length;
    } else {
      out += next;
      i += 1;
    }
  }
  return out;
}

function decodePdfHexString(hexRaw: string): string {
  const clean = hexRaw.replace(/\s+/g, '');
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  if (padded.toUpperCase().startsWith('FEFF')) {
    let utf16 = '';
    for (let i = 4; i + 3 < padded.length; i += 4) {
      utf16 += String.fromCharCode(parseInt(padded.slice(i, i + 4), 16));
    }
    return utf16;
  }
  let out = '';
  for (let i = 0; i + 1 < padded.length; i += 2) {
    out += String.fromCharCode(parseInt(padded.slice(i, i + 2), 16));
  }
  return out;
}

function extractTextFromPdfContentStream(content: string): string {
  const lines: string[] = [];
  const btRe = /\bBT\b([\s\S]*?)\bET\b/g;
  let btMatch: RegExpExecArray | null;

  while ((btMatch = btRe.exec(content)) !== null) {
    const block = btMatch[1] ?? '';
    let currentLine = '';

    // Scan string literals, hex strings, array TJ, and positioning operators sequentially
    let i = 0;
    while (i < block.length) {
      const ch = block[i]!;
      if (ch === '(') {
        let depth = 1;
        let rawStr = '';
        i += 1;
        while (i < block.length && depth > 0) {
          const c = block[i]!;
          if (c === '\\') {
            rawStr += c + (block[i + 1] ?? '');
            i += 2;
            continue;
          }
          if (c === '(') depth += 1;
          else if (c === ')') depth -= 1;
          if (depth > 0) rawStr += c;
          i += 1;
        }
        currentLine += unescapePdfLiteral(rawStr);
        continue;
      }

      if (ch === '<' && block[i + 1] !== '<') {
        const endHex = block.indexOf('>', i + 1);
        if (endHex !== -1) {
          currentLine += decodePdfHexString(block.slice(i + 1, endHex));
          i = endHex + 1;
          continue;
        }
      }

      if (ch === 'T' && (block[i + 1] === 'd' || block[i + 1] === 'D' || block[i + 1] === '*')) {
        if (currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = '';
        }
        i += 2;
        continue;
      }

      if ((ch === '\'' || ch === '"') && /\s|$/.test(block[i + 1] ?? '')) {
        if (currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = '';
        }
      }

      i += 1;
    }

    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }
  }

  return lines.join('\n').trim();
}

function decompressPdfStream(rawBytes: Uint8Array, dictStr: string): string {
  if (/\/FlateDecode\b/.test(dictStr)) {
    try {
      return decodeUtf8(unzlibSync(rawBytes));
    } catch {
      try {
        return decodeUtf8(inflateSync(rawBytes));
      } catch {
        return '';
      }
    }
  }
  return decodeUtf8(rawBytes);
}

function parsePdfBytes(
  fileName: string,
  fileId: string,
  bytes: Uint8Array,
  maxPdfPages: number,
  mimeType?: string
): ParsedFileResult {
  const latin = decodeLatin1(bytes);
  if (!latin.startsWith('%PDF-')) {
    return {
      ok: false,
      status: 'corrupt',
      message: 'File does not start with a valid %PDF- header.',
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      sections: [],
    };
  }

  // Truncated/corrupt PDFs lack EOF marker or startxref trailer
  if (!/%%EOF\b/.test(latin.slice(-1024)) || !/startxref\b/.test(latin)) {
    return {
      ok: false,
      status: 'corrupt',
      message: 'This PDF file appears truncated or corrupted (missing trailer/EOF).',
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      sections: [],
    };
  }

  if (/\/Encrypt\b/.test(latin)) {
    return {
      ok: false,
      status: 'encrypted',
      message: 'This PDF is password-protected / encrypted and cannot be indexed.',
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      sections: [],
    };
  }

  // Index indirect objects (`N G obj ... endobj`)
  const objects = new Map<number, { dictAndBody: string; byteStart: number; byteEnd: number }>();
  const objRe = /(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj\b/g;
  let objMatch: RegExpExecArray | null;
  while ((objMatch = objRe.exec(latin)) !== null) {
    const objId = Number(objMatch[1]);
    objects.set(objId, {
      dictAndBody: objMatch[2] ?? '',
      byteStart: objMatch.index,
      byteEnd: objMatch.index + objMatch[0].length,
    });
  }

  // Collect Page objects (`/Type /Page` excluding `/Type /Pages`)
  const pageEntries: Array<{ id: number; dictAndBody: string }> = [];
  for (const [id, obj] of objects.entries()) {
    if (/\/Type\s*\/Page\b(?![a-zA-Z])/.test(obj.dictAndBody)) {
      pageEntries.push({ id, dictAndBody: obj.dictAndBody });
    }
  }

  if (pageEntries.length === 0) {
    return {
      ok: false,
      status: 'corrupt',
      message: 'Could not locate any page objects inside this PDF.',
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      sections: [],
    };
  }

  if (pageEntries.length > maxPdfPages) {
    return {
      ok: false,
      status: 'too_large',
      message: `PDF has ${pageEntries.length} pages, which exceeds the ${maxPdfPages}-page limit.`,
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      pageCount: pageEntries.length,
      sections: [],
    };
  }

  const sections: ParsedSection[] = [];
  let hasImageOnlyStream = false;

  for (let pageIdx = 0; pageIdx < pageEntries.length; pageIdx += 1) {
    const pageObj = pageEntries[pageIdx]!;
    const pageNum = pageIdx + 1;

    // Resolve /Contents ref (`12 0 R`) or array (`[12 0 R 13 0 R]`)
    const contentRefs: number[] = [];
    const arrayMatch = pageObj.dictAndBody.match(/\/Contents\s*\[([\s\S]*?)\]/);
    if (arrayMatch) {
      const refRe = /(\d+)\s+\d+\s+R/g;
      let rm: RegExpExecArray | null;
      while ((rm = refRe.exec(arrayMatch[1] ?? '')) !== null) {
        contentRefs.push(Number(rm[1]));
      }
    } else {
      const singleMatch = pageObj.dictAndBody.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
      if (singleMatch) {
        contentRefs.push(Number(singleMatch[1]));
      }
    }

    const pageTextParts: string[] = [];
    for (const refId of contentRefs) {
      const streamObj = objects.get(refId);
      if (!streamObj) continue;
      const streamStartMatch = streamObj.dictAndBody.match(/stream\r?\n/);
      const streamEndIdx = streamObj.dictAndBody.lastIndexOf('endstream');
      if (!streamStartMatch || streamStartMatch.index === undefined || streamEndIdx === -1) {
        continue;
      }
      const dictStr = streamObj.dictAndBody.slice(0, streamStartMatch.index);
      const rawContentOffsetStart =
        streamObj.byteStart +
        (latin.slice(streamObj.byteStart, streamObj.byteEnd).indexOf(streamStartMatch[0]) +
          streamStartMatch[0].length);
      const rawContentOffsetEnd =
        streamObj.byteStart +
        latin.slice(streamObj.byteStart, streamObj.byteEnd).lastIndexOf('endstream');
      if (rawContentOffsetEnd <= rawContentOffsetStart) continue;

      let sliceEnd = rawContentOffsetEnd;
      if (bytes[sliceEnd - 1] === 0x0a) sliceEnd -= 1;
      if (bytes[sliceEnd - 1] === 0x0d) sliceEnd -= 1;

      const streamBytes = bytes.subarray(rawContentOffsetStart, sliceEnd);
      const decodedStream = decompressPdfStream(streamBytes, dictStr);
      if (/\bDo\b/.test(decodedStream) || /\/Subtype\s*\/Image\b/.test(latin)) {
        hasImageOnlyStream = true;
      }
      const extracted = extractTextFromPdfContentStream(decodedStream);
      if (extracted) {
        pageTextParts.push(extracted);
      }
    }

    const pageText = pageTextParts.join('\n').trim();
    if (pageText) {
      sections.push({
        label: `Page ${pageNum}`,
        page: pageNum,
        text: pageText,
      });
    }
  }

  if (sections.length === 0) {
    return {
      ok: false,
      status: hasImageOnlyStream ? 'no_text_layer' : 'empty',
      message: hasImageOnlyStream
        ? 'This PDF has no extractable text layer (scanned/image-only PDF). Convert pages to images to run OCR.'
        : 'No readable text found inside this PDF.',
      fileName,
      fileId,
      mimeType,
      sizeBytes: bytes.byteLength,
      pageCount: pageEntries.length,
      sections: [],
    };
  }

  return {
    ok: true,
    status: 'ok',
    fileName,
    fileId,
    mimeType,
    sizeBytes: bytes.byteLength,
    pageCount: pageEntries.length,
    sections,
  };
}

export function parseFileBytes(
  input: {
    fileName: string;
    bytes: Uint8Array;
    mimeType?: string;
  },
  options: FileIngestOptions = {}
): ParsedFileResult {
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const maxPdfPages = options.maxPdfPages ?? DEFAULT_MAX_PDF_PAGES;
  const fileId = options.fileId ?? `file_${deterministicHashHex(input.bytes)}`;
  const sizeBytes = input.bytes.byteLength;

  if (sizeBytes === 0) {
    return {
      ok: false,
      status: 'empty',
      message: 'This file is empty.',
      fileName: input.fileName,
      fileId,
      mimeType: input.mimeType,
      sizeBytes,
      sections: [],
    };
  }

  if (sizeBytes > maxFileBytes) {
    const mbLimit = (maxFileBytes / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      status: 'too_large',
      message: `File is ${(sizeBytes / (1024 * 1024)).toFixed(1)} MB, exceeding the ${mbLimit} MB limit.`,
      fileName: input.fileName,
      fileId,
      mimeType: input.mimeType,
      sizeBytes,
      sections: [],
    };
  }

  const ext = getExtension(input.fileName);

  if (ext === '.pdf' || input.mimeType === 'application/pdf') {
    return parsePdfBytes(input.fileName, fileId, input.bytes, maxPdfPages, input.mimeType);
  }

  if (
    ext === '.docx' ||
    input.mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return parseDocxBytes(input.fileName, fileId, input.bytes, input.mimeType);
  }

  if (ext === '.csv' || input.mimeType === 'text/csv') {
    const text = decodeUtf8(input.bytes);
    const rows = parseCsvRows(text);
    if (rows.length === 0) {
      return {
        ok: false,
        status: 'empty',
        message: 'CSV file contains no data rows.',
        fileName: input.fileName,
        fileId,
        mimeType: input.mimeType,
        sizeBytes,
        sections: [],
      };
    }
    const headers = rows[0]!;
    const bodyRows = rows.slice(1);
    const formatted =
      bodyRows.length > 0
        ? bodyRows
            .map((r) =>
              r.map((val, idx) => `${headers[idx] ?? `Col${idx + 1}`}: ${val}`).join(' | ')
            )
            .join('\n')
        : headers.join(' | ');
    return {
      ok: true,
      status: 'ok',
      fileName: input.fileName,
      fileId,
      mimeType: input.mimeType,
      sizeBytes,
      sections: [{ label: 'Table: CSV', text: formatted }],
    };
  }

  if (ext === '.md' || ext === '.markdown' || input.mimeType === 'text/markdown') {
    const text = decodeUtf8(input.bytes);
    const sections = parseMarkdownSections(text);
    if (sections.length === 0) {
      return {
        ok: false,
        status: 'empty',
        message: 'Markdown file is empty.',
        fileName: input.fileName,
        fileId,
        mimeType: input.mimeType,
        sizeBytes,
        sections: [],
      };
    }
    return {
      ok: true,
      status: 'ok',
      fileName: input.fileName,
      fileId,
      mimeType: input.mimeType,
      sizeBytes,
      sections,
    };
  }

  if (ext === '.txt' || ext === '.log' || ext === '.json' || !ext) {
    const text = decodeUtf8(input.bytes).trim();
    if (!text) {
      return {
        ok: false,
        status: 'empty',
        message: 'Text file is empty.',
        fileName: input.fileName,
        fileId,
        mimeType: input.mimeType,
        sizeBytes,
        sections: [],
      };
    }
    return {
      ok: true,
      status: 'ok',
      fileName: input.fileName,
      fileId,
      mimeType: input.mimeType,
      sizeBytes,
      sections: [{ label: `File: ${input.fileName}`, text }],
    };
  }

  return {
    ok: false,
    status: 'unsupported',
    message: `Unsupported file format (${ext}). Supported: PDF, DOCX, TXT, MD, CSV.`,
    fileName: input.fileName,
    fileId,
    mimeType: input.mimeType,
    sizeBytes,
    sections: [],
  };
}
