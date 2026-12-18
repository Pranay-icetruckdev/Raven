import { LocalRetriever } from '@raven/context';
import { SqliteChatRepository, type SqliteExecutor } from '../sqliteRepository';

interface NodeSqliteStatement {
  run(...params: Array<string | number | null>): {
    changes: number | bigint;
    lastInsertRowid: number | bigint;
  };
  all(...params: Array<string | number | null>): unknown[];
  get(...params: Array<string | number | null>): unknown;
}

interface NodeSqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): NodeSqliteStatement;
}

const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (path: string) => NodeSqliteDatabase;
};

function createExecutorFromDb(db: NodeSqliteDatabase): SqliteExecutor {
  return {
    async execAsync(source) {
      db.exec(source);
    },
    async runAsync(source, params = []) {
      const stmt = db.prepare(source);
      const info = stmt.run(...params);
      return {
        changes: Number(info.changes),
        lastInsertRowId: Number(info.lastInsertRowid),
      };
    },
    async getAllAsync<T>(source: string, params = []) {
      const stmt = db.prepare(source);
      return stmt.all(...params) as T[];
    },
    async getFirstAsync<T>(source: string, params = []) {
      const stmt = db.prepare(source);
      const row = stmt.get(...params) as T | undefined;
      return row ?? null;
    },
  };
}

describe('SqliteChatRepository', () => {
  it('runs full CRUD on every table in an in-memory SQLite DB', async () => {
    const db = new DatabaseSync(':memory:');
    const repo = new SqliteChatRepository(async () => createExecutorFromDb(db));

    // 1. Chats CRUD
    const chat = await repo.createChat('Orion Project', 'qwen-0.5b');
    expect((await repo.listChats()).map((c) => c.id)).toEqual([chat.id]);
    await repo.updateChatTitle(chat.id, 'Orion v2');
    expect((await repo.getChat(chat.id))?.title).toBe('Orion v2');

    // 2. Messages CRUD (including v4 reasoning & telemetry metadata)
    const m1 = await repo.appendMessage({
      chatId: chat.id,
      role: 'user',
      content: 'My project uses Expo + SQLite.',
      badge: { origin: 'on_device', provider: 'local', modelId: 'qwen-0.5b' },
      tokenCount: 11,
    });
    const m2 = await repo.appendMessage({
      chatId: chat.id,
      role: 'assistant',
      content: 'Noted Expo + SQLite.',
      reasoningContent: '1. User gave stack: Expo + SQLite.',
      thoughtDurationMs: 1450,
      tokensPerSec: 8.6,
      completionTokens: 24,
      retrievalNote: 'Recalled 1 turn(s)',
      badge: { origin: 'on_device', provider: 'local', modelId: 'qwen-0.5b' },
      tokenCount: 7,
    });
    const listed = await repo.listMessages(chat.id);
    expect(listed.map((m) => m.id)).toEqual([m1.id, m2.id]);
    expect(listed[1]?.reasoningContent).toBe('1. User gave stack: Expo + SQLite.');
    expect(listed[1]?.thoughtDurationMs).toBe(1450);
    expect(listed[1]?.tokensPerSec).toBe(8.6);
    expect(listed[1]?.completionTokens).toBe(24);
    expect(listed[1]?.retrievalNote).toBe('Recalled 1 turn(s)');
    expect((await repo.listMessages(chat.id, 1)).map((m) => m.id)).toEqual([m2.id]);

    // 3. Summaries CRUD
    await repo.saveSummary({
      chatId: chat.id,
      summaryText: 'Orion uses Expo + SQLite.',
      coveredUntilMessageId: m1.id,
      tokenCount: 8,
      updatedAt: 1000,
    });
    await repo.saveSummary({
      chatId: chat.id,
      summaryText: 'Orion uses Expo + SQLite + llama.rn.',
      coveredUntilMessageId: m2.id,
      tokenCount: 10,
      updatedAt: 2000,
    });
    expect((await repo.getSummary(chat.id))?.summaryText).toContain('llama.rn');

    // 4. Memory Items CRUD
    await repo.upsertMemoryItem({ id: 'mem_1', content: 'Prefer TS', enabled: true });
    await repo.upsertMemoryItem({ id: 'mem_1', content: 'Prefer TypeScript & C++20', enabled: true });
    expect((await repo.listMemoryItems())[0]?.content).toBe('Prefer TypeScript & C++20');
    await repo.deleteMemoryItem('mem_1');
    expect(await repo.listMemoryItems()).toEqual([]);

    // 5. Installed Models CRUD
    await repo.saveInstalledModel({
      id: 'qwen-0.5b',
      catalogId: 'qwen-0.5b',
      displayName: 'Qwen 2.5 0.5B Instruct (Q4_K_M)',
      filePath: '/models/qwen.gguf',
      sha256: 'deadbeef',
      sizeBytes: 397_000_000,
      installedAt: 100,
    });
    await repo.markModelUsed('qwen-0.5b', 500);
    expect((await repo.listInstalledModels())[0]?.lastUsedAt).toBe(500);
    await repo.deleteInstalledModel('qwen-0.5b');
    expect(await repo.listInstalledModels()).toEqual([]);

    // 6. Benchmarks CRUD
    await repo.saveBenchmark({
      id: 'bench_a',
      modelId: 'qwen-0.5b',
      totalRamBytes: 4_000_000_000,
      nCtx: 2048,
      promptTokensPerSec: 38.2,
      decodeTokensPerSec: 9.1,
      peakRamBytes: 850_000_000,
      thermalStatus: 'none',
      measuredAt: 1000,
    });
    await repo.saveBenchmark({
      id: 'bench_b',
      modelId: 'llama-1b',
      totalRamBytes: 4_000_000_000,
      nCtx: 2048,
      promptTokensPerSec: 22.0,
      decodeTokensPerSec: 5.4,
      peakRamBytes: 1_200_000_000,
      thermalStatus: 'none',
      measuredAt: 1200,
    });
    expect(await repo.listBenchmarks()).toHaveLength(2);
    expect(await repo.listBenchmarks('qwen-0.5b')).toHaveLength(1);

    // 7. Settings CRUD
    const updated = await repo.updateSettings({
      onboardingCompleted: true,
      prefersSpeed: false,
      activeLocalModelId: 'qwen-0.5b',
    });
    expect(updated.prefersSpeed).toBe(false);
    expect((await repo.getSettings()).activeLocalModelId).toBe('qwen-0.5b');
  });

  it('cascades chat deletion across messages, summaries, and indexed retriever rows', async () => {
    const db = new DatabaseSync(':memory:');
    const repo = new SqliteChatRepository(async () => createExecutorFromDb(db));
    const retriever = new LocalRetriever();

    const chat = await repo.createChatWithId('chat_cascade', 'Cascade Check');
    const msg = await repo.appendMessage({
      chatId: chat.id,
      role: 'user',
      content: 'Cascade deletion verification token xyz_cascade.',
    });
    await repo.saveSummary({
      chatId: chat.id,
      summaryText: 'Cascade summary.',
      coveredUntilMessageId: msg.id,
      tokenCount: 4,
      updatedAt: Date.now(),
    });
    await retriever.index([
      {
        id: `idx_${msg.id}`,
        sourceType: 'message',
        sourceId: msg.id,
        chatId: chat.id,
        text: msg.content,
        createdAt: msg.createdAt,
      },
    ]);

    const preMessages = await repo.listMessages(chat.id);
    for (const m of preMessages) {
      await retriever.deleteBySource('message', m.id);
    }
    await repo.deleteChat(chat.id);

    expect(await repo.getChat(chat.id)).toBeNull();
    expect(await repo.listMessages(chat.id)).toEqual([]);
    expect(await repo.getSummary(chat.id)).toBeNull();
    expect(await retriever.query('xyz_cascade', { chatId: chat.id })).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) as cnt FROM messages').get()).toEqual({ cnt: 0 });
    expect(db.prepare('SELECT COUNT(*) as cnt FROM summaries').get()).toEqual({ cnt: 0 });
  });

  it('migrates cleanly from both an empty DB and a pre-seeded legacy v1 DB', async () => {
    // 1. Empty DB migration
    const emptyDb = new DatabaseSync(':memory:');
    const emptyRepo = new SqliteChatRepository(async () => createExecutorFromDb(emptyDb));
    expect(await emptyRepo.getSchemaVersion()).toBe(5);
    expect(await emptyRepo.listChats()).toEqual([]);

    // 2. Seeded legacy v1 DB missing v2 `installed_models` columns & v4 `messages` telemetry columns
    //    and containing legacy pre-seeded `mem_seed_*` demo rows alongside a user-created pin.
    const legacyDb = new DatabaseSync(':memory:');
    legacyDb.exec(`
      PRAGMA user_version = 1;
      CREATE TABLE chats (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        active_model_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        chat_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        images_json TEXT,
        badge_json TEXT,
        retrieved_source_ids_json TEXT,
        token_count INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE installed_models (
        id TEXT PRIMARY KEY,
        catalog_id TEXT NOT NULL,
        file_path TEXT NOT NULL,
        mmproj_path TEXT,
        sha256 TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        installed_at INTEGER NOT NULL,
        last_used_at INTEGER
      );
      CREATE TABLE memory_items (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO chats (id, title, active_model_id, created_at, updated_at)
      VALUES ('legacy_chat', 'Existing Thread', 'qwen-0.5b', 100, 200);
      INSERT INTO messages (id, chat_id, role, content, created_at)
      VALUES ('legacy_msg_1', 'legacy_chat', 'user', 'Earlier note before v4', 110);
      INSERT INTO installed_models (id, catalog_id, file_path, mmproj_path, sha256, size_bytes, installed_at, last_used_at)
      VALUES ('legacy_qwen', 'qwen-0.5b', '/models/qwen.gguf', NULL, 'abc', 1024, 100, NULL);
      INSERT INTO memory_items (id, content, enabled, created_at, updated_at)
      VALUES
        ('mem_seed_0', 'CS student', 1, 100, 100),
        ('mem_seed_2', 'Prefer TypeScript & C++20', 1, 100, 100),
        ('mem_custom_1', 'Project Orion uses Rust', 1, 150, 150);
    `);

    const migratedRepo = new SqliteChatRepository(async () => createExecutorFromDb(legacyDb));
    expect(await migratedRepo.getSchemaVersion()).toBe(5);

    const preservedChats = await migratedRepo.listChats();
    expect(preservedChats.map((c) => c.id)).toEqual(['legacy_chat']);

    const preservedMessages = await migratedRepo.listMessages('legacy_chat');
    expect(preservedMessages.map((m) => m.content)).toEqual(['Earlier note before v4']);

    // Verify new v4 telemetry can now be written onto upgraded DB cleanly
    const postUpgrade = await migratedRepo.appendMessage({
      chatId: 'legacy_chat',
      role: 'assistant',
      content: 'Upgraded reply',
      reasoningContent: 'Step 1',
      thoughtDurationMs: 400,
      tokensPerSec: 9.2,
      completionTokens: 12,
    });
    expect(postUpgrade.reasoningContent).toBe('Step 1');

    const preservedModels = await migratedRepo.listInstalledModels();
    expect(preservedModels).toHaveLength(1);
    expect(preservedModels[0]?.id).toBe('legacy_qwen');
    expect(preservedModels[0]?.isBroken).toBe(false);

    // Legacy conflicting seed rows removed while user-created pin survives
    const migratedMemory = await migratedRepo.listMemoryItems();
    expect(migratedMemory.map((m) => m.content)).toEqual(['Project Orion uses Rust']);
  });

  it('12. migrates seeded v4 DB to v5 preserving chats, messages, summaries, and adding files + file_chunks tables', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`
      PRAGMA user_version = 4;
      CREATE TABLE chats (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        active_model_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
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
        created_at INTEGER NOT NULL
      );
      CREATE TABLE summaries (
        chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
        summary_text TEXT NOT NULL,
        covered_until_message_id TEXT NOT NULL,
        token_count INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE memory_items (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE installed_models (
        id TEXT PRIMARY KEY,
        catalog_id TEXT NOT NULL,
        file_path TEXT NOT NULL,
        mmproj_path TEXT,
        sha256 TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        installed_at INTEGER NOT NULL,
        last_used_at INTEGER,
        is_broken INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE benchmarks (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        total_ram_bytes INTEGER NOT NULL,
        n_ctx INTEGER NOT NULL,
        prompt_tokens_per_sec REAL NOT NULL,
        decode_tokens_per_sec REAL NOT NULL,
        peak_ram_bytes INTEGER NOT NULL,
        thermal_status TEXT NOT NULL,
        measured_at INTEGER NOT NULL
      );
      CREATE TABLE app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO chats (id, title, active_model_id, created_at, updated_at)
      VALUES ('v4_chat', 'V4 Thread', 'qwen-0.5b', 1000, 2000);
      INSERT INTO messages (id, chat_id, role, content, created_at)
      VALUES ('v4_msg', 'v4_chat', 'user', 'Persisted v4 message content', 1100);
      INSERT INTO summaries (chat_id, summary_text, covered_until_message_id, token_count, updated_at)
      VALUES ('v4_chat', 'V4 rolling summary text', 'v4_msg', 5, 1200);
    `);

    const repo = new SqliteChatRepository(async () => createExecutorFromDb(db));
    expect(await repo.getSchemaVersion()).toBe(5);
    expect((await repo.listChats()).map((c) => c.id)).toEqual(['v4_chat']);
    expect((await repo.listMessages('v4_chat')).map((m) => m.content)).toEqual([
      'Persisted v4 message content',
    ]);
    expect((await repo.getSummary('v4_chat'))?.summaryText).toBe('V4 rolling summary text');

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('files', 'file_chunks')")
      .all() as Array<{ name: string }>;
    expect(tables.map((t) => t.name).sort()).toEqual(['file_chunks', 'files']);
  });

  it('13. retrieves inserted file chunks after simulated restart with a new repository + retriever instance', async () => {
    const db = new DatabaseSync(':memory:');
    const repo1 = new SqliteChatRepository(async () => createExecutorFromDb(db));
    const chat = await repo1.createChatWithId('chat_restart', 'File Restart');

    const now = Date.now();
    await repo1.saveFileWithChunks(
      {
        id: 'file_restart_1',
        chatId: chat.id,
        name: 'spec.txt',
        mimeType: 'text/plain',
        sizeBytes: 256,
        status: 'ok',
        chunkCount: 1,
        createdAt: now,
      },
      [
        {
          id: 'fchunk_file_restart_1_0',
          sourceType: 'file_chunk',
          sourceId: 'file_restart_1',
          fileId: 'file_restart_1',
          chatId: chat.id,
          text: 'Raven rocket thruster uses titanium alloy X77B.',
          createdAt: now,
          metadata: { label: 'spec.txt • Section 1' },
        },
      ]
    );

    // Simulate cold app restart: brand new repository + empty in-memory retriever hydrated from SQLite
    const repo2 = new SqliteChatRepository(async () => createExecutorFromDb(db));
    const retriever2 = new LocalRetriever();
    const persistedChunks = await repo2.listFileChunks();
    await retriever2.index(
      persistedChunks.map((c) => ({
        id: c.id,
        sourceType: 'file_chunk',
        sourceId: c.fileId,
        fileId: c.fileId,
        chatId: c.chatId,
        text: c.text,
        createdAt: c.createdAt,
        metadata: c.label ? { label: c.label } : undefined,
      }))
    );

    const hits = await retriever2.query('titanium X77B', { chatId: chat.id, fileIds: ['file_restart_1'] });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.text).toContain('X77B');
  });

  it('14. deleteBySource("file_chunk", fileId) and deleteFile(fileId) remove target chunks in both SQLite and retriever while keeping other files', async () => {
    const db = new DatabaseSync(':memory:');
    const repo = new SqliteChatRepository(async () => createExecutorFromDb(db));
    const retriever = new LocalRetriever();
    const chat = await repo.createChatWithId('chat_del_file', 'File Deletion');
    const now = Date.now();

    const docA = {
      id: 'fchunk_file_A_0',
      sourceType: 'file_chunk' as const,
      sourceId: 'file_A',
      fileId: 'file_A',
      chatId: chat.id,
      text: 'Alpha cobalt telemetry report.',
      createdAt: now,
    };
    const docB = {
      id: 'fchunk_file_B_0',
      sourceType: 'file_chunk' as const,
      sourceId: 'file_B',
      fileId: 'file_B',
      chatId: chat.id,
      text: 'Beta cobalt calibration guide.',
      createdAt: now,
    };

    await repo.saveFileWithChunks(
      { id: 'file_A', chatId: chat.id, name: 'a.txt', sizeBytes: 50, status: 'ok', chunkCount: 1, createdAt: now },
      [docA]
    );
    await repo.saveFileWithChunks(
      { id: 'file_B', chatId: chat.id, name: 'b.txt', sizeBytes: 50, status: 'ok', chunkCount: 1, createdAt: now },
      [docB]
    );
    await retriever.index([docA, docB]);

    await retriever.deleteBySource('file_chunk', 'file_A');
    await repo.deleteFile('file_A');

    expect(await repo.listFileChunks('file_A')).toEqual([]);
    expect(await repo.listFileChunks('file_B')).toHaveLength(1);

    const remainingHits = await retriever.query('cobalt', { chatId: chat.id });
    expect(remainingHits).toHaveLength(1);
    expect(remainingHits[0]?.id).toBe('fchunk_file_B_0');
  });

  it('15. deleting a chat deletes chat-scoped files and chunks while preserving unscoped (chatId=null) files', async () => {
    // Rule enforced in sqliteRepository.deleteChat(): chat-scoped attachments belong solely to that
    // thread and cascade-delete with it; library/unscoped files (chat_id IS NULL) remain untouched.
    const db = new DatabaseSync(':memory:');
    const repo = new SqliteChatRepository(async () => createExecutorFromDb(db));
    const chat = await repo.createChatWithId('chat_scoped_del', 'Scoped Files');
    const now = Date.now();

    await repo.saveFileWithChunks(
      { id: 'file_chat_only', chatId: chat.id, name: 'scoped.txt', sizeBytes: 40, status: 'ok', chunkCount: 1, createdAt: now },
      [{ id: 'fchunk_scoped_0', sourceType: 'file_chunk', sourceId: 'file_chat_only', fileId: 'file_chat_only', chatId: chat.id, text: 'Chat scoped', createdAt: now }]
    );
    await repo.saveFileWithChunks(
      { id: 'file_shared_lib', name: 'library.txt', sizeBytes: 40, status: 'ok', chunkCount: 1, createdAt: now },
      [{ id: 'fchunk_lib_0', sourceType: 'file_chunk', sourceId: 'file_shared_lib', fileId: 'file_shared_lib', text: 'Global library', createdAt: now }]
    );

    await repo.deleteChat(chat.id);

    expect(await repo.listFiles(chat.id)).toEqual([]);
    expect(await repo.listFileChunks('file_chat_only')).toEqual([]);
    expect((await repo.listFiles()).map((f) => f.id)).toEqual(['file_shared_lib']);
    expect(await repo.listFileChunks('file_shared_lib')).toHaveLength(1);
  });

  it('16. retriever respects fileIds=[A] filter and never returns chunks from file B', async () => {
    const retriever = new LocalRetriever();
    const now = Date.now();
    await retriever.index([
      {
        id: 'fchunk_A_0',
        sourceType: 'file_chunk',
        sourceId: 'file_A',
        fileId: 'file_A',
        chatId: 'chat_filter',
        text: 'Shared keyword obsidian turbine blueprint alpha.',
        createdAt: now,
      },
      {
        id: 'fchunk_B_0',
        sourceType: 'file_chunk',
        sourceId: 'file_B',
        fileId: 'file_B',
        chatId: 'chat_filter',
        text: 'Shared keyword obsidian turbine blueprint beta.',
        createdAt: now,
      },
    ]);

    const hits = await retriever.query('obsidian turbine blueprint', {
      chatId: 'chat_filter',
      fileIds: ['file_A'],
      topK: 5,
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.sourceId).toBe('file_A');
  });
});
