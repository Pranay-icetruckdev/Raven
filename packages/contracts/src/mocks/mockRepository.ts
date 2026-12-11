import type {
  AppSettings,
  BenchmarkResult,
  ChatRepository,
  ChatThread,
  InstalledModel,
  MemoryItem,
  StoredMessage,
  SummaryRecord
} from '../index';

export class MockChatRepository implements ChatRepository {
  private seq = 1;
  private readonly chats = new Map<string, ChatThread>();
  private readonly messages = new Map<string, StoredMessage[]>();
  private readonly summaries = new Map<string, SummaryRecord>();
  private readonly memoryItems = new Map<string, MemoryItem>();
  private readonly installedModels = new Map<string, InstalledModel>();
  private readonly benchmarks: BenchmarkResult[] = [];
  private settings: AppSettings = {
    selectedIntents: ['chatting'],
    prefersSpeed: true,
    onboardingCompleted: false,
    isGuest: true
  };

  private nextId(prefix: string): string {
    const n = this.seq++;
    return `${prefix}_${n}`;
  }

  async listChats(): Promise<ChatThread[]> {
    return [...this.chats.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getChat(chatId: string): Promise<ChatThread | null> {
    return this.chats.get(chatId) ?? null;
  }

  async createChat(title: string, activeModelId?: string): Promise<ChatThread> {
    const now = Date.now();
    const thread: ChatThread = {
      id: this.nextId('chat'),
      title,
      activeModelId,
      createdAt: now,
      updatedAt: now
    };
    this.chats.set(thread.id, thread);
    this.messages.set(thread.id, []);
    return thread;
  }

  async updateChatTitle(chatId: string, title: string): Promise<void> {
    const chat = this.chats.get(chatId);
    if (!chat) return;
    this.chats.set(chatId, { ...chat, title, updatedAt: Date.now() });
  }

  async deleteChat(chatId: string): Promise<void> {
    this.chats.delete(chatId);
    this.messages.delete(chatId);
    this.summaries.delete(chatId);
  }

  async listMessages(chatId: string, limit?: number): Promise<StoredMessage[]> {
    const items = this.messages.get(chatId) ?? [];
    if (limit === undefined) return [...items];
    return items.slice(-limit);
  }

  async appendMessage(
    message: Omit<StoredMessage, 'id' | 'createdAt'>
  ): Promise<StoredMessage> {
    const now = Date.now();
    const stored: StoredMessage = {
      ...message,
      id: this.nextId('msg'),
      createdAt: now
    };
    const list = this.messages.get(message.chatId) ?? [];
    list.push(stored);
    this.messages.set(message.chatId, list);

    const chat = this.chats.get(message.chatId);
    if (chat) {
      this.chats.set(message.chatId, { ...chat, updatedAt: now });
    }
    return stored;
  }

  async getSummary(chatId: string): Promise<SummaryRecord | null> {
    return this.summaries.get(chatId) ?? null;
  }

  async saveSummary(summary: SummaryRecord): Promise<void> {
    this.summaries.set(summary.chatId, summary);
  }

  async listMemoryItems(): Promise<MemoryItem[]> {
    return [...this.memoryItems.values()];
  }

  async upsertMemoryItem(
    item: Omit<MemoryItem, 'createdAt' | 'updatedAt'>
  ): Promise<MemoryItem> {
    const now = Date.now();
    const existing = this.memoryItems.get(item.id);
    const saved: MemoryItem = {
      ...item,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    this.memoryItems.set(saved.id, saved);
    return saved;
  }

  async deleteMemoryItem(id: string): Promise<void> {
    this.memoryItems.delete(id);
  }

  async listInstalledModels(): Promise<InstalledModel[]> {
    return [...this.installedModels.values()];
  }

  async saveInstalledModel(model: InstalledModel): Promise<void> {
    this.installedModels.set(model.id, model);
  }

  async markModelUsed(modelId: string, usedAt: number = Date.now()): Promise<void> {
    const existing = this.installedModels.get(modelId);
    if (!existing) return;
    this.installedModels.set(modelId, { ...existing, lastUsedAt: usedAt });
  }

  async deleteInstalledModel(modelId: string): Promise<void> {
    this.installedModels.delete(modelId);
  }

  async listBenchmarks(modelId?: string): Promise<BenchmarkResult[]> {
    if (!modelId) return [...this.benchmarks];
    return this.benchmarks.filter((b) => b.modelId === modelId);
  }

  async saveBenchmark(result: BenchmarkResult): Promise<void> {
    this.benchmarks.push(result);
  }

  async getSettings(): Promise<AppSettings> {
    return { ...this.settings, selectedIntents: [...this.settings.selectedIntents] };
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.settings = {
      ...this.settings,
      ...patch,
      selectedIntents: patch.selectedIntents
        ? [...patch.selectedIntents]
        : [...this.settings.selectedIntents]
    };
    return this.getSettings();
  }
}
