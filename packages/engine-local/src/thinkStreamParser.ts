const OPEN_TAGS = ['<think>', '<thought>', '<|thought|>'] as const;
const CLOSE_TAGS = ['</think>', '</thought>', '<|/thought|>'] as const;

export interface ParsedTokenDelta {
  visibleText: string;
  reasoningText: string;
}

function longestTagPrefixSuffix(buffer: string, tags: readonly string[]): number {
  let maxKeep = 0;
  for (const tag of tags) {
    const limit = Math.min(buffer.length, tag.length - 1);
    for (let len = limit; len >= 1; len -= 1) {
      if (buffer.endsWith(tag.slice(0, len))) {
        if (len > maxKeep) maxKeep = len;
        break;
      }
    }
  }
  return maxKeep;
}

function findEarliestTag(
  buffer: string,
  tags: readonly string[]
): { index: number; tag: string } | null {
  let earliestIndex = -1;
  let earliestTag = '';
  for (const tag of tags) {
    const idx = buffer.indexOf(tag);
    if (idx !== -1 && (earliestIndex === -1 || idx < earliestIndex)) {
      earliestIndex = idx;
      earliestTag = tag;
    }
  }
  return earliestIndex === -1 ? null : { index: earliestIndex, tag: earliestTag };
}

/**
 * Stateful streaming parser that separates `<think>...</think>` and `<thought>...</thought>`
 * blocks from visible answer text even when tags split across token boundaries.
 */
export class ThinkStreamParser {
  private buffer = '';
  private insideThink = false;
  private stripLeadingWhitespaceAfterThink = false;

  constructor(private readonly keepReasoning: boolean) {}

  push(chunk: string): ParsedTokenDelta {
    if (!chunk) {
      return { visibleText: '', reasoningText: '' };
    }
    this.buffer += chunk;
    return this.drain(false);
  }

  flush(): ParsedTokenDelta {
    return this.drain(true);
  }

  private drain(isEnd: boolean): ParsedTokenDelta {
    let visibleText = '';
    let reasoningText = '';

    while (this.buffer.length > 0) {
      if (!this.insideThink) {
        const match = findEarliestTag(this.buffer, OPEN_TAGS);
        if (match) {
          const before = this.buffer.slice(0, match.index);
          visibleText += this.consumeVisible(before);
          this.buffer = this.buffer.slice(match.index + match.tag.length);
          this.insideThink = true;
          continue;
        }

        const holdLen = isEnd ? 0 : longestTagPrefixSuffix(this.buffer, OPEN_TAGS);
        const safeLen = this.buffer.length - holdLen;
        if (safeLen <= 0) break;
        const safe = this.buffer.slice(0, safeLen);
        this.buffer = this.buffer.slice(safeLen);
        visibleText += this.consumeVisible(safe);
      } else {
        const match = findEarliestTag(this.buffer, CLOSE_TAGS);
        if (match) {
          const thoughtChunk = this.buffer.slice(0, match.index);
          if (this.keepReasoning && thoughtChunk) {
            reasoningText += thoughtChunk;
          }
          this.buffer = this.buffer.slice(match.index + match.tag.length);
          this.insideThink = false;
          this.stripLeadingWhitespaceAfterThink = true;
          continue;
        }

        const holdLen = isEnd ? 0 : longestTagPrefixSuffix(this.buffer, CLOSE_TAGS);
        const safeLen = this.buffer.length - holdLen;
        if (safeLen <= 0) break;
        const safe = this.buffer.slice(0, safeLen);
        this.buffer = this.buffer.slice(safeLen);
        if (this.keepReasoning && safe) {
          reasoningText += safe;
        }
      }
    }

    return { visibleText, reasoningText };
  }

  private consumeVisible(text: string): string {
    if (!text) return '';
    if (!this.stripLeadingWhitespaceAfterThink) return text;
    const trimmed = text.replace(/^\s+/, '');
    if (trimmed.length > 0) {
      this.stripLeadingWhitespaceAfterThink = false;
    }
    return trimmed;
  }
}
