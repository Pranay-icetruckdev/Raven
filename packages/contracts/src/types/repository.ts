import type { UseCaseIntent } from './common';
import type { MessageBadge } from './common';
import type { BenchmarkResult, InstalledModel } from './catalog';
import type { ChatRole, ImageAttachment } from './engine';
import type { MemoryItem, SummaryRecord } from './context';

export interface ChatThread {
  id: string;
  title: string;
  activeModelId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface StoredMessage {
  id: string;
  chatId: string;
  role: ChatRole;
  content: string;
  reasoningContent?: string;
  thoughtDurationMs?: number;
  tokensPerSec?: number;
  completionTokens?: number;
  retrievalNote?: string;
  images?: ImageAttachment[];
  badge?: MessageBadge;
  retrievedSourceIds?: string[];
  tokenCount?: number;
  createdAt: number;
}

export interface AppSettings {
  selectedIntents: UseCaseIntent[];
  prefersSpeed: boolean;
  onboardingCompleted: boolean;
  activeLocalModelId?: string;
  activeRemoteProvider?: 'gemini' | 'groq';
  activeRemoteModelId?: string;
  isGuest: boolean;
}

export interface ChatRepository {
  // Chats
  listChats(): Promise<ChatThread[]>;
  getChat(chatId: string): Promise<ChatThread | null>;
  createChat(title: string, activeModelId?: string): Promise<ChatThread>;
  updateChatTitle(chatId: string, title: string): Promise<void>;
  deleteChat(chatId: string): Promise<void>;

  // Messages
  listMessages(chatId: string, limit?: number): Promise<StoredMessage[]>;
  appendMessage(message: Omit<StoredMessage, 'id' | 'createdAt'>): Promise<StoredMessage>;

  // Summaries & Pinned Memory
  getSummary(chatId: string): Promise<SummaryRecord | null>;
  saveSummary(summary: SummaryRecord): Promise<void>;
  listMemoryItems(): Promise<MemoryItem[]>;
  upsertMemoryItem(item: Omit<MemoryItem, 'createdAt' | 'updatedAt'>): Promise<MemoryItem>;
  deleteMemoryItem(id: string): Promise<void>;

  // Installed Models & Benchmarks
  listInstalledModels(): Promise<InstalledModel[]>;
  saveInstalledModel(model: InstalledModel): Promise<void>;
  markModelUsed(modelId: string, usedAt?: number): Promise<void>;
  deleteInstalledModel(modelId: string): Promise<void>;
  listBenchmarks(modelId?: string): Promise<BenchmarkResult[]>;
  saveBenchmark(result: BenchmarkResult): Promise<void>;

  // Settings
  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
}
