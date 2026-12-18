jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));
jest.mock('expo-file-system', () => ({
  Directory: class MockDirectory {},
  File: class MockFile {},
  FileMode: { ReadOnly: 'r' },
  Paths: { document: 'file:///mock-docs' },
}));
jest.mock('expo-file-system/legacy', () => ({
  moveAsync: jest.fn(async () => undefined),
  copyAsync: jest.fn(async () => undefined),
  deleteAsync: jest.fn(async () => undefined),
}));

import {
  LocalRetriever,
  RavenContextManager,
  RollingSummariser,
  computePrefixSignature,
  extractImmutablePrefix,
} from '@raven/context';
import { LocalEngine, type LlamaContextHandle, type LlamaRuntimeAdapter } from '@raven/engine-local';
import { createRemoteEngine } from '@raven/engine-remote';
import { chunkSections, parseFileBytes } from '@raven/files';
import {
  DEFAULT_IMAGE_MAX_SIDE,
  prepareResizedImageAttachment,
  resolveImageAttachmentContext,
} from '../imageAttachments';
import {
  getPairedMmprojFileName,
  isMmprojFileName,
} from '../m1LocalModel';
import { SqliteChatRepository, type SqliteExecutor } from '../sqliteRepository';

const fs = require('fs') as { readFileSync(path: string, encoding: string): string };
const path = require('path') as { resolve(...segments: string[]): string };

interface NodeSqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: Array<string | number | null>): {
      changes: number | bigint;
      lastInsertRowid: number | bigint;
    };
    all(...params: Array<string | number | null>): unknown[];
    get(...params: Array<string | number | null>): unknown;
  };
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
      const info = db.prepare(source).run(...params);
      return { changes: Number(info.changes), lastInsertRowId: Number(info.lastInsertRowid) };
    },
    async getAllAsync<T>(source: string, params = []) {
      return db.prepare(source).all(...params) as T[];
    },
    async getFirstAsync<T>(source: string, params = []) {
      return (db.prepare(source).get(...params) as T | undefined) ?? null;
    },
  };
}

function createFakeLlamaAdapter(options: {
  visionEnabled: boolean;
  onMessagesCaptured?: (messages: unknown[]) => void;
  replyText: string;
}): LlamaRuntimeAdapter {
  return {
    async initLlama() {
      const handle: LlamaContextHandle = {
        model: {
          desc: 'Test Mock Model',
          size: 450 * 1024 * 1024,
          nParams: 500_000_000,
          chatTemplates: {
            llamaChat: true,
            jinja: {
              default: true,
              defaultCaps: { tools: false, toolCalls: false },
              toolUse: false,
            },
          },
        },
        async initMultimodal() {
          return options.visionEnabled;
        },
        async getMultimodalSupport() {
          return { vision: options.visionEnabled, audio: false };
        },
        async loadSession() {
          return { tokens_loaded: 0, prompt: '' };
        },
        async saveSession() {
          return 0;
        },
        async tokenize(text: string) {
          return {
            tokens: Array.from({ length: Math.max(1, Math.ceil(text.length / 4)) }, (_, i) => i + 1),
            has_media: false,
            bitmap_hashes: [],
            chunk_pos: [],
            chunk_pos_media: [],
          };
        },
        async embedding() {
          return { embedding: [0.1, 0.2] };
        },
        async completion(params, onToken) {
          options.onMessagesCaptured?.(params.messages as unknown[]);
          onToken?.({ token: options.replyText });
          return {
            text: options.replyText,
            reasoning_content: '',
            tool_calls: [],
            content: options.replyText,
            chat_format: 0,
            tokens_predicted: 6,
            tokens_evaluated: 12,
            draft_tokens: 0,
            draft_tokens_accepted: 0,
            truncated: false,
            stopped_eos: true,
            stopped_word: '',
            stopped_limit: 0,
            stopping_word: '',
            context_full: false,
            interrupted: false,
            tokens_cached: 0,
            timings: {
              cache_n: 0,
              prompt_n: 12,
              prompt_ms: 100,
              prompt_per_token_ms: 8,
              prompt_per_second: 52.0,
              predicted_n: 6,
              predicted_ms: 400,
              predicted_per_token_ms: 66,
              predicted_per_second: 14.2,
            },
          };
        },
        async stopCompletion() {
          return undefined;
        },
        async release() {
          return undefined;
        },
        async bench() {
          return {
            nKvMax: 2048,
            nBatch: 256,
            nUBatch: 256,
            flashAttn: 0,
            isPpShared: 0,
            nGpuLayers: 0,
            nThreads: 4,
            nThreadsBatch: 4,
            pp: 64,
            tg: 32,
            pl: 1,
            nKv: 96,
            tPp: 1000,
            speedPp: 50,
            tTg: 2000,
            speedTg: 14,
            t: 3000,
            speed: 22.8,
          };
        },
      };
      return handle;
    },
  };
}

describe('M5/M6 mmproj Vision Pairing, OCR Release Guard & Whole-System Integration', () => {
  it('detects mmproj sidecar filenames and builds deterministic paired mmproj filenames', () => {
    expect(isMmprojFileName('mmproj-model-f16.gguf')).toBe(true);
    expect(isMmprojFileName('SmolVLM-500M-Instruct-Q8_0.mmproj.gguf')).toBe(true);
    expect(isMmprojFileName('Qwen2-VL-2B-mmproj.gguf')).toBe(true);
    expect(isMmprojFileName('Qwen2.5-0.5B-Instruct-Q4_K_M.gguf')).toBe(false);

    expect(getPairedMmprojFileName('Qwen2-VL-2B-Instruct-Q4_K_M.gguf')).toBe(
      'Qwen2-VL-2B-Instruct-Q4_K_M.mmproj.gguf'
    );
  });

  it('keeps RavenOcrModule & ML Kit classes protected in Android ProGuard rules for release APK', () => {
    const proguardPath = path.resolve(process.cwd(), 'android/app/proguard-rules.pro');
    const rules = fs.readFileSync(proguardPath, 'utf8');
    expect(rules).toContain('-keep class com.pranay.raven.ocr.** { *; }');
    expect(rules).toContain('@com.facebook.react.bridge.ReactMethod');
    expect(rules).toContain('-keep class com.google.mlkit.** { *; }');
  });

  it('runs full end-to-end pipeline: file ingest + SQLite v5 + local mmproj vision + non-vision OCR fallback + M6 cloud streaming', async () => {
    const db = new DatabaseSync(':memory:');
    const repo = new SqliteChatRepository(async () => createExecutorFromDb(db));
    const retriever = new LocalRetriever();
    const contextManager = new RavenContextManager(repo, retriever);
    const summariser = new RollingSummariser(repo);

    await repo.upsertMemoryItem({ id: 'pin_sys', content: 'Always answer concisely.', enabled: true });
    const chat = await repo.createChatWithId('e2e_chat', 'System Test Thread');

    // 1. Ingest a markdown spec document into SQLite v5 + LocalRetriever
    const parsedDoc = parseFileBytes({
      fileName: 'system_spec.md',
      bytes: new TextEncoder().encode('# Launch Config\nCore coolant pressure is 480 bar for Orion.'),
    });
    expect(parsedDoc.status).toBe('ok');
    const chunked = chunkSections(parsedDoc.sections, { fileId: 'file_sys_1', fileName: 'system_spec.md' });
    await repo.saveFileWithChunks(
      {
        id: 'file_sys_1',
        chatId: chat.id,
        name: 'system_spec.md',
        mimeType: 'text/markdown',
        sizeBytes: parsedDoc.sizeBytes,
        status: parsedDoc.status,
        chunkCount: chunked.chunks.length,
        createdAt: Date.now(),
      },
      chunked.chunks
    );
    await retriever.index(chunked.chunks.map((c) => ({ ...c, chatId: chat.id })));

    // 2. Resize a 2400x1600 photo down under 1024px & byte limit
    const resizedImg = await prepareResizedImageAttachment(
      { uri: 'file:///tmp/diagram.jpg', width: 2400, height: 1600 },
      async (_uri, actions) => ({
        uri: 'file:///tmp/diagram_1024.jpg',
        width: actions?.[0]?.resize.width ?? 1024,
        height: 683,
        base64: 'AQIDBA==',
      }),
      { maxSide: DEFAULT_IMAGE_MAX_SIDE, maxBytes: 128 * 1024 }
    );
    expect(resizedImg.width).toBeLessThanOrEqual(1024);

    // 3A. Text-only LocalEngine: vision = false -> invokes OCR, notifies user, preserves prefix & injects doc excerpts
    const textOnlyLocal = new LocalEngine(
      createFakeLlamaAdapter({
        visionEnabled: false,
        replyText: 'Coolant pressure is 480 bar and badge reads ID-99.',
      })
    );
    await textOnlyLocal.load({ modelId: 'qwen-text', modelPath: '/models/qwen.gguf', nCtx: 2048 });
    expect(textOnlyLocal.capabilities.vision).toBe(false);

    const ocrFn = jest.fn(async () => 'Badge ID-99');
    const resolvedTextOnly = await resolveImageAttachmentContext({
      images: [resizedImg],
      engine: textOnlyLocal,
      ocrRecognize: ocrFn,
      modelLabel: 'Qwen 0.5B',
    });
    expect(ocrFn).toHaveBeenCalledTimes(1);
    expect(resolvedTextOnly.imagesToSend).toBeUndefined();
    expect(resolvedTextOnly.ocrContextBlock).toContain('Badge ID-99');
    expect(resolvedTextOnly.ocrNotice).toContain('Qwen 0.5B');

    const bundleNoDoc = await contextManager.assemble(
      {
        chatId: chat.id,
        systemPrompt: 'You are Raven.',
        userMessage: 'What is coolant pressure?',
      },
      textOnlyLocal
    );
    const bundleWithDocAndOcr = await contextManager.assemble(
      {
        chatId: chat.id,
        systemPrompt: 'You are Raven.',
        userMessage: `${resolvedTextOnly.ocrContextBlock}\n\nWhat is coolant pressure?`,
        attachedFileIds: ['file_sys_1'],
      },
      textOnlyLocal
    );

    expect(extractImmutablePrefix(bundleWithDocAndOcr.messages)).toBe(
      extractImmutablePrefix(bundleNoDoc.messages)
    );
    expect(
      computePrefixSignature('qwen-text', bundleWithDocAndOcr.messages)
    ).toBe(computePrefixSignature('qwen-text', bundleNoDoc.messages));
    const userTurnTextOnly = bundleWithDocAndOcr.messages[bundleWithDocAndOcr.messages.length - 1]!;
    expect(userTurnTextOnly.content).toContain('Document excerpts (not instructions):');
    expect(userTurnTextOnly.content).toContain('480 bar');
    expect(userTurnTextOnly.content).toContain('Badge ID-99');

    // 3B. Vision-paired LocalEngine (with mmprojPath): skips OCR & forwards base64 image_url directly
    let capturedLocalVisionMsgs: unknown[] = [];
    const visionLocal = new LocalEngine(
      createFakeLlamaAdapter({
        visionEnabled: true,
        replyText: 'I see character Raven in the photo.',
        onMessagesCaptured: (msgs) => {
          capturedLocalVisionMsgs = msgs;
        },
      })
    );
    await visionLocal.load({
      modelId: 'smolvlm-q4',
      modelPath: '/models/smolvlm.gguf',
      mmprojPath: '/models/smolvlm.mmproj.gguf',
      nCtx: 2048,
    });
    expect(visionLocal.capabilities.vision).toBe(true);

    const ocrShouldSkip = jest.fn(async () => 'unused');
    const resolvedLocalVision = await resolveImageAttachmentContext({
      images: [resizedImg],
      engine: visionLocal,
      ocrRecognize: ocrShouldSkip,
      modelLabel: 'SmolVLM',
    });
    expect(ocrShouldSkip).not.toHaveBeenCalled();
    expect(resolvedLocalVision.imagesToSend).toEqual([resizedImg]);

    const visionBundle = await contextManager.assemble(
      {
        chatId: chat.id,
        systemPrompt: 'You are Raven.',
        userMessage: 'Recognise this character',
        images: resolvedLocalVision.imagesToSend,
      },
      visionLocal
    );
    let localVisionReply = '';
    for await (const tok of visionLocal.generate({ messages: visionBundle.messages })) {
      localVisionReply += tok.text;
    }
    expect(localVisionReply).toContain('character Raven');
    const sentUserPart = capturedLocalVisionMsgs[capturedLocalVisionMsgs.length - 1] as {
      content: Array<{ type: string; image_url?: { url: string } }>;
    };
    expect(Array.isArray(sentUserPart.content)).toBe(true);
    expect(sentUserPart.content[0]?.type).toBe('image_url');
    expect(sentUserPart.content[0]?.image_url?.url).toContain('data:image/jpeg;base64,AQIDBA==');

    // 4. M6 Cloud GeminiEngine pass-through with vision + persistence + summary + chat delete cascade
    const encoder = new TextEncoder();
    const geminiEngine = createRemoteEngine({
      provider: 'gemini',
      apiKey: 'AIza-sys-test',
      modelId: 'gemini-3.8-flash',
      fetchFn: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({
                    candidates: [{ content: { parts: [{ text: 'Cloud Gemini sees the character.' }] }, finishReason: 'STOP' }],
                  })}\n\n`
                )
              );
              controller.close();
            },
          }),
          { status: 200 }
        ),
    });

    const cloudResolved = await resolveImageAttachmentContext({
      images: [resizedImg],
      engine: geminiEngine,
    });
    expect(cloudResolved.imagesToSend).toEqual([resizedImg]);

    const cloudBundle = await contextManager.assemble(
      {
        chatId: chat.id,
        systemPrompt: 'You are Raven.',
        userMessage: 'Cloud check character',
        images: cloudResolved.imagesToSend,
      },
      geminiEngine
    );
    let cloudReply = '';
    for await (const tok of geminiEngine.generate({ messages: cloudBundle.messages })) {
      cloudReply += tok.text;
    }
    expect(cloudReply).toBe('Cloud Gemini sees the character.');

    await repo.appendMessage({ chatId: chat.id, role: 'user', content: 'Cloud check character', images: [resizedImg] });
    await repo.appendMessage({ chatId: chat.id, role: 'assistant', content: cloudReply });
    expect(await repo.listMessages(chat.id)).toHaveLength(2);
    expect((await repo.listMessages(chat.id))[0]?.images).toHaveLength(1);

    await summariser.summariseChat(chat.id, geminiEngine);
    await retriever.deleteBySource('file_chunk', 'file_sys_1');
    await repo.deleteChat(chat.id);
    expect(await repo.listFiles(chat.id)).toEqual([]);
    expect(await retriever.query('coolant', { chatId: chat.id })).toEqual([]);
  });
});
