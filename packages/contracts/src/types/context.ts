import type { ChatEngine, ChatMessageInput, ImageAttachment } from './engine';

export interface MemoryItem {
  id: string;
  content: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SummaryRecord {
  chatId: string;
  summaryText: string;
  coveredUntilMessageId: string;
  tokenCount: number;
  updatedAt: number;
}

export interface RetrieverDocument {
  id: string;
  sourceType: 'message' | 'file_chunk';
  sourceId: string;
  chatId?: string;
  fileId?: string;
  text: string;
  createdAt: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface RetrievedChunk {
  id: string;
  sourceType: 'message' | 'file_chunk';
  sourceId: string;
  text: string;
  score: number;
  createdAt: number;
  label?: string;
}

export interface RetrieverQueryOptions {
  chatId?: string;
  fileIds?: string[];
  topK?: number;
  maxTokens?: number;
  recencyWeight?: number;
}

export interface Retriever {
  index(docs: RetrieverDocument[]): Promise<void>;
  query(queryText: string, options?: RetrieverQueryOptions): Promise<RetrievedChunk[]>;
  deleteBySource(sourceType: 'message' | 'file_chunk', sourceId: string): Promise<void>;
}

export interface ContextAssembleInput {
  chatId: string;
  systemPrompt: string;
  userMessage: string;
  images?: ImageAttachment[];
  attachedFileIds?: string[];
  isTopicShift?: boolean;
  outputReserveTokens?: number;
}

export interface PromptBundle {
  messages: ChatMessageInput[];
  usedTokens: number;
  budgetTokens: number;
  retrievedChunks: RetrievedChunk[];
  shouldScheduleSummarisation: boolean;
}

export interface ContextManager {
  assemble(input: ContextAssembleInput, engine: ChatEngine): Promise<PromptBundle>;
}
