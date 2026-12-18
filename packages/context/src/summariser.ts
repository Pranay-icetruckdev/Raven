import type {
  ChatEngine,
  ChatRepository,
  StoredMessage,
  SummaryRecord,
} from '@raven/contracts';
import { estimateTextTokens } from './tokenizer';

export interface RollingSummariserOptions {
  /** Number of newest turns left raw outside the rolling summary. */
  keepRecentTurns?: number;
  /** Max tokens allowed when prompting the engine for a summary. */
  maxSummaryTokens?: number;
}

function buildDeterministicSummary(
  priorSummary: string | undefined,
  messages: StoredMessage[]
): string {
  const bullets = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-8)
    .map((m) => {
      const compact = m.content.replace(/\s+/g, ' ').trim();
      const snippet = compact.length > 140 ? `${compact.slice(0, 137)}...` : compact;
      return `${m.role === 'user' ? 'User' : 'Raven'}: ${snippet}`;
    });

  const merged = priorSummary ? `${priorSummary.trim()}\n${bullets.join('\n')}` : bullets.join('\n');
  if (merged.length <= 900) return merged;
  return merged.slice(merged.length - 900).replace(/^[^\n]*\n/, '');
}

/**
 * Compresses older unsummarised turns into a persistent `SummaryRecord`
 * using the active `ChatEngine` with a deterministic extractive fallback.
 */
export class RollingSummariser {
  private readonly keepRecentTurns: number;
  private readonly maxSummaryTokens: number;
  private readonly inFlightChats = new Set<string>();

  constructor(
    private readonly repo: ChatRepository,
    options: RollingSummariserOptions = {}
  ) {
    this.keepRecentTurns = options.keepRecentTurns ?? 4;
    this.maxSummaryTokens = options.maxSummaryTokens ?? 192;
  }

  async summariseChat(
    chatId: string,
    engine?: ChatEngine
  ): Promise<SummaryRecord | null> {
    if (this.inFlightChats.has(chatId)) {
      return this.repo.getSummary(chatId);
    }

    this.inFlightChats.add(chatId);
    try {
      const [allMessages, existingSummary] = await Promise.all([
        this.repo.listMessages(chatId),
        this.repo.getSummary(chatId),
      ]);

      if (allMessages.length <= this.keepRecentTurns) {
        return existingSummary;
      }

      const startIdx = existingSummary?.coveredUntilMessageId
        ? Math.max(
            0,
            allMessages.findIndex((m) => m.id === existingSummary.coveredUntilMessageId) + 1
          )
        : 0;
      const endExclusive = allMessages.length - this.keepRecentTurns;

      if (endExclusive <= startIdx) {
        return existingSummary;
      }

      const slice = allMessages.slice(startIdx, endExclusive);
      const lastCovered = slice[slice.length - 1];
      if (!lastCovered) {
        return existingSummary;
      }

      let summaryText = '';
      if (engine) {
        try {
          const transcript = slice
            .map((m) => `${m.role.toUpperCase()}: ${m.content.trim()}`)
            .join('\n');
          const prompt = [
            existingSummary?.summaryText
              ? `Existing summary:\n${existingSummary.summaryText}`
              : null,
            `New conversation turns to fold into the summary:\n${transcript}`,
            'Produce a concise factual bullet summary preserving key user goals, decisions, constraints, and code/math details. Keep under 120 words.',
          ]
            .filter(Boolean)
            .join('\n\n');

          let generated = '';
          for await (const tok of engine.generate({
            messages: [
              {
                role: 'system',
                content:
                  'You summarize conversation history compactly and accurately without extra preamble.',
              },
              { role: 'user', content: prompt },
            ],
            maxTokens: this.maxSummaryTokens,
            temperature: 0.2,
            enableThinking: false,
          })) {
            if (tok.text) generated += tok.text;
          }
          summaryText = generated.trim();
        } catch {
          summaryText = '';
        }
      }

      if (!summaryText) {
        summaryText = buildDeterministicSummary(existingSummary?.summaryText, slice);
      }

      const record: SummaryRecord = {
        chatId,
        summaryText,
        coveredUntilMessageId: lastCovered.id,
        tokenCount: estimateTextTokens(summaryText),
        updatedAt: Date.now(),
      };

      await this.repo.saveSummary(record);
      return record;
    } finally {
      this.inFlightChats.delete(chatId);
    }
  }
}
