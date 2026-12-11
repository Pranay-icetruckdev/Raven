import {
  GEMINI_FREE_TIER_MODELS,
  GROQ_FREE_TIER_DEFAULT_MODELS
} from '../index';
import {
  MOCK_CATALOG,
  MOCK_DEVICE_PROFILES,
  MockChatEngine,
  MockChatRepository,
  MockContextManager,
  MockDeviceProfiler,
  MockDownloadManager,
  MockRecommender,
  MockRetriever,
  MockToolProvider
} from '../mocks';

describe('@raven/contracts mocks', () => {
  it('streams tokens from MockChatEngine and supports stop()', async () => {
    const engine = new MockChatEngine({ kind: 'local', delayMsPerToken: 0 });
    const tokens: string[] = [];

    for await (const chunk of engine.generate({
      messages: [{ role: 'user', content: 'Explain KV cache in 1 sentence.' }]
    })) {
      if (chunk.text) tokens.push(chunk.text);
    }

    expect(tokens.join('')).toContain('On-device mock');

    const cancellable = new MockChatEngine({
      kind: 'remote',
      provider: 'gemini',
      delayMsPerToken: 5,
      cannedReply: 'one two three four five six seven eight'
    });
    const received: string[] = [];
    for await (const chunk of cancellable.generate({
      messages: [{ role: 'user', content: 'stop test' }]
    })) {
      if (chunk.text) received.push(chunk.text);
      if (received.length >= 2) cancellable.stop();
    }
    expect(received.length).toBeLessThan(8);
  });

  it('recommends only safe models for 4 GB devices and enforces vision requirement', async () => {
    const profiler = new MockDeviceProfiler(MOCK_DEVICE_PROFILES.low4Gb);
    const profile = await profiler.getProfile();
    const recommender = new MockRecommender();

    const chatRecs = recommender.recommend(profile, ['chatting'], true);
    expect(chatRecs.length).toBeGreaterThan(0);
    const budget = recommender.computeMemoryBudgetBytes(profile);
    for (const rec of chatRecs) {
      expect(rec.estimatedMemoryBytes).toBeLessThanOrEqual(budget);
      expect(rec.recommendedCtx).toBe(2048);
    }

    // 4 GB phone has ~1.8 GB budget, so Gemma 4 E2B (~1.55 GB + 320 MB mmproj + KV + overhead) should not fit
    const vision4Gb = recommender.recommend(profile, ['images'], false);
    expect(vision4Gb).toEqual([]);

    const mid6Gb = await new MockDeviceProfiler(MOCK_DEVICE_PROFILES.mid6Gb).getProfile();
    const vision6Gb = recommender.recommend(mid6Gb, ['images'], false);
    expect(vision6Gb.some((r) => r.entry.tags.includes('vision'))).toBe(true);
  });

  it('enforces download preflight storage and license gates', async () => {
    const tinyStorageMgr = new MockDownloadManager(100 * 1024 * 1024);
    const model = MOCK_CATALOG[0]!;
    const blocked = await tinyStorageMgr.preflight(model);
    expect(blocked.ok).toBe(false);
    expect(blocked.blockingReason).toBe('insufficient_storage');

    const ampleMgr = new MockDownloadManager(20 * 1024 * 1024 * 1024);
    const llama = MOCK_CATALOG.find((m) => m.license.requiresAcceptance)!;
    const needsLicense = await ampleMgr.preflight(llama, { acceptedLicense: false });
    expect(needsLicense.ok).toBe(false);
    expect(needsLicense.blockingReason).toBe('missing_license_acceptance');

    const okCheck = await ampleMgr.preflight(llama, {
      acceptedLicense: true,
      allowMobileData: false
    });
    expect(okCheck.ok).toBe(true);
    expect(okCheck.warnings).toContain('mobile_data_over_200mb');
  });

  it('assembles prompt layers with pinned memory, summary, and retrieved context', async () => {
    const repo = new MockChatRepository();
    const retriever = new MockRetriever();
    const contextMgr = new MockContextManager(repo, retriever);
    const engine = new MockChatEngine({ kind: 'local', delayMsPerToken: 0 });

    const chat = await repo.createChat('Test chat');
    await repo.upsertMemoryItem({ id: 'mem_1', content: 'User prefers concise TypeScript examples', enabled: true });
    await repo.saveSummary({
      chatId: chat.id,
      summaryText: 'Discussed Raven architecture.',
      coveredUntilMessageId: 'msg_0',
      tokenCount: 12,
      updatedAt: Date.now()
    });
    await retriever.index([
      {
        id: 'chunk_1',
        sourceType: 'file_chunk',
        sourceId: 'file_1',
        fileId: 'file_1',
        text: 'Raven uses llama.rn for local GGUF inference on Android.',
        createdAt: Date.now()
      }
    ]);

    const bundle = await contextMgr.assemble(
      {
        chatId: chat.id,
        systemPrompt: 'You are Raven.',
        userMessage: 'How does Raven run llama.rn?',
        attachedFileIds: ['file_1'],
        isTopicShift: true
      },
      engine
    );

    expect(bundle.messages[0]?.content).toBe('You are Raven.');
    expect(bundle.messages[1]?.content).toContain('User prefers concise TypeScript examples');
    expect(bundle.retrievedChunks).toHaveLength(1);
    expect(bundle.usedTokens).toBeGreaterThan(0);
    expect(bundle.budgetTokens).toBeGreaterThan(0);
  });

  it('exposes untrusted tool output and remote provider presets', async () => {
    const tools = new MockToolProvider();
    const list = await tools.list();
    expect(list.some((t) => t.name === 'current_datetime')).toBe(true);
    const res = await tools.call({ name: 'current_datetime', arguments: {} });
    expect(res.ok).toBe(true);
    expect(res.isUntrusted).toBe(true);

    expect(GEMINI_FREE_TIER_MODELS.map((m) => m.id)).toContain('gemini-4-hydrogen');
    expect(GROQ_FREE_TIER_DEFAULT_MODELS.map((m) => m.id)).toContain('llama-3.1-8b-instant');
  });
});
