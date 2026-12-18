function extractPayloadsFromBuffer(
  buffer: string,
  flushAll: boolean
): { events: string[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = flushAll ? '' : (blocks.pop() ?? '');
  const events: string[] = [];

  for (const block of blocks) {
    const lines = block.split('\n');
    const dataLines: string[] = [];
    for (const line of lines) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length > 0) {
      events.push(dataLines.join('\n'));
    }
  }

  return { events, rest };
}

export async function* iterateSseEvents(
  response: Response,
  signal?: AbortSignal
): AsyncGenerator<string> {
  const body = response.body;
  if (!body || typeof body.getReader !== 'function') {
    const fullText = await response.text();
    const { events } = extractPayloadsFromBuffer(fullText, true);
    for (const ev of events) {
      if (signal?.aborted) return;
      if (ev === '[DONE]') return;
      yield ev;
    }
    return;
  }

  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      if (signal?.aborted) return;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = extractPayloadsFromBuffer(buffer, false);
      buffer = parsed.rest;
      for (const ev of parsed.events) {
        if (ev === '[DONE]') return;
        yield ev;
      }
    }
    buffer += decoder.decode();
    const tail = extractPayloadsFromBuffer(buffer, true);
    for (const ev of tail.events) {
      if (ev === '[DONE]') return;
      yield ev;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Stream already closed or aborted
    }
  }
}
