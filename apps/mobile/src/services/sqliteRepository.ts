import type {
  AppSettings,
  BenchmarkResult,
  ChatMessageInput,
  ChatRepository,
  ChatThread,
  ImageAttachment,
  InstalledModel,
  MemoryItem,
  MessageBadge,
  RetrieverDocument,
  StoredMessage,
  SummaryRecord,
} from '@raven/contracts';
import type { FileParseStatus, StoredFileChunk, StoredFileRecord } from '@raven/files';

export type SqlBindParam = string | number | null;

export interface SqliteExecutor {
  execAsync(source: string): Promise<void>;
  runAsync(
    source: string,
    params?: SqlBindParam[]
  ): Promise<{ changes: number; lastInsertRowId?: number }>;
  getAllAsync<T>(source: string, params?: SqlBindParam[]): Promise<T[]>;
  getFirstAsync<T>(source: string, params?: SqlBindParam[]): Promise<T | null>;
}

export async function createExpoSqliteExecutor(
  dbName = 'raven.db'
): Promise<SqliteExecutor> {
  const sqlite = await import('expo-sqlite');
  const db = await sqlite.openDatabaseAsync(dbName);
  return {
    execAsync: (source) => db.execAsync(source),
    runAsync: (source, params = []) => db.runAsync(source, ...params),
    getAllAsync: <T>(source: string, params: SqlBindParam[] = []) =>
      db.getAllAsync<T>(source, ...params),
    getFirstAsync: <T>(source: string, params: SqlBindParam[] = []) =>
      db.getFirstAsync<T>(source, ...params),
  };
}

const DEFAULT_SETTINGS: AppSettings = {
  selectedIntents: ['chatting', 'coding', 'study'],
  prefersSpeed: true,
  onboardingCompleted: false,
  isGuest: true,
};

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  active_model_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  reasoning_content TEXT,
  thought_duration_ms INTEGER,
  tokens_per_sec REAL,
  completion_tokens INTEGER,
  retrieval_note TEXT,
  images_json TEXT,
  badge_json TEXT,
  retrieved_source_ids_json TEXT,
  token_count INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_messages_chat_created
  ON messages(chat_id, created_at);

CREATE TABLE IF NOT EXISTS summaries (
  chat_id TEXT PRIMARY KEY,
  summary_text TEXT NOT NULL,
  covered_until_message_id TEXT NOT NULL,
  token_count INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS memory_items (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS installed_models (
  id TEXT PRIMARY KEY,
  catalog_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  mmproj_path TEXT,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  installed_at INTEGER NOT NULL,
  last_used_at INTEGER,
  is_broken INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS benchmarks (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL,
  device_soc_model TEXT,
  total_ram_bytes INTEGER NOT NULL,
  n_ctx INTEGER NOT NULL,
  prompt_tokens_per_sec REAL NOT NULL,
  decode_tokens_per_sec REAL NOT NULL,
  peak_ram_bytes INTEGER NOT NULL,
  thermal_status TEXT NOT NULL,
  measured_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_benchmarks_model
  ON benchmarks(model_id, measured_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  chat_id TEXT,
  name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL,
  chunk_count INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS file_chunks (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL,
  chat_id TEXT,
  label TEXT,
  chunk_index INTEGER NOT NULL,
  text TEXT NOT NULL,
  token_count INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_file_chunks_file
  ON file_chunks(file_id, chunk_index);
`;

function safeParseJson<T>(raw: string | null | undefined): T | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

interface ChatRow {
  id: string;
  title: string;
  active_model_id: string | null;
  created_at: number;
  updated_at: number;
}

interface MessageRow {
  id: string;
  chat_id: string;
  role: ChatMessageInput['role'];
  content: string;
  reasoning_content: string | null;
  thought_duration_ms: number | null;
  tokens_per_sec: number | null;
  completion_tokens: number | null;
  retrieval_note: string | null;
  images_json: string | null;
  badge_json: string | null;
  retrieved_source_ids_json: string | null;
  token_count: number | null;
  created_at: number;
}

interface SummaryRow {
  chat_id: string;
  summary_text: string;
  covered_until_message_id: string;
  token_count: number;
  updated_at: number;
}

interface MemoryRow {
  id: string;
  content: string;
  enabled: number;
  created_at: number;
  updated_at: number;
}

interface InstalledModelRow {
  id: string;
  catalog_id: string;
  display_name: string;
  file_path: string;
  mmproj_path: string | null;
  sha256: string;
  size_bytes: number;
  installed_at: number;
  last_used_at: number | null;
  is_broken: number;
}

interface BenchmarkRow {
  id: string;
  model_id: string;
  device_soc_model: string | null;
  total_ram_bytes: number;
  n_ctx: number;
  prompt_tokens_per_sec: number;
  decode_tokens_per_sec: number;
  peak_ram_bytes: number;
  thermal_status: string;
  measured_at: number;
}

interface FileRow {
  id: string;
  chat_id: string | null;
  name: string;
  mime_type: string | null;
  size_bytes: number;
  status: FileParseStatus;
  chunk_count: number;
  created_at: number;
}

interface FileChunkRow {
  id: string;
  file_id: string;
  chat_id: string | null;
  label: string | null;
  chunk_index: number;
  text: string;
  token_count: number;
  created_at: number;
}

export const LATEST_SCHEMA_VERSION = 5;

export async function migrateDatabase(exec: SqliteExecutor): Promise<number> {
  const existingVerRow = await exec.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const prevVersion = existingVerRow?.user_version ?? 0;

  await exec.execAsync(SCHEMA_SQL);
  const modelCols = await exec.getAllAsync<{ name: string }>(
    'PRAGMA table_info(installed_models)'
  );
  const modelColNames = new Set(modelCols.map((c) => c.name));
  if (!modelColNames.has('display_name')) {
    await exec.execAsync(
      "ALTER TABLE installed_models ADD COLUMN display_name TEXT NOT NULL DEFAULT ''"
    );
  }
  if (!modelColNames.has('is_broken')) {
    await exec.execAsync(
      'ALTER TABLE installed_models ADD COLUMN is_broken INTEGER NOT NULL DEFAULT 0'
    );
  }

  // v4: persist reasoning trace, thought duration, tok/s, completion count, and retrieval notes
  const msgCols = await exec.getAllAsync<{ name: string }>('PRAGMA table_info(messages)');
  const msgColNames = new Set(msgCols.map((c) => c.name));
  if (msgColNames.size > 0) {
    if (!msgColNames.has('reasoning_content')) {
      await exec.execAsync('ALTER TABLE messages ADD COLUMN reasoning_content TEXT');
    }
    if (!msgColNames.has('thought_duration_ms')) {
      await exec.execAsync('ALTER TABLE messages ADD COLUMN thought_duration_ms INTEGER');
    }
    if (!msgColNames.has('tokens_per_sec')) {
      await exec.execAsync('ALTER TABLE messages ADD COLUMN tokens_per_sec REAL');
    }
    if (!msgColNames.has('completion_tokens')) {
      await exec.execAsync('ALTER TABLE messages ADD COLUMN completion_tokens INTEGER');
    }
    if (!msgColNames.has('retrieval_note')) {
      await exec.execAsync('ALTER TABLE messages ADD COLUMN retrieval_note TEXT');
    }
  }

  // v3: remove legacy pre-seeded demo memory items that conflicted with user prompts,
  // while leaving any user-created pinned memories untouched.
  if (prevVersion < 3) {
    await exec.runAsync(
      `DELETE FROM memory_items
       WHERE id IN ('mem_seed_0', 'mem_seed_1', 'mem_seed_2')
         AND content IN ('CS student', 'Answer concisely', 'Prefer TypeScript & C++20')`
    );
  }

  await exec.execAsync(`PRAGMA user_version = ${LATEST_SCHEMA_VERSION};`);
  const ver = await exec.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return ver?.user_version ?? LATEST_SCHEMA_VERSION;
}

/**
 * Durable SQLite implementation of `ChatRepository` (M4 Phase A).
 */
export class SqliteChatRepository implements ChatRepository {
  private initPromise: Promise<SqliteExecutor> | null = null;
  private seq = 1;

  constructor(private readonly getExecutor: () => Promise<SqliteExecutor>) {}

  private nextId(prefix: string): string {
    const n = this.seq++;
    return `${prefix}_${Date.now()}_${n}`;
  }

  private async db(): Promise<SqliteExecutor> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const exec = await this.getExecutor();
        await migrateDatabase(exec);
        return exec;
      })();
    }
    return this.initPromise;
  }

  async getSchemaVersion(): Promise<number> {
    const db = await this.db();
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    return row?.user_version ?? 0;
  }

  async listChats(): Promise<ChatThread[]> {
    const db = await this.db();
    const rows = await db.getAllAsync<ChatRow>(
      'SELECT id, title, active_model_id, created_at, updated_at FROM chats ORDER BY updated_at DESC'
    );
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      ...(r.active_model_id ? { activeModelId: r.active_model_id } : {}),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  async getChat(chatId: string): Promise<ChatThread | null> {
    const db = await this.db();
    const row = await db.getFirstAsync<ChatRow>(
      'SELECT id, title, active_model_id, created_at, updated_at FROM chats WHERE id = ?',
      [chatId]
    );
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      ...(row.active_model_id ? { activeModelId: row.active_model_id } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async createChat(title: string, activeModelId?: string): Promise<ChatThread> {
    const db = await this.db();
    const now = Date.now();
    const thread: ChatThread = {
      id: this.nextId('chat'),
      title,
      ...(activeModelId ? { activeModelId } : {}),
      createdAt: now,
      updatedAt: now,
    };
    await db.runAsync(
      'INSERT INTO chats (id, title, active_model_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [thread.id, thread.title, activeModelId ?? null, thread.createdAt, thread.updatedAt]
    );
    return thread;
  }

  async createChatWithId(
    id: string,
    title: string,
    activeModelId?: string
  ): Promise<ChatThread> {
    const db = await this.db();
    const existing = await this.getChat(id);
    if (existing) return existing;
    const now = Date.now();
    const thread: ChatThread = {
      id,
      title,
      ...(activeModelId ? { activeModelId } : {}),
      createdAt: now,
      updatedAt: now,
    };
    await db.runAsync(
      'INSERT INTO chats (id, title, active_model_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [thread.id, thread.title, activeModelId ?? null, thread.createdAt, thread.updatedAt]
    );
    return thread;
  }

  async updateChatTitle(chatId: string, title: string): Promise<void> {
    const db = await this.db();
    await db.runAsync('UPDATE chats SET title = ?, updated_at = ? WHERE id = ?', [
      title,
      Date.now(),
      chatId,
    ]);
  }

  /**
   * Chat deletion rule for attached files (M5):
   * Attached files are scoped to the chat they were imported into (`chat_id`).
   * Deleting a chat removes its chat-scoped `files` and cascades to `file_chunks`,
   * while any unscoped library files (`chat_id IS NULL`) remain intact.
   */
  async deleteChat(chatId: string): Promise<void> {
    const db = await this.db();
    await db.runAsync('DELETE FROM file_chunks WHERE chat_id = ?', [chatId]);
    await db.runAsync('DELETE FROM files WHERE chat_id = ?', [chatId]);
    await db.runAsync('DELETE FROM messages WHERE chat_id = ?', [chatId]);
    await db.runAsync('DELETE FROM summaries WHERE chat_id = ?', [chatId]);
    await db.runAsync('DELETE FROM chats WHERE id = ?', [chatId]);
  }

  async saveFileWithChunks(
    file: StoredFileRecord,
    chunks: RetrieverDocument[]
  ): Promise<void> {
    const db = await this.db();
    await db.runAsync(
      `INSERT INTO files (id, chat_id, name, mime_type, size_bytes, status, chunk_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         chat_id = COALESCE(excluded.chat_id, files.chat_id),
         name = excluded.name,
         mime_type = excluded.mime_type,
         size_bytes = excluded.size_bytes,
         status = excluded.status,
         chunk_count = excluded.chunk_count`,
      [
        file.id,
        file.chatId ?? null,
        file.name,
        file.mimeType ?? null,
        file.sizeBytes,
        file.status,
        chunks.length,
        file.createdAt,
      ]
    );

    // Replace existing chunks deterministically so re-importing the same file never duplicates rows
    await db.runAsync('DELETE FROM file_chunks WHERE file_id = ?', [file.id]);
    for (let i = 0; i < chunks.length; i += 1) {
      const c = chunks[i]!;
      const label =
        typeof c.metadata?.label === 'string'
          ? c.metadata.label
          : typeof c.metadata?.page === 'number'
            ? `Page ${c.metadata.page}`
            : null;
      const tokenCount =
        typeof c.metadata?.tokenCount === 'number'
          ? c.metadata.tokenCount
          : Math.max(1, Math.ceil(c.text.length / 3.6));
      await db.runAsync(
        `INSERT INTO file_chunks (id, file_id, chat_id, label, chunk_index, text, token_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.id, file.id, file.chatId ?? null, label, i, c.text, tokenCount, c.createdAt]
      );
    }
  }

  async listFiles(chatId?: string): Promise<StoredFileRecord[]> {
    const db = await this.db();
    const rows = chatId
      ? await db.getAllAsync<FileRow>(
          `SELECT id, chat_id, name, mime_type, size_bytes, status, chunk_count, created_at
           FROM files WHERE chat_id = ? ORDER BY created_at DESC`,
          [chatId]
        )
      : await db.getAllAsync<FileRow>(
          `SELECT id, chat_id, name, mime_type, size_bytes, status, chunk_count, created_at
           FROM files ORDER BY created_at DESC`
        );
    return rows.map((r) => ({
      id: r.id,
      chatId: r.chat_id ?? undefined,
      name: r.name,
      mimeType: r.mime_type ?? undefined,
      sizeBytes: r.size_bytes,
      status: r.status,
      chunkCount: r.chunk_count,
      createdAt: r.created_at,
    }));
  }

  async listFileChunks(fileId?: string): Promise<StoredFileChunk[]> {
    const db = await this.db();
    const rows = fileId
      ? await db.getAllAsync<FileChunkRow>(
          `SELECT id, file_id, chat_id, label, chunk_index, text, token_count, created_at
           FROM file_chunks WHERE file_id = ? ORDER BY chunk_index ASC`,
          [fileId]
        )
      : await db.getAllAsync<FileChunkRow>(
          `SELECT id, file_id, chat_id, label, chunk_index, text, token_count, created_at
           FROM file_chunks ORDER BY file_id ASC, chunk_index ASC`
        );
    return rows.map((r) => ({
      id: r.id,
      fileId: r.file_id,
      chatId: r.chat_id ?? undefined,
      label: r.label ?? undefined,
      chunkIndex: r.chunk_index,
      text: r.text,
      tokenCount: r.token_count,
      createdAt: r.created_at,
    }));
  }

  async deleteFile(fileId: string): Promise<void> {
    const db = await this.db();
    await db.runAsync('DELETE FROM file_chunks WHERE file_id = ?', [fileId]);
    await db.runAsync('DELETE FROM files WHERE id = ?', [fileId]);
  }

  async listMessages(chatId: string, limit?: number): Promise<StoredMessage[]> {
    const db = await this.db();
    const rows =
      limit !== undefined
        ? (
            await db.getAllAsync<MessageRow>(
              `SELECT id, chat_id, role, content, reasoning_content, thought_duration_ms, tokens_per_sec, completion_tokens, retrieval_note, images_json, badge_json, retrieved_source_ids_json, token_count, created_at
               FROM messages WHERE chat_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
              [chatId, limit]
            )
          ).reverse()
        : await db.getAllAsync<MessageRow>(
            `SELECT id, chat_id, role, content, reasoning_content, thought_duration_ms, tokens_per_sec, completion_tokens, retrieval_note, images_json, badge_json, retrieved_source_ids_json, token_count, created_at
             FROM messages WHERE chat_id = ? ORDER BY created_at ASC, rowid ASC`,
            [chatId]
          );

    return rows.map((r) => ({
      id: r.id,
      chatId: r.chat_id,
      role: r.role,
      content: r.content,
      reasoningContent: r.reasoning_content ?? undefined,
      thoughtDurationMs: r.thought_duration_ms ?? undefined,
      tokensPerSec: r.tokens_per_sec ?? undefined,
      completionTokens: r.completion_tokens ?? undefined,
      retrievalNote: r.retrieval_note ?? undefined,
      images: safeParseJson<ImageAttachment[]>(r.images_json),
      badge: safeParseJson<MessageBadge>(r.badge_json),
      retrievedSourceIds: safeParseJson<string[]>(r.retrieved_source_ids_json),
      tokenCount: r.token_count ?? undefined,
      createdAt: r.created_at,
    }));
  }

  async appendMessage(
    message: Omit<StoredMessage, 'id' | 'createdAt'>
  ): Promise<StoredMessage> {
    const db = await this.db();
    const now = Date.now();
    const id = this.nextId('msg');
    const stored: StoredMessage = {
      ...message,
      id,
      createdAt: now,
    };
    await db.runAsync(
      `INSERT INTO messages (id, chat_id, role, content, reasoning_content, thought_duration_ms, tokens_per_sec, completion_tokens, retrieval_note, images_json, badge_json, retrieved_source_ids_json, token_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        stored.id,
        stored.chatId,
        stored.role,
        stored.content,
        stored.reasoningContent ?? null,
        stored.thoughtDurationMs ?? null,
        stored.tokensPerSec ?? null,
        stored.completionTokens ?? null,
        stored.retrievalNote ?? null,
        stored.images ? JSON.stringify(stored.images) : null,
        stored.badge ? JSON.stringify(stored.badge) : null,
        stored.retrievedSourceIds ? JSON.stringify(stored.retrievedSourceIds) : null,
        stored.tokenCount ?? null,
        stored.createdAt,
      ]
    );
    await db.runAsync('UPDATE chats SET updated_at = ? WHERE id = ?', [now, stored.chatId]);
    return stored;
  }

  async getSummary(chatId: string): Promise<SummaryRecord | null> {
    const db = await this.db();
    const row = await db.getFirstAsync<SummaryRow>(
      `SELECT chat_id, summary_text, covered_until_message_id, token_count, updated_at
       FROM summaries WHERE chat_id = ?`,
      [chatId]
    );
    if (!row) return null;
    return {
      chatId: row.chat_id,
      summaryText: row.summary_text,
      coveredUntilMessageId: row.covered_until_message_id,
      tokenCount: row.token_count,
      updatedAt: row.updated_at,
    };
  }

  async saveSummary(summary: SummaryRecord): Promise<void> {
    const db = await this.db();
    await db.runAsync(
      `INSERT INTO summaries (chat_id, summary_text, covered_until_message_id, token_count, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(chat_id) DO UPDATE SET
         summary_text = excluded.summary_text,
         covered_until_message_id = excluded.covered_until_message_id,
         token_count = excluded.token_count,
         updated_at = excluded.updated_at`,
      [
        summary.chatId,
        summary.summaryText,
        summary.coveredUntilMessageId,
        summary.tokenCount,
        summary.updatedAt,
      ]
    );
  }

  async listMemoryItems(): Promise<MemoryItem[]> {
    const db = await this.db();
    const rows = await db.getAllAsync<MemoryRow>(
      'SELECT id, content, enabled, created_at, updated_at FROM memory_items ORDER BY created_at ASC'
    );
    return rows.map((r) => ({
      id: r.id,
      content: r.content,
      enabled: Boolean(r.enabled),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  async upsertMemoryItem(
    item: Omit<MemoryItem, 'createdAt' | 'updatedAt'>
  ): Promise<MemoryItem> {
    const db = await this.db();
    const now = Date.now();
    const existing = await db.getFirstAsync<MemoryRow>(
      'SELECT id, content, enabled, created_at, updated_at FROM memory_items WHERE id = ?',
      [item.id]
    );
    const createdAt = existing?.created_at ?? now;
    await db.runAsync(
      `INSERT INTO memory_items (id, content, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         content = excluded.content,
         enabled = excluded.enabled,
         updated_at = excluded.updated_at`,
      [item.id, item.content, item.enabled ? 1 : 0, createdAt, now]
    );
    return {
      ...item,
      createdAt,
      updatedAt: now,
    };
  }

  async deleteMemoryItem(id: string): Promise<void> {
    const db = await this.db();
    await db.runAsync('DELETE FROM memory_items WHERE id = ?', [id]);
  }

  async listInstalledModels(): Promise<InstalledModel[]> {
    const db = await this.db();
    const rows = await db.getAllAsync<InstalledModelRow>(
      `SELECT id, catalog_id, display_name, file_path, mmproj_path, sha256, size_bytes, installed_at, last_used_at, is_broken
       FROM installed_models ORDER BY installed_at DESC`
    );
    return rows.map((r) => ({
      id: r.id,
      catalogId: r.catalog_id,
      displayName: r.display_name,
      filePath: r.file_path,
      mmprojPath: r.mmproj_path ?? undefined,
      sha256: r.sha256,
      sizeBytes: r.size_bytes,
      installedAt: r.installed_at,
      lastUsedAt: r.last_used_at ?? undefined,
      isBroken: Boolean(r.is_broken),
    }));
  }

  async saveInstalledModel(model: InstalledModel): Promise<void> {
    const db = await this.db();
    await db.runAsync(
      `INSERT INTO installed_models (id, catalog_id, display_name, file_path, mmproj_path, sha256, size_bytes, installed_at, last_used_at, is_broken)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         catalog_id = excluded.catalog_id,
         display_name = excluded.display_name,
         file_path = excluded.file_path,
         mmproj_path = excluded.mmproj_path,
         sha256 = excluded.sha256,
         size_bytes = excluded.size_bytes,
         last_used_at = excluded.last_used_at,
         is_broken = excluded.is_broken`,
      [
        model.id,
        model.catalogId,
        model.displayName,
        model.filePath,
        model.mmprojPath ?? null,
        model.sha256,
        model.sizeBytes,
        model.installedAt,
        model.lastUsedAt ?? null,
        model.isBroken ? 1 : 0,
      ]
    );
  }

  async markModelUsed(modelId: string, usedAt: number = Date.now()): Promise<void> {
    const db = await this.db();
    await db.runAsync('UPDATE installed_models SET last_used_at = ? WHERE id = ?', [
      usedAt,
      modelId,
    ]);
  }

  async deleteInstalledModel(modelId: string): Promise<void> {
    const db = await this.db();
    await db.runAsync('DELETE FROM installed_models WHERE id = ?', [modelId]);
  }

  async listBenchmarks(modelId?: string): Promise<BenchmarkResult[]> {
    const db = await this.db();
    const rows = modelId
      ? await db.getAllAsync<BenchmarkRow>(
          `SELECT id, model_id, device_soc_model, total_ram_bytes, n_ctx, prompt_tokens_per_sec, decode_tokens_per_sec, peak_ram_bytes, thermal_status, measured_at
           FROM benchmarks WHERE model_id = ? ORDER BY measured_at ASC`,
          [modelId]
        )
      : await db.getAllAsync<BenchmarkRow>(
          `SELECT id, model_id, device_soc_model, total_ram_bytes, n_ctx, prompt_tokens_per_sec, decode_tokens_per_sec, peak_ram_bytes, thermal_status, measured_at
           FROM benchmarks ORDER BY measured_at ASC`
        );

    return rows.map((r) => ({
      id: r.id,
      modelId: r.model_id,
      deviceSocModel: r.device_soc_model ?? undefined,
      totalRamBytes: r.total_ram_bytes,
      nCtx: r.n_ctx,
      promptTokensPerSec: r.prompt_tokens_per_sec,
      decodeTokensPerSec: r.decode_tokens_per_sec,
      peakRamBytes: r.peak_ram_bytes,
      thermalStatus: r.thermal_status,
      measuredAt: r.measured_at,
    }));
  }

  async saveBenchmark(result: BenchmarkResult): Promise<void> {
    const db = await this.db();
    await db.runAsync(
      `INSERT INTO benchmarks (id, model_id, device_soc_model, total_ram_bytes, n_ctx, prompt_tokens_per_sec, decode_tokens_per_sec, peak_ram_bytes, thermal_status, measured_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         prompt_tokens_per_sec = excluded.prompt_tokens_per_sec,
         decode_tokens_per_sec = excluded.decode_tokens_per_sec,
         peak_ram_bytes = excluded.peak_ram_bytes,
         thermal_status = excluded.thermal_status,
         measured_at = excluded.measured_at`,
      [
        result.id,
        result.modelId,
        result.deviceSocModel ?? null,
        result.totalRamBytes,
        result.nCtx,
        result.promptTokensPerSec,
        result.decodeTokensPerSec,
        result.peakRamBytes,
        result.thermalStatus,
        result.measuredAt,
      ]
    );
  }

  async getSettings(): Promise<AppSettings> {
    const db = await this.db();
    const row = await db.getFirstAsync<{ value_json: string }>(
      "SELECT value_json FROM settings WHERE key = 'app_settings'"
    );
    const parsed = safeParseJson<Partial<AppSettings>>(row?.value_json);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      selectedIntents: parsed?.selectedIntents?.length
        ? [...parsed.selectedIntents]
        : [...DEFAULT_SETTINGS.selectedIntents],
    };
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const db = await this.db();
    const current = await this.getSettings();
    const next: AppSettings = {
      ...current,
      ...patch,
      selectedIntents: patch.selectedIntents
        ? [...patch.selectedIntents]
        : [...current.selectedIntents],
    };
    await db.runAsync(
      `INSERT INTO settings (key, value_json)
       VALUES ('app_settings', ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
      [JSON.stringify(next)]
    );
    return next;
  }
}
