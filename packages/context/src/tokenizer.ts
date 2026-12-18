import type { ChatEngine, ChatMessageInput } from '@raven/contracts';

const MESSAGE_OVERHEAD_TOKENS = 4;

/**
 * Fast, synchronous token heuristic calibrated for English prose + code + math.
 */
export function estimateTextTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 3.6));
}

export async function measureTextTokens(
  text: string,
  engine?: Pick<ChatEngine, 'tokenize'>
): Promise<number> {
  if (!text.trim()) return 0;
  if (!engine) return estimateTextTokens(text);
  try {
    const count = await engine.tokenize(text);
    return Number.isFinite(count) && count > 0 ? count : estimateTextTokens(text);
  } catch {
    return estimateTextTokens(text);
  }
}

export async function measureMessageTokens(
  message: Pick<ChatMessageInput, 'content' | 'images'>,
  engine?: Pick<ChatEngine, 'tokenize'>
): Promise<number> {
  const textTokens = await measureTextTokens(message.content, engine);
  const imageTokens = (message.images?.length ?? 0) * 160;
  return MESSAGE_OVERHEAD_TOKENS + textTokens + imageTokens;
}
