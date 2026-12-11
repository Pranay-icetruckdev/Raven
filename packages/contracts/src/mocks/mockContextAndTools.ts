import type {
  ChatEngine,
  ChatMessageInput,
  ChatRepository,
  ContextAssembleInput,
  ContextManager,
  PromptBundle,
  RetrievedChunk,
  Retriever,
  RetrieverDocument,
  RetrieverQueryOptions,
  ToolCallInput,
  ToolCallResult,
  ToolDescriptor,
  ToolProvider
} from '../index';

export class MockRetriever implements Retriever {
  private readonly docs = new Map<string, RetrieverDocument>();

  async index(docs: RetrieverDocument[]): Promise<void> {
    for (const doc of docs) {
      this.docs.set(doc.id, doc);
    }
  }

  async query(queryText: string, options: RetrieverQueryOptions = {}): Promise<RetrievedChunk[]> {
    const terms = queryText
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 2);
    const topK = options.topK ?? 6;

    const scored: RetrievedChunk[] = [];
    for (const doc of this.docs.values()) {
      if (options.chatId && doc.chatId && doc.chatId !== options.chatId) continue;
      if (options.fileIds && doc.fileId && !options.fileIds.includes(doc.fileId)) continue;

      const lower = doc.text.toLowerCase();
      const hits = terms.filter((term) => lower.includes(term)).length;
      if (hits > 0 || terms.length === 0) {
        scored.push({
          id: doc.id,
          sourceType: doc.sourceType,
          sourceId: doc.sourceId,
          text: doc.text,
          score: terms.length === 0 ? 0.5 : hits / terms.length,
          createdAt: doc.createdAt
        });
      }
    }

    return scored.sort((a, b) => b.score - a.score).slice(0, topK);
  }

  async deleteBySource(sourceType: 'message' | 'file_chunk', sourceId: string): Promise<void> {
    for (const [id, doc] of this.docs.entries()) {
      if (doc.sourceType === sourceType && doc.sourceId === sourceId) {
        this.docs.delete(id);
      }
    }
  }
}

export class MockContextManager implements ContextManager {
  constructor(
    private readonly repo: ChatRepository,
    private readonly retriever: Retriever
  ) {}

  async assemble(input: ContextAssembleInput, engine: ChatEngine): Promise<PromptBundle> {
    const reserve = input.outputReserveTokens ?? 512;
    const budget = Math.max(256, engine.capabilities.maxCtx - reserve);
    const memory = (await this.repo.listMemoryItems()).filter((m) => m.enabled);
    const summary = await this.repo.getSummary(input.chatId);
    const history = await this.repo.listMessages(input.chatId);

    const messages: ChatMessageInput[] = [{ role: 'system', content: input.systemPrompt }];

    if (memory.length > 0) {
      messages.push({
        role: 'system',
        content: `Pinned memory:\n${memory.map((m) => `- ${m.content}`).join('\n')}`
      });
    }

    if (summary) {
      messages.push({
        role: 'system',
        content: `Earlier conversation summary:\n${summary.summaryText}`
      });
    }

    const shouldRetrieve = Boolean(input.isTopicShift || (input.attachedFileIds?.length ?? 0) > 0);
    const retrievedChunks = shouldRetrieve
      ? await this.retriever.query(input.userMessage, {
          chatId: input.chatId,
          fileIds: input.attachedFileIds,
          topK: 4
        })
      : [];

    if (retrievedChunks.length > 0) {
      messages.push({
        role: 'system',
        content: `Relevant context:\n${retrievedChunks.map((c) => c.text).join('\n---\n')}`
      });
    }

    for (const msg of history.slice(-6)) {
      messages.push({ role: msg.role, content: msg.content });
    }

    messages.push({
      role: 'user',
      content: input.userMessage,
      images: input.images
    });

    const usedTokens = await engine.tokenize(messages.map((m) => m.content).join('\n'));
    return {
      messages,
      usedTokens,
      budgetTokens: budget,
      retrievedChunks,
      shouldScheduleSummarisation: usedTokens > budget * 0.7
    };
  }
}

export class MockToolProvider implements ToolProvider {
  readonly providerId = 'mock-native-tools';

  async list(): Promise<ToolDescriptor[]> {
    return [
      {
        providerId: this.providerId,
        name: 'current_datetime',
        description: 'Return the current local ISO timestamp.',
        risk: 'read',
        parametersSchema: { type: 'object', properties: {} }
      }
    ];
  }

  async call(input: ToolCallInput): Promise<ToolCallResult> {
    if (input.name === 'current_datetime') {
      return {
        name: input.name,
        ok: true,
        outputText: new Date().toISOString(),
        isUntrusted: true
      };
    }

    return {
      name: input.name,
      ok: false,
      outputText: '',
      isUntrusted: true,
      errorMessage: `Unknown mock tool: ${input.name}`
    };
  }
}
