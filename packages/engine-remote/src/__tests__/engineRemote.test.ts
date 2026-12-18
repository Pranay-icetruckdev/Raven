import {
  createRemoteEngine,
  GeminiEngine,
  GroqEngine,
  RemoteEngineError,
  validateRemoteApiKey,
} from '../index';

function createSseStreamResponse(
  chunks: string[],
  init: { status?: number; noBodyStream?: boolean } = {}
): Response {
  const status = init.status ?? 200;
  if (init.noBodyStream) {
    const joined = chunks.join('');
    return {
      ok: status >= 200 && status < 300,
      status,
      body: null,
      text: async () => joined,
    } as unknown as Response;
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(encoder.encode(c));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('@raven/engine-remote — GeminiEngine & GroqEngine (M6)', () => {
  it('streams Gemini SSE reasoning + text, systemInstruction, thinkingConfig, and multimodal images', async () => {
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return createSseStreamResponse([
        `data: ${JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Analyzing character...', thought: true }] } }],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'This character is Raven.' }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: 42, candidatesTokenCount: 8, thoughtsTokenCount: 5 },
        })}\n\n`,
      ]);
    };

    const engine = new GeminiEngine({
      apiKey: 'AIza-test-key',
      modelId: 'gemini-3.8-flash',
      fetchFn: mockFetch,
    });

    expect(engine.capabilities.vision).toBe(true);
    expect(engine.capabilities.tools).toBe(true);

    const events = [];
    for await (const tok of engine.generate({
      enableThinking: true,
      thinkingBudgetTokens: 256,
      maxTokens: 1024,
      messages: [
        { role: 'system', content: 'You are Raven.' },
        {
          role: 'user',
          content: 'Identify this character',
          images: [{ uri: 'file:///a.jpg', mimeType: 'image/jpeg', base64: 'AQID' }],
        },
      ],
    })) {
      events.push(tok);
    }

    expect(capturedUrl).toContain('gemini-3.8-flash:streamGenerateContent?alt=sse');
    expect(capturedHeaders['x-goog-api-key']).toBe('AIza-test-key');
    expect(capturedBody.systemInstruction).toEqual({ parts: [{ text: 'You are Raven.' }] });
    expect((capturedBody.generationConfig as { thinkingConfig?: unknown }).thinkingConfig).toEqual({
      includeThoughts: true,
      thinkingBudget: 256,
    });

    const userContents = (capturedBody.contents as Array<{ parts: unknown[] }>)[0]!;
    expect(userContents.parts[0]).toEqual({
      inlineData: { mimeType: 'image/jpeg', data: 'AQID' },
    });

    expect(events[0]?.reasoningText).toBe('Analyzing character...');
    expect(events[1]?.text).toBe('This character is Raven.');
    expect(events[2]?.done).toBe(true);
    expect(events[2]?.finishReason).toBe('stop');
    expect(events[2]?.usage).toEqual({ promptTokens: 42, completionTokens: 13 });
  });

  it('streams Groq SSE tokens, handles inline <think> tags, and routes image_url only for vision models', async () => {
    const requests: Array<{ url: string; body: Record<string, unknown> }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      requests.push({ url: String(input), body: parsed });
      return createSseStreamResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: '<think>step 1</think>Answer: 42' } }] })}\n\n`,
        `data: ${JSON.stringify({
          choices: [{ delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 18, completion_tokens: 9 },
        })}\n\n`,
        'data: [DONE]\n\n',
      ]);
    };

    const visionGroq = new GroqEngine({
      apiKey: 'gsk_test_123',
      modelId: 'qwen/qwen3.8-27b',
      fetchFn: mockFetch,
    });
    expect(visionGroq.capabilities.vision).toBe(true);

    let fullText = '';
    let fullReasoning = '';
    for await (const tok of visionGroq.generate({
      messages: [
        {
          role: 'user',
          content: 'Inspect',
          images: [{ uri: 'file:///b.jpg', mimeType: 'image/jpeg', base64: 'AAAA' }],
        },
      ],
    })) {
      fullText += tok.text;
      if (tok.reasoningText) fullReasoning += tok.reasoningText;
    }

    expect(fullReasoning).toBe('step 1');
    expect(fullText).toBe('Answer: 42');
    const sentVisionContent = (requests[0]!.body.messages as Array<{ content: unknown[] }>)[0]!.content;
    expect(Array.isArray(sentVisionContent)).toBe(true);
    expect(sentVisionContent[0]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/jpeg;base64,AAAA' },
    });

    const textGroq = createRemoteEngine({
      provider: 'groq',
      apiKey: 'gsk_test_123',
      modelId: 'llama-3.1-8b-instant',
      fetchFn: mockFetch,
    });
    expect(textGroq.capabilities.vision).toBe(false);
    const textOnlyChunks = [];
    for await (const tok of textGroq.generate({
      messages: [
        {
          role: 'user',
          content: 'Text only',
          images: [{ uri: 'file:///b.jpg', mimeType: 'image/jpeg', base64: 'AAAA' }],
        },
      ],
    })) {
      textOnlyChunks.push(tok);
    }
    expect(textOnlyChunks.length).toBeGreaterThan(0);
    expect((requests[1]!.body.messages as Array<{ content: unknown }>)[0]!.content).toBe('Text only');
  });

  it('handles React Native Android responses where response.body is null using text() SSE fallback', async () => {
    const mockFetch: typeof fetch = async () =>
      createSseStreamResponse(
        [
          'data: {"choices":[{"delta":{"content":"Android "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"Fallback"},"finish_reason":"stop"}]}\n\n',
          'data: [DONE]\n\n',
        ],
        { noBodyStream: true }
      );

    const engine = new GroqEngine({
      apiKey: 'gsk_rn',
      modelId: 'llama-3.1-8b-instant',
      fetchFn: mockFetch,
    });

    let acc = '';
    let finished = false;
    for await (const tok of engine.generate({ messages: [{ role: 'user', content: 'Hi' }] })) {
      acc += tok.text;
      if (tok.done) finished = true;
    }

    expect(acc).toBe('Android Fallback');
    expect(finished).toBe(true);
  });

  it('cancels active remote generation via stop() cleanly without throwing', async () => {
    const mockFetch: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          },
          { once: true }
        );
      });

    const engine = new GeminiEngine({
      apiKey: 'AIza-abort',
      fetchFn: mockFetch,
    });

    const iter = engine.generate({ messages: [{ role: 'user', content: 'Long prompt' }] });
    setTimeout(() => engine.stop(), 10);
    const results = [];
    for await (const tok of iter) {
      results.push(tok);
    }
    expect(results[results.length - 1]?.finishReason).toBe('cancelled');
  });

  it('normalizes missing_api_key, 401 invalid_api_key, and 429 rate_limited errors and validates keys', async () => {
    const emptyEngine = createRemoteEngine({ provider: 'gemini', apiKey: '' });
    await expect(async () => {
      const seen = [];
      for await (const tok of emptyEngine.generate({ messages: [{ role: 'user', content: 'hi' }] })) {
        seen.push(tok);
      }
      return seen;
    }).rejects.toMatchObject({ name: 'RemoteEngineError', code: 'missing_api_key' });

    const rateLimitFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'Quota exceeded for requests per minute' } }), {
        status: 429,
      });

    const limitedGroq = new GroqEngine({ apiKey: 'gsk_x', fetchFn: rateLimitFetch });
    let caught: unknown;
    try {
      const seen = [];
      for await (const tok of limitedGroq.generate({ messages: [{ role: 'user', content: 'hi' }] })) {
        seen.push(tok);
      }
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(RemoteEngineError);
    expect((caught as RemoteEngineError).code).toBe('quota_exceeded');

    const okKey = await validateRemoteApiKey({
      provider: 'gemini',
      apiKey: 'AIza-good',
      fetchFn: async () => new Response(JSON.stringify({ models: [] }), { status: 200 }),
    });
    expect(okKey).toEqual({ ok: true });

    const badKey = await validateRemoteApiKey({
      provider: 'groq',
      apiKey: 'gsk_bad',
      fetchFn: async () =>
        new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 }),
    });
    expect(badKey.ok).toBe(false);
    expect(badKey.error).toMatch(/401/);
  });
});
