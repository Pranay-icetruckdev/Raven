import { parseInlineSpans, prettifyMath, splitMessageSegments } from '../formatMessage';

describe('formatMessage', () => {
  it('promotes standalone backtick formula lines and LaTeX display math into formula cards', () => {
    const sample = [
      '`DFT [f] = ∑[f](k) e^(-2πik/N)`',
      '',
      '*   **The Fast Fourier Transform (FFT):**',
      '',
      '$$\\frac{1}{N} \\sum_{k=0}^{N-1} X_k$$',
      '',
      '```cpp',
      'int x = 1;',
      '```',
    ].join('\n');

    const segments = splitMessageSegments(sample);
    expect(segments.map((s) => s.type)).toEqual(['formula', 'text', 'formula', 'code']);
    expect(segments[0]).toEqual({ type: 'formula', body: 'DFT [f] = ∑[f](k) e^(-2πik/N)' });
    expect(segments[2]).toEqual({ type: 'formula', body: '(1) / (N) ∑_{k=0}^{N-1} X_k' });
    expect(segments[3]).toEqual({ type: 'code', lang: 'cpp', body: 'int x = 1;' });
  });

  it('handles unclosed streaming code and formula lines cleanly', () => {
    const partialFormula = 'Convolution:\n`f(x) * g(x) = ∫∞ -∞ f(x-x\')g(x\'+x';
    const segs = splitMessageSegments(partialFormula);
    expect(segs).toEqual([
      { type: 'text', body: 'Convolution:' },
      { type: 'formula', body: 'f(x) * g(x) = ∫∞ -∞ f(x-x\')g(x\'+x' },
    ]);
  });

  it('parses inline bold, code, and inline math spans', () => {
    const spans = parseInlineSpans('**FFT:** uses $O(N \\times \\log N)$ and `fft()`');
    expect(spans).toEqual([
      { kind: 'bold', text: 'FFT:' },
      { kind: 'plain', text: ' uses ' },
      { kind: 'math', text: 'O(N × \\log N)' },
      { kind: 'plain', text: ' and ' },
      { kind: 'code', text: 'fft()' },
    ]);
    expect(prettifyMath('\\sqrt{a^2 + b^2} \\leq c')).toBe('√(a^2 + b^2) ≤ c');
  });

  it('parses Markdown pipe tables with formatted cells and streaming partial rows', () => {
    const md = [
      '2. **Parsers vs. Type Systems**',
      '',
      '| Feature | Parser | Type System |',
      '| :--- | :--- | :--- |',
      '| **Primary Goal** | Syntax (`int`) | Semantics |',
      '| Focus | Structure | Meaning |',
    ].join('\n');

    const segments = splitMessageSegments(md);
    expect(segments.map((s) => s.type)).toEqual(['text', 'table']);
    expect(segments[1]).toEqual({
      type: 'table',
      headers: ['Feature', 'Parser', 'Type System'],
      rows: [
        ['**Primary Goal**', 'Syntax (`int`)', 'Semantics'],
        ['Focus', 'Structure', 'Meaning'],
      ],
    });
  });
});
