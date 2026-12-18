export type MessageSegment =
  | { type: 'text'; body: string }
  | { type: 'code'; lang: string; body: string }
  | { type: 'formula'; body: string }
  | { type: 'table'; headers: string[]; rows: string[][] };

export interface InlineSpan {
  kind: 'plain' | 'bold' | 'code' | 'math';
  text: string;
}

function splitPipeCells(line: string): string[] {
  let working = line.trim();
  if (working.startsWith('|')) working = working.slice(1);
  if (working.endsWith('|')) working = working.slice(0, -1);
  return working.split('|').map((c) => c.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return false;
  const cells = splitPipeCells(trimmed);
  if (cells.length < 2) return false;
  return cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function isLikelyTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes('|') && splitPipeCells(trimmed).length >= 2;
}

const MATH_SIGNAL_RE =
  /[=∑∫∏√∞≤≥≠≈×·±→πθαβγσλ^]|\\(?:frac|sum|int|prod|sqrt|pi|theta|alpha|beta|gamma|sigma|lambda|infty|leq|geq|neq|approx|times|cdot|pm|to|rightarrow|left|right)(?![A-Za-z])/;

export function prettifyMath(raw: string): string {
  let out = raw.trim();
  // Replace simple \frac{num}{den} recursively up to 3 levels
  for (let i = 0; i < 3; i += 1) {
    out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1) / ($2)');
  }
  out = out
    .replace(/\\sqrt\{([^{}]+)\}/g, '√($1)')
    .replace(/\\(?:left|right)(?![A-Za-z])/g, '')
    .replace(/\\sum(?![A-Za-z])/g, '∑')
    .replace(/\\int(?![A-Za-z])/g, '∫')
    .replace(/\\prod(?![A-Za-z])/g, '∏')
    .replace(/\\infty(?![A-Za-z])/g, '∞')
    .replace(/\\pi(?![A-Za-z])/g, 'π')
    .replace(/\\theta(?![A-Za-z])/g, 'θ')
    .replace(/\\alpha(?![A-Za-z])/g, 'α')
    .replace(/\\beta(?![A-Za-z])/g, 'β')
    .replace(/\\gamma(?![A-Za-z])/g, 'γ')
    .replace(/\\sigma(?![A-Za-z])/g, 'σ')
    .replace(/\\lambda(?![A-Za-z])/g, 'λ')
    .replace(/\\Delta(?![A-Za-z])/g, 'Δ')
    .replace(/\\leq?(?![A-Za-z])/g, '≤')
    .replace(/\\geq?(?![A-Za-z])/g, '≥')
    .replace(/\\neq(?![A-Za-z])/g, '≠')
    .replace(/\\approx(?![A-Za-z])/g, '≈')
    .replace(/\\times(?![A-Za-z])/g, '×')
    .replace(/\\cdot(?![A-Za-z])/g, '·')
    .replace(/\\pm(?![A-Za-z])/g, '±')
    .replace(/\\(?:rightarrow|to)(?![A-Za-z])/g, '→')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
  return out.trim();
}

function splitFormulaLinesFromText(chunk: string): MessageSegment[] {
  const lines = chunk.split('\n');
  const out: MessageSegment[] = [];
  let textBuf: string[] = [];

  const flushText = () => {
    const joined = textBuf.join('\n').trim();
    if (joined) {
      out.push({ type: 'text', body: joined });
    }
    textBuf = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();

    // Markdown pipe table: header row + separator row (| :--- | :--- |) + 0+ body rows
    if (
      i + 1 < lines.length &&
      isLikelyTableRow(rawLine) &&
      isTableSeparatorLine(lines[i + 1]!)
    ) {
      const headers = splitPipeCells(rawLine);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length) {
        const candidate = lines[j]!;
        if (!candidate.trim() || !isLikelyTableRow(candidate)) {
          break;
        }
        const cells = splitPipeCells(candidate);
        while (cells.length < headers.length) cells.push('');
        rows.push(cells.slice(0, headers.length));
        j += 1;
      }
      flushText();
      out.push({ type: 'table', headers, rows });
      i = j - 1;
      continue;
    }

    // Closed standalone backtick line containing a formula, e.g. `DFT [f] = ∑[f](k) e^(-2πik/N)`
    const closedBacktick = trimmed.match(/^`([^`]+)`$/);
    if (closedBacktick && closedBacktick[1] && MATH_SIGNAL_RE.test(closedBacktick[1])) {
      flushText();
      out.push({ type: 'formula', body: prettifyMath(closedBacktick[1]) });
      continue;
    }

    // Unclosed backtick formula line at the end of a streaming message
    const openBacktick = trimmed.match(/^`([^`]+)$/);
    if (openBacktick && openBacktick[1] && MATH_SIGNAL_RE.test(openBacktick[1])) {
      flushText();
      out.push({ type: 'formula', body: prettifyMath(openBacktick[1]) });
      continue;
    }

    textBuf.push(rawLine);
  }

  flushText();
  return out;
}

export function splitMessageSegments(content: string): MessageSegment[] {
  if (!content) return [];

  // Match fenced code blocks OR display math blocks ($$...$$ or \[...\])
  const blockRegex =
    /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```|\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]/g;
  const segments: MessageSegment[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(content)) !== null) {
    if (match.index > lastIdx) {
      const before = content.slice(lastIdx, match.index);
      segments.push(...splitFormulaLinesFromText(before));
    }
    if (match[1] !== undefined || match[2] !== undefined) {
      segments.push({
        type: 'code',
        lang: (match[1] || 'code').toLowerCase(),
        body: (match[2] ?? '').trimEnd(),
      });
    } else {
      const mathBody = match[3] ?? match[4] ?? '';
      if (mathBody.trim()) {
        segments.push({
          type: 'formula',
          body: prettifyMath(mathBody),
        });
      }
    }
    lastIdx = blockRegex.lastIndex;
  }

  if (lastIdx < content.length) {
    const tail = content.slice(lastIdx);
    const openFence = tail.match(/```([a-zA-Z0-9_+-]*)\n?([\s\S]*)$/);
    const openDollar = tail.match(/\$\$([\s\S]*)$/);
    const openBracket = tail.match(/\\\[([\s\S]*)$/);

    if (openFence && openFence.index !== undefined) {
      const before = tail.slice(0, openFence.index);
      segments.push(...splitFormulaLinesFromText(before));
      segments.push({
        type: 'code',
        lang: (openFence[1] || 'code').toLowerCase(),
        body: (openFence[2] ?? '').trimEnd(),
      });
    } else if (openDollar && openDollar.index !== undefined) {
      const before = tail.slice(0, openDollar.index);
      segments.push(...splitFormulaLinesFromText(before));
      if ((openDollar[1] ?? '').trim()) {
        segments.push({ type: 'formula', body: prettifyMath(openDollar[1] ?? '') });
      }
    } else if (openBracket && openBracket.index !== undefined) {
      const before = tail.slice(0, openBracket.index);
      segments.push(...splitFormulaLinesFromText(before));
      if ((openBracket[1] ?? '').trim()) {
        segments.push({ type: 'formula', body: prettifyMath(openBracket[1] ?? '') });
      }
    } else {
      segments.push(...splitFormulaLinesFromText(tail));
    }
  }

  if (segments.length === 0 && content.trim()) {
    segments.push({ type: 'text', body: content });
  }
  return segments;
}

export function parseInlineSpans(line: string): InlineSpan[] {
  const spans: InlineSpan[] = [];
  const tokenRe = /\*\*([^*]+)\*\*|`([^`]+)`|\\\(([\s\S]+?)\\\)|\$([^$\n]+)\$/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIdx) {
      spans.push({ kind: 'plain', text: line.slice(lastIdx, match.index) });
    }
    if (match[1] !== undefined) {
      spans.push({ kind: 'bold', text: match[1] });
    } else if (match[2] !== undefined) {
      spans.push({
        kind: MATH_SIGNAL_RE.test(match[2]) ? 'math' : 'code',
        text: MATH_SIGNAL_RE.test(match[2]) ? prettifyMath(match[2]) : match[2],
      });
    } else {
      spans.push({ kind: 'math', text: prettifyMath(match[3] ?? match[4] ?? '') });
    }
    lastIdx = tokenRe.lastIndex;
  }

  if (lastIdx < line.length) {
    spans.push({ kind: 'plain', text: line.slice(lastIdx) });
  }
  return spans;
}
