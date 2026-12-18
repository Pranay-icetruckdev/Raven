import { create } from 'zustand';
import * as Device from 'expo-device';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import { File, Paths } from 'expo-file-system';
import type {
  BenchmarkResult,
  CatalogEntry,
  ChatEngine,
  DeviceProfile,
  DownloadPreflightResult,
  DownloadProgress,
  DownloadStartOptions,
  ImageAttachment,
  MessageBadge,
  ProviderId,
  RamTier,
  Recommendation,
  RetrieverDocument,
  UseCaseIntent,
} from '@raven/contracts';
import { CURATED_CATALOG } from '@raven/catalog';
import {
  GEMINI_FREE_TIER_MODELS,
  GROQ_FREE_TIER_DEFAULT_MODELS,
} from '@raven/contracts';
import {
  LocalRetriever,
  RavenContextManager,
  RollingSummariser,
  ThreadSessionCoordinator,
  computePrefixSignature,
  type ContextLayerBreakdown,
} from '@raven/context';
import type { SummaryRecord } from '@raven/contracts';
import { MockChatEngine } from '@raven/contracts/mocks';
import {
  chunkSections,
  parseFileBytes,
  type StoredFileRecord,
} from '@raven/files';
import { resolveSafeContextLength } from '@/services/contextSizing';
import {
  prepareResizedImageAttachment,
  resolveImageAttachmentContext,
} from '@/services/imageAttachments';
import {
  SqliteChatRepository,
  createExpoSqliteExecutor,
} from '@/services/sqliteRepository';
import { createDeviceProfiler } from '@raven/device';
import { LocalEngine } from '@raven/engine-local';
import { createRemoteEngine, validateRemoteApiKey } from '@raven/engine-remote';
import { RavenRecommender } from '@raven/recommender';
import {
  createMobileDownloadManager,
  detectPausedCatalogDownloads,
} from '@/services/mobileDownloadManager';
import {
  M1_STARTER_MODEL,
  cancelStarterDownload,
  deleteLocalModelFile,
  downloadStarterModel,
  getStarterModelFile,
  isStarterModelInstalled,
  listInstalledGgufModels,
  pickLocalGgufFile,
  pickLocalMmprojForModel,
  removePairedMmprojFile,
  type LocalGgufRecord,
} from '@/services/m1LocalModel';

export interface UiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  images?: ImageAttachment[];
  reasoningContent?: string;
  thoughtDurationMs?: number;
  badge: MessageBadge;
  tokensPerSec?: number;
  completionTokens?: number;
  retrievalNote?: string;
  ocrNotice?: string;
  mcpLog?: string;
}

export interface ChatThreadItem {
  id: string;
  group: 'Today' | 'Yesterday';
  title: string;
  badge: string;
  time: string;
  modelLabel: string;
  isCloud: boolean;
  messages: UiChatMessage[];
}

export interface ActiveContextStats {
  usedTokens: number;
  budgetTokens: number;
  retrievedCount: number;
  layerTokens: ContextLayerBreakdown;
}

export type LocalLoadStatus = 'unloaded' | 'downloading' | 'loading' | 'ready' | 'error';

interface RavenState {
  // Navigation & overlay state
  drawerOpen: boolean;
  drawerSearch: string;
  showMcpSheet: boolean;
  showModelSheet: boolean;
  toastMessage: string | null;

  // Chat workspace state
  chats: ChatThreadItem[];
  activeChatId: string | null;
  activeProvider: ProviderId;
  activeModelId: string;
  isGenerating: boolean;
  isStopping: boolean;
  showHybridBanner: boolean;

  // Device, Onboarding & Recommender state
  m0Ready: boolean;
  onboardingCompleted: boolean;
  intents: UseCaseIntent[];
  prefersSpeed: boolean;
  deviceProfile: DeviceProfile | null;
  deviceLabel: string;
  ramTier: RamTier;
  safeMemoryBudgetBytes: number;
  freeStorageBytes: number;
  totalStorageBytes: number;
  catalog: readonly CatalogEntry[];
  recommendations: Recommendation[];
  benchmarks: BenchmarkResult[];
  downloads: Record<string, DownloadProgress>;
  acceptedLicenses: Record<string, boolean>;

  // M1 real local inference state
  installedGgufs: LocalGgufRecord[];
  localEngineReady: boolean;
  localLoadStatus: LocalLoadStatus;
  localLoadProgress: number;
  localModelLabel: string | null;
  localError: string | null;
  starterInstalled: boolean;
  isRunningBench: boolean;
  lastBenchmark: BenchmarkResult | null;

  // Generation & Cloud BYOK state
  thinkMode: boolean;
  activeMaxCtx: number;
  maxOutputTokens: number;
  selectedGeminiModelId: string;
  selectedGroqModelId: string;
  hasGeminiKey: boolean;
  hasGroqKey: boolean;

  // Context & Memory state (M4)
  pinnedMemory: string[];
  showOriginalTurns: boolean;
  activeContextStats: ActiveContextStats | null;
  activeChatSummary: SummaryRecord | null;

  // M5 Attachments & OCR state
  pendingFiles: Array<{
    id: string;
    name: string;
    mimeType?: string;
    sizeBytes: number;
    chunkCount: number;
    fileRecord: StoredFileRecord;
    retrieverDocs: RetrieverDocument[];
  }>;
  pendingImages: ImageAttachment[];
  chatFileIds: Record<string, string[]>;
  isAttaching: boolean;
  activeEngineSupportsVision: boolean;

  // Settings & MCP state (Prototype 07)
  isGuest: boolean;
  localFirst: boolean;
  mcpServers: Array<{ name: string; url: string; active: boolean }>;
  offlineTools: Array<{ name: string; on: boolean }>;

  // Actions
  initM0: () => Promise<void>;
  refreshDeviceProfile: () => Promise<void>;
  completeOnboarding: () => Promise<void>;
  refreshInstalledModels: () => void;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  setDrawerSearch: (q: string) => void;
  showToast: (msg: string) => void;

  createNewChat: () => void;
  selectChat: (chatId: string) => void;
  deleteChat: (chatId: string) => Promise<void>;
  setEngineTarget: (provider: ProviderId, modelId: string) => void;
  dismissHybridBanner: () => void;

  toggleIntent: (intent: UseCaseIntent) => void;
  setPrefersSpeed: (prefersSpeed: boolean) => void;
  acceptCatalogLicense: (modelId: string) => void;
  preflightCatalogDownload: (
    entry: CatalogEntry,
    options?: DownloadStartOptions
  ) => Promise<DownloadPreflightResult>;
  startCatalogDownload: (
    entry: CatalogEntry,
    options?: DownloadStartOptions
  ) => Promise<void>;
  pauseCatalogDownload: (modelId: string) => Promise<void>;
  resumeCatalogDownload: (entry: CatalogEntry) => Promise<void>;
  cancelCatalogDownload: (modelId: string) => Promise<void>;

  downloadAndLoadStarterModel: () => Promise<void>;
  cancelStarterModelDownload: () => void;
  loadInstalledStarterModel: () => Promise<void>;
  loadLocalModelRecord: (record: LocalGgufRecord) => Promise<void>;
  pickAndLoadLocalModel: () => Promise<void>;
  pairMmprojToModel: (record: LocalGgufRecord) => Promise<void>;
  unpairMmprojFromModel: (record: LocalGgufRecord) => Promise<void>;
  unloadLocalModel: () => Promise<void>;
  removeLocalModel: (record: LocalGgufRecord) => Promise<void>;
  runLocalBenchmark: () => Promise<void>;

  sendMessage: (text: string) => Promise<void>;
  stopGenerating: () => Promise<void>;
  refreshActiveContext: (chatId?: string | null) => Promise<void>;
  summariseActiveChatNow: () => Promise<void>;
  attachDocumentFile: () => Promise<void>;
  attachImageFromLibrary: () => Promise<void>;
  attachImageFromCamera: () => Promise<void>;
  removePendingFile: (fileId: string) => void;
  removePendingImage: (uri: string) => void;

  addPinnedMemory: (text: string) => void;
  removePinnedMemory: (index: number) => void;
  toggleOriginalTurns: () => void;

  toggleLocalFirst: () => void;
  toggleThinkMode: () => void;
  openModelSheet: () => void;
  closeModelSheet: () => void;
  setMaxOutputTokens: (tokens: number) => void;
  setSelectedCloudModel: (provider: 'gemini' | 'groq', modelId: string) => void;
  saveProviderApiKey: (provider: 'gemini' | 'groq', key: string) => Promise<void>;
  verifyProviderApiKey: (provider: 'gemini' | 'groq') => Promise<boolean>;
  clearProviderApiKey: (provider: 'gemini' | 'groq') => Promise<void>;
  toggleMcpServer: (index: number) => void;
  toggleOfflineTool: (index: number) => void;
  openMcpSheet: () => void;
  closeMcpSheet: () => void;
  approveMcpDemo: () => void;
}

const repo = new SqliteChatRepository(() => createExpoSqliteExecutor('raven.db'));
const retriever = new LocalRetriever();
const contextManager = new RavenContextManager(repo, retriever);
const rollingSummariser = new RollingSummariser(repo);
const RAVEN_SYSTEM_PROMPT =
  'You are Raven, an independent offline AI assistant created by Pranay and running locally on the user\'s phone. ' +
  'Respond as Raven concisely and accurately using verified details from this conversation.';

function getActiveSystemPrompt(thinkMode: boolean): string {
  if (!thinkMode) return RAVEN_SYSTEM_PROMPT;
  return `${RAVEN_SYSTEM_PROMPT} Keep internal reasoning brief (2 to 4 short bullet points), then write the final answer.`;
}

const sessionCoordinator = new ThreadSessionCoordinator(
  (chatId, sig) => `${Paths.cache.uri.replace(/\/$/, '')}/kv_${chatId}_${sig}.bin`
);
let lastLiveSessionKey: string | null = null;

function formatIndexedTurnText(
  role: 'user' | 'assistant' | 'system' | 'tool',
  content: string
): string {
  const speaker = role === 'user' ? 'User' : 'Assistant';
  const cleaned = content.replace(/\s+/g, ' ').trim();
  const limit = role === 'user' ? 420 : 280;
  const snippet = cleaned.length > limit ? `${cleaned.slice(0, limit)}...` : cleaned;
  return `${speaker}: ${snippet}`;
}
const deviceProfiler = createDeviceProfiler({
  totalRamBytes:
    typeof Device.totalMemory === 'number' && Device.totalMemory > 0
      ? Device.totalMemory
      : 4 * 1024 * 1024 * 1024,
  availRamBytes:
    typeof Device.totalMemory === 'number' && Device.totalMemory > 0
      ? Math.round(Device.totalMemory * 0.58)
      : Math.round(2.3 * 1024 * 1024 * 1024),
  freeStorageBytes:
    typeof Paths.availableDiskSpace === 'number' && Paths.availableDiskSpace > 0
      ? Paths.availableDiskSpace
      : 12 * 1024 * 1024 * 1024,
  abi:
    Device.supportedCpuArchitectures && Device.supportedCpuArchitectures.length > 0
      ? Device.supportedCpuArchitectures
      : ['arm64-v8a'],
  socModel: Device.modelName ?? 'Android',
  androidApi: Device.platformApiLevel ?? 34,
  cpuCores: 8,
  hasVulkan: false,
  isLowRamDevice: false,
  thermalStatus: 'unknown',
  isBatterySaverOn: false,
});
const recommender = new RavenRecommender(CURATED_CATALOG);
const realLocalEngine = new LocalEngine();
const downloadManager = createMobileDownloadManager({
  onModelInstalled: async (installed) => {
    await repo.saveInstalledModel(installed);
  },
});

let activeEngine: ChatEngine = new MockChatEngine({ kind: 'local', provider: 'local' });
const cachedCloudKeys: { gemini: string; groq: string } = { gemini: '', groq: '' };
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function buildFallbackEngine(provider: ProviderId, cloudModelId?: string): ChatEngine {
  if (provider === 'local') {
    return new MockChatEngine({ kind: 'local', provider: 'local' });
  }
  return createRemoteEngine({
    provider,
    apiKey: cachedCloudKeys[provider],
    modelId: cloudModelId,
  });
}

async function loadIntoLocalEngine(
  modelId: string,
  modelPath: string,
  displayName: string,
  modelSizeBytes: number | undefined,
  getState: () => RavenState,
  set: (partial: Partial<RavenState>) => void,
  mmprojPath?: string
): Promise<void> {
  set({
    localLoadStatus: 'loading',
    localLoadProgress: 0,
    localModelLabel: displayName,
    localError: null,
  });

  const state = getState();
  const catalogEntry = state.catalog.find((c) => c.id === modelId);
  const safeMaxCtx = resolveSafeContextLength({
    modelSizeBytes,
    safeMemoryBudgetBytes: state.safeMemoryBudgetBytes,
    catalogEntry,
  });

  try {
    let loadedCtx = safeMaxCtx;
    const baseParams = {
      modelId,
      modelPath,
      ...(mmprojPath ? { mmprojPath } : {}),
      nThreads: 4,
      nBatch: 512,
      nGpuLayers: 0,
      useMmap: true,
      onProgress: (progress: number) => {
        set({ localLoadProgress: Math.min(1, Math.max(0, progress / 100)) });
      },
    };
    try {
      await realLocalEngine.load({ ...baseParams, nCtx: safeMaxCtx, useQuantizedKv: true });
    } catch {
      // Safe fallback to 2048 ctx without quantized KV for tight RAM or custom GGUF templates
      loadedCtx = M1_STARTER_MODEL.nCtx;
      await realLocalEngine.load({ ...baseParams, nCtx: loadedCtx, useQuantizedKv: false });
    }
    lastLiveSessionKey = null;
    activeEngine = realLocalEngine;
    void repo.markModelUsed(modelId).catch(() => undefined);
    set({
      activeProvider: 'local',
      activeModelId: modelId,
      activeMaxCtx: loadedCtx,
      localEngineReady: true,
      localLoadStatus: 'ready',
      localLoadProgress: 1,
      localModelLabel: displayName,
      localError: null,
      activeEngineSupportsVision: realLocalEngine.capabilities.vision,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    activeEngine = buildFallbackEngine('local');
    set({
      localEngineReady: false,
      localLoadStatus: 'error',
      localLoadProgress: 0,
      localError: message,
      activeEngineSupportsVision: false,
    });
  }
}

export const useRavenStore = create<RavenState>((set, get) => ({
  drawerOpen: false,
  drawerSearch: '',
  showMcpSheet: false,
  showModelSheet: false,
  toastMessage: null,

  chats: [],
  activeChatId: null,
  activeProvider: 'local',
  activeModelId: M1_STARTER_MODEL.id,
  isGenerating: false,
  isStopping: false,
  showHybridBanner: false,

  m0Ready: false,
  onboardingCompleted: true,
  intents: ['chatting', 'coding', 'study'],
  prefersSpeed: true,
  deviceProfile: null,
  deviceLabel: 'Scanning...',
  ramTier: '4gb',
  safeMemoryBudgetBytes: 1.8 * 1024 * 1024 * 1024,
  freeStorageBytes: 0,
  totalStorageBytes: 0,
  catalog: CURATED_CATALOG,
  recommendations: [],
  benchmarks: [],
  downloads: {},
  acceptedLicenses: {},

  installedGgufs: [],
  localEngineReady: false,
  localLoadStatus: 'unloaded',
  localLoadProgress: 0,
  localModelLabel: null,
  localError: null,
  starterInstalled: false,
  isRunningBench: false,
  lastBenchmark: null,
  thinkMode: false,
  activeMaxCtx: 2048,
  maxOutputTokens: 1024,
  selectedGeminiModelId: 'gemini-4-hydrogen',
  selectedGroqModelId: 'llama-3.1-8b-instant',
  hasGeminiKey: false,
  hasGroqKey: false,

  pinnedMemory: [],
  showOriginalTurns: false,
  activeContextStats: null,
  activeChatSummary: null,

  pendingFiles: [],
  pendingImages: [],
  chatFileIds: {},
  isAttaching: false,
  activeEngineSupportsVision: false,

  isGuest: true,
  localFirst: true,
  mcpServers: [
    { name: 'GitHub MCP', url: 'Streamable HTTP • OAuth', active: true },
    { name: 'Linear MCP', url: 'Streamable HTTP • OAuth', active: false },
  ],
  offlineTools: [
    { name: 'Notes', on: true },
    { name: 'File Search', on: true },
    { name: 'Calculator', on: true },
    { name: 'Calendar Read', on: false },
  ],

  initM0: async () => {
    const [snapshot, geminiKey, groqKey, onboardingFlag] = await Promise.all([
      deviceProfiler.getSnapshot(),
      SecureStore.getItemAsync('raven_byok_gemini').catch(() => null),
      SecureStore.getItemAsync('raven_byok_groq').catch(() => null),
      SecureStore.getItemAsync('raven_onboarding_done').catch(() => null),
    ]);
    cachedCloudKeys.gemini = geminiKey?.trim() ?? '';
    cachedCloudKeys.groq = groqKey?.trim() ?? '';

    let nextIntents = get().intents;
    let nextPrefersSpeed = get().prefersSpeed;
    let persistedBenchmarks = get().benchmarks;
    let persistedPinned = get().pinnedMemory;
    let hydratedChats: ChatThreadItem[] = [];
    const hydratedChatFileIds: Record<string, string[]> = {};
    const persistedMmprojMap: Record<string, string | undefined> = {};
    let persistedOnboarding = onboardingFlag === '1';

    try {
      const [settings, storedMem, storedBenchmarks, storedChats, storedFiles, storedFileChunks, storedInstalledModels] =
        await Promise.all([
          repo.getSettings(),
          repo.listMemoryItems(),
          repo.listBenchmarks(),
          repo.listChats(),
          repo.listFiles(),
          repo.listFileChunks(),
          repo.listInstalledModels(),
        ]);

      for (const m of storedInstalledModels) {
        if (m.mmprojPath) {
          persistedMmprojMap[m.id] = m.mmprojPath;
          persistedMmprojMap[m.catalogId] = m.mmprojPath;
        }
      }

      for (const fileRec of storedFiles) {
        if (!fileRec.chatId) continue;
        const arr = hydratedChatFileIds[fileRec.chatId] ?? [];
        arr.push(fileRec.id);
        hydratedChatFileIds[fileRec.chatId] = arr;
      }

      if (storedFileChunks.length > 0) {
        const chunkDocs: RetrieverDocument[] = storedFileChunks.map((chunk) => ({
          id: chunk.id,
          sourceType: 'file_chunk',
          sourceId: chunk.fileId,
          fileId: chunk.fileId,
          chatId: chunk.chatId,
          text: chunk.text,
          createdAt: chunk.createdAt,
          metadata: chunk.label ? { label: chunk.label } : undefined,
        }));
        await retriever.index(chunkDocs);
      }

      if (settings.selectedIntents.length > 0) {
        nextIntents = settings.selectedIntents;
      }
      nextPrefersSpeed = settings.prefersSpeed;
      persistedOnboarding = persistedOnboarding || settings.onboardingCompleted;

      if (storedMem.length > 0) {
        persistedPinned = storedMem.filter((m) => m.enabled).map((m) => m.content);
      } else {
        persistedPinned = [];
      }

      if (storedBenchmarks.length > 0) {
        persistedBenchmarks = storedBenchmarks;
      }

      if (storedChats.length > 0) {
        const docsToIndex: Array<{
          id: string;
          sourceType: 'message';
          sourceId: string;
          chatId: string;
          text: string;
          createdAt: number;
        }> = [];
        const loadedThreads: ChatThreadItem[] = [];

        for (const thread of storedChats) {
          const msgs = await repo.listMessages(thread.id);
          if (msgs.length === 0) continue;
          const uiMsgs: UiChatMessage[] = msgs.map((m) => {
            docsToIndex.push({
              id: `msg_${m.id}`,
              sourceType: 'message',
              sourceId: m.id,
              chatId: thread.id,
              text: formatIndexedTurnText(m.role, m.content),
              createdAt: m.createdAt,
            });
            return {
              id: m.id,
              role: m.role === 'user' ? 'user' : 'assistant',
              content: m.content,
              ...(m.images && m.images.length > 0 ? { images: m.images } : {}),
              ...(m.reasoningContent ? { reasoningContent: m.reasoningContent } : {}),
              ...(m.thoughtDurationMs !== undefined ? { thoughtDurationMs: m.thoughtDurationMs } : {}),
              ...(m.tokensPerSec !== undefined ? { tokensPerSec: m.tokensPerSec } : {}),
              ...(m.completionTokens !== undefined ? { completionTokens: m.completionTokens } : {}),
              ...(m.retrievalNote ? { retrievalNote: m.retrievalNote } : {}),
              badge: m.badge ?? {
                origin: 'on_device',
                provider: 'local',
                modelId: thread.activeModelId ?? M1_STARTER_MODEL.id,
              },
            };
          });
          const lastBadge = uiMsgs[uiMsgs.length - 1]?.badge;
          const isCloud = lastBadge?.origin === 'cloud';
          loadedThreads.push({
            id: thread.id,
            group: 'Today',
            title: thread.title,
            badge: isCloud ? `Cloud • ${lastBadge?.provider}` : 'On-device',
            time: 'Saved',
            modelLabel: thread.activeModelId ?? M1_STARTER_MODEL.displayName,
            isCloud,
            messages: uiMsgs,
          });
        }

        if (docsToIndex.length > 0) {
          await retriever.index(docsToIndex);
        }
        if (loadedThreads.length > 0) {
          hydratedChats = loadedThreads;
        }
      }
    } catch {
      // Keep graceful in-memory fallback if SQLite initialization fails in non-native tests
    }

    const recommendations = recommender.recommend(
      snapshot.profile,
      nextIntents,
      nextPrefersSpeed,
      persistedBenchmarks
    );
    const starterInstalled = isStarterModelInstalled();
    const installedGgufs = listInstalledGgufModels(persistedMmprojMap);
    const pausedDownloads = detectPausedCatalogDownloads(CURATED_CATALOG);

    set({
      m0Ready: true,
      onboardingCompleted: persistedOnboarding,
      intents: nextIntents,
      prefersSpeed: nextPrefersSpeed,
      pinnedMemory: persistedPinned,
      benchmarks: persistedBenchmarks,
      lastBenchmark: persistedBenchmarks[persistedBenchmarks.length - 1] ?? null,
      chats: hydratedChats,
      chatFileIds: hydratedChatFileIds,
      deviceProfile: snapshot.profile,
      deviceLabel:
        snapshot.modelName ??
        Device.modelName ??
        (Device.isDevice ? 'Android Handset' : 'Android Emulator'),
      ramTier: snapshot.ramTier,
      safeMemoryBudgetBytes: snapshot.safeMemoryBudgetBytes,
      freeStorageBytes: snapshot.profile.freeStorageBytes,
      totalStorageBytes: snapshot.totalStorageBytes,
      recommendations,
      starterInstalled,
      installedGgufs,
      downloads: pausedDownloads,
      hasGeminiKey: Boolean(geminiKey && geminiKey.trim().length > 0),
      hasGroqKey: Boolean(groqKey && groqKey.trim().length > 0),
      activeEngineSupportsVision: activeEngine.capabilities.vision,
    });
  },

  refreshDeviceProfile: async () => {
    const snapshot = await deviceProfiler.getSnapshot();
    const { intents, prefersSpeed, benchmarks } = get();
    const recommendations = recommender.recommend(
      snapshot.profile,
      intents,
      prefersSpeed,
      benchmarks
    );
    set({
      deviceProfile: snapshot.profile,
      deviceLabel:
        snapshot.modelName ??
        Device.modelName ??
        (Device.isDevice ? 'Android Handset' : 'Android Emulator'),
      ramTier: snapshot.ramTier,
      safeMemoryBudgetBytes: snapshot.safeMemoryBudgetBytes,
      freeStorageBytes: snapshot.profile.freeStorageBytes,
      totalStorageBytes: snapshot.totalStorageBytes,
      recommendations,
    });
  },

  completeOnboarding: async () => {
    await Promise.all([
      SecureStore.setItemAsync('raven_onboarding_done', '1').catch(() => undefined),
      repo.updateSettings({ onboardingCompleted: true }).catch(() => undefined),
    ]);
    set({ onboardingCompleted: true });
  },

  refreshInstalledModels: () => {
    set({
      starterInstalled: isStarterModelInstalled(),
      installedGgufs: listInstalledGgufModels(),
    });
  },

  openDrawer: () => set({ drawerOpen: true }),
  closeDrawer: () => set({ drawerOpen: false }),
  toggleDrawer: () => set((s) => ({ drawerOpen: !s.drawerOpen })),
  setDrawerSearch: (drawerSearch) => set({ drawerSearch }),

  showToast: (msg) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: msg });
    toastTimer = setTimeout(() => {
      set({ toastMessage: null });
    }, 2400);
  },

  createNewChat: () => {
    void realLocalEngine.stopAndWait();
    activeEngine.stop();
    lastLiveSessionKey = null;
    set({
      activeChatId: null,
      drawerOpen: false,
      isGenerating: false,
      isStopping: false,
      activeChatSummary: null,
      activeContextStats: null,
      pendingFiles: [],
      pendingImages: [],
    });
  },

  selectChat: (chatId) => {
    void realLocalEngine.stopAndWait();
    activeEngine.stop();
    const chat = get().chats.find((c) => c.id === chatId);
    if (chat) {
      const nextProvider: ProviderId = chat.isCloud
        ? /groq/i.test(chat.badge)
          ? 'groq'
          : 'gemini'
        : 'local';
      if (nextProvider === 'local' && get().localEngineReady) {
        activeEngine = realLocalEngine;
      } else {
        const cloudModelId =
          nextProvider === 'gemini'
            ? get().selectedGeminiModelId
            : nextProvider === 'groq'
              ? get().selectedGroqModelId
              : undefined;
        activeEngine = buildFallbackEngine(nextProvider, cloudModelId);
      }
      set({
        activeChatId: chatId,
        activeProvider: nextProvider,
        drawerOpen: false,
        isGenerating: false,
        isStopping: false,
        pendingFiles: [],
        pendingImages: [],
        activeEngineSupportsVision: activeEngine.capabilities.vision,
      });
    } else {
      set({
        activeChatId: chatId,
        drawerOpen: false,
        isGenerating: false,
        isStopping: false,
        pendingFiles: [],
        pendingImages: [],
      });
    }
    void get().refreshActiveContext(chatId);
  },

  deleteChat: async (chatId) => {
    if (get().activeChatId === chatId) {
      await realLocalEngine.stopAndWait().catch(() => undefined);
      activeEngine.stop();
    }
    sessionCoordinator.invalidateChat(chatId);
    if (lastLiveSessionKey?.startsWith(`${chatId}::`)) {
      lastLiveSessionKey = null;
    }

    try {
      const [msgs, chatFiles] = await Promise.all([
        repo.listMessages(chatId),
        repo.listFiles(chatId),
      ]);
      for (const m of msgs) {
        await retriever.deleteBySource('message', m.id);
      }
      for (const f of chatFiles) {
        await retriever.deleteBySource('file_chunk', f.id);
      }
      await repo.deleteChat(chatId);
    } catch {
      // Best-effort cleanup
    }

    const remainingChats = get().chats.filter((c) => c.id !== chatId);
    const deletingActive = get().activeChatId === chatId;
    const nextChatFileIds = { ...get().chatFileIds };
    delete nextChatFileIds[chatId];
    set({
      chats: remainingChats,
      chatFileIds: nextChatFileIds,
      ...(deletingActive
        ? {
            activeChatId: null,
            activeChatSummary: null,
            activeContextStats: null,
            isGenerating: false,
            isStopping: false,
          }
        : {}),
    });
    get().showToast('Chat deleted from device');
  },

  setEngineTarget: (provider, modelId) => {
    activeEngine.stop();
    if (provider === 'local' && get().localEngineReady) {
      activeEngine = realLocalEngine;
    } else {
      activeEngine = buildFallbackEngine(provider, modelId);
    }
    set({
      activeProvider: provider,
      activeModelId: modelId,
      ...(provider === 'gemini'
        ? { selectedGeminiModelId: modelId, activeMaxCtx: activeEngine.capabilities.maxCtx }
        : provider === 'groq'
          ? { selectedGroqModelId: modelId, activeMaxCtx: activeEngine.capabilities.maxCtx }
          : {}),
      isGenerating: false,
      activeEngineSupportsVision: activeEngine.capabilities.vision,
    });
  },

  dismissHybridBanner: () => set({ showHybridBanner: false }),

  toggleIntent: (intent) => {
    const current = get().intents;
    const exists = current.includes(intent);
    let next: UseCaseIntent[];
    if (exists) {
      next = current.length > 1 ? current.filter((i) => i !== intent) : current;
    } else if (current.length >= 3) {
      get().showToast('Pick up to 3 goals');
      return;
    } else {
      next = [...current, intent];
    }

    const profile = get().deviceProfile;
    const recommendations = profile
      ? recommender.recommend(profile, next, get().prefersSpeed, get().benchmarks)
      : get().recommendations;
    set({ intents: next, recommendations });
    void repo.updateSettings({ selectedIntents: next }).catch(() => undefined);
  },

  setPrefersSpeed: (prefersSpeed) => {
    const profile = get().deviceProfile;
    const recommendations = profile
      ? recommender.recommend(profile, get().intents, prefersSpeed, get().benchmarks)
      : get().recommendations;
    set({ prefersSpeed, recommendations });
    void repo.updateSettings({ prefersSpeed }).catch(() => undefined);
  },

  acceptCatalogLicense: (modelId) => {
    set((state) => ({
      acceptedLicenses: { ...state.acceptedLicenses, [modelId]: true },
    }));
  },

  preflightCatalogDownload: (entry, options) => {
    const accepted = options?.acceptedLicense ?? Boolean(get().acceptedLicenses[entry.id]);
    return downloadManager.preflight(entry, {
      ...options,
      acceptedLicense: accepted,
    });
  },

  startCatalogDownload: async (entry, options) => {
    const accepted = options?.acceptedLicense ?? Boolean(get().acceptedLicenses[entry.id]);
    const unsub = downloadManager.onProgress(entry.id, (progress) => {
      set((state) => ({
        downloads: { ...state.downloads, [entry.id]: progress },
      }));
    });
    try {
      await downloadManager.start(entry, {
        ...options,
        acceptedLicense: accepted,
      });
      const finalProgress = await downloadManager.getProgress(entry.id);
      if (finalProgress?.status === 'completed') {
        get().refreshInstalledModels();
        get().showToast(`${entry.displayName} verified (SHA-256) & ready`);
      } else if (finalProgress?.status === 'failed' && finalProgress.errorMessage) {
        get().showToast(finalProgress.errorMessage);
      }
    } finally {
      unsub();
    }
  },

  pauseCatalogDownload: async (modelId) => {
    await downloadManager.pause(modelId);
    const updated = await downloadManager.getProgress(modelId);
    if (updated) {
      set((state) => ({
        downloads: { ...state.downloads, [modelId]: updated },
      }));
    }
    get().showToast('Download paused (.part saved)');
  },

  resumeCatalogDownload: async (entry) => {
    const existing = await downloadManager.getProgress(entry.id);
    if (existing) {
      await get().startCatalogDownload(entry, {
        allowMobileData: true,
        acceptedLicense: true,
      });
      return;
    }
    await get().startCatalogDownload(entry, {
      allowMobileData: true,
      acceptedLicense: !entry.license.requiresAcceptance || Boolean(get().acceptedLicenses[entry.id]),
    });
  },

  cancelCatalogDownload: async (modelId) => {
    await downloadManager.cancel(modelId);
    set((state) => {
      const next = { ...state.downloads };
      delete next[modelId];
      return { downloads: next };
    });
    get().showToast('Download cancelled & .part deleted');
  },

  downloadAndLoadStarterModel: async () => {
    if (get().localLoadStatus === 'downloading' || get().localLoadStatus === 'loading') {
      return;
    }
    set({
      localLoadStatus: 'downloading',
      localLoadProgress: 0,
      localModelLabel: M1_STARTER_MODEL.displayName,
      localError: null,
    });
    try {
      const file = await downloadStarterModel((fraction) => {
        set({ localLoadProgress: fraction });
      });
      get().refreshInstalledModels();
      await loadIntoLocalEngine(
        M1_STARTER_MODEL.id,
        file.uri,
        M1_STARTER_MODEL.displayName,
        file.size,
        get,
        set
      );
      if (get().localEngineReady) {
        get().showToast('Starter GGUF verified & loaded into RAM');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({
        localLoadStatus: 'error',
        localLoadProgress: 0,
        localError: message,
      });
    }
  },

  cancelStarterModelDownload: () => {
    cancelStarterDownload();
    set({ localLoadStatus: 'unloaded', localLoadProgress: 0 });
    get().showToast('Download cancelled');
  },

  loadInstalledStarterModel: async () => {
    if (!isStarterModelInstalled()) {
      await get().downloadAndLoadStarterModel();
      return;
    }
    const file = getStarterModelFile();
    await loadIntoLocalEngine(
      M1_STARTER_MODEL.id,
      file.uri,
      M1_STARTER_MODEL.displayName,
      file.size,
      get,
      set
    );
    if (get().localEngineReady) {
      get().showToast('Loaded Qwen 2.5 0.5B');
    }
  },

  loadLocalModelRecord: async (record) => {
    await loadIntoLocalEngine(
      record.id,
      record.uri,
      record.displayName,
      record.sizeBytes,
      get,
      set,
      record.mmprojUri
    );
    if (get().localEngineReady) {
      get().showToast(
        realLocalEngine.capabilities.vision
          ? `Active model: ${record.displayName} (Vision enabled)`
          : `Active model: ${record.displayName}`
      );
    }
  },

  pickAndLoadLocalModel: async () => {
    try {
      const imported = await pickLocalGgufFile();
      if (!imported) return;
      get().refreshInstalledModels();
      await loadIntoLocalEngine(
        imported.id,
        imported.uri,
        imported.displayName,
        imported.sizeBytes,
        get,
        set,
        imported.mmprojUri
      );
      if (get().localEngineReady) {
        get().showToast(`Imported & loaded ${imported.displayName}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ localLoadStatus: 'error', localError: message });
      get().showToast(message);
    }
  },

  pairMmprojToModel: async (record) => {
    try {
      const paired = await pickLocalMmprojForModel(record.fileName);
      if (!paired) return;
      await repo
        .saveInstalledModel({
          id: record.id,
          catalogId: record.id,
          displayName: record.displayName,
          filePath: record.uri,
          mmprojPath: paired.mmprojUri,
          sha256: 'local',
          sizeBytes: record.sizeBytes,
          installedAt: Date.now(),
        })
        .catch(() => undefined);
      get().refreshInstalledModels();

      if (get().localEngineReady && get().activeModelId === record.id) {
        await loadIntoLocalEngine(
          record.id,
          record.uri,
          record.displayName,
          record.sizeBytes,
          get,
          set,
          paired.mmprojUri
        );
        if (get().localEngineReady) {
          get().showToast(
            realLocalEngine.capabilities.vision
              ? `Paired mmproj — ${record.displayName} Vision active`
              : `Paired mmproj with ${record.displayName} (vision unavailable for this GGUF)`
          );
          return;
        }
      }
      get().showToast(`Paired mmproj with ${record.displayName}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      get().showToast(message);
    }
  },

  unpairMmprojFromModel: async (record) => {
    removePairedMmprojFile(record.fileName);
    await repo
      .saveInstalledModel({
        id: record.id,
        catalogId: record.id,
        displayName: record.displayName,
        filePath: record.uri,
        mmprojPath: undefined,
        sha256: 'local',
        sizeBytes: record.sizeBytes,
        installedAt: Date.now(),
      })
      .catch(() => undefined);
    get().refreshInstalledModels();
    if (get().localEngineReady && get().activeModelId === record.id) {
      await loadIntoLocalEngine(
        record.id,
        record.uri,
        record.displayName,
        record.sizeBytes,
        get,
        set,
        undefined
      );
    }
    get().showToast(`Removed mmproj pairing from ${record.displayName}`);
  },

  unloadLocalModel: async () => {
    await realLocalEngine.unload();
    const provider = get().activeProvider;
    const cloudModelId =
      provider === 'gemini'
        ? get().selectedGeminiModelId
        : provider === 'groq'
          ? get().selectedGroqModelId
          : undefined;
    activeEngine = buildFallbackEngine(provider, cloudModelId);
    set({
      activeMaxCtx: 2048,
      localEngineReady: false,
      localLoadStatus: 'unloaded',
      localLoadProgress: 0,
      localModelLabel: null,
      activeEngineSupportsVision: activeEngine.capabilities.vision,
    });
    get().showToast('Model unloaded from RAM');
  },

  removeLocalModel: async (record) => {
    if (get().localEngineReady && get().activeModelId === record.id) {
      await get().unloadLocalModel();
    }
    deleteLocalModelFile(record.fileName);
    get().refreshInstalledModels();
    get().showToast('Deleted model from internal storage');
  },

  runLocalBenchmark: async () => {
    if (!get().localEngineReady || get().isRunningBench) return;
    set({ isRunningBench: true, localError: null });
    try {
      const result = await realLocalEngine.runBenchmark({
        totalRamBytes: get().deviceProfile?.totalRamBytes,
        deviceSocModel: get().deviceProfile?.socModel,
        thermalStatus: get().deviceProfile?.thermalStatus,
      });
      const updatedBenchmarks = [...get().benchmarks, result];
      await repo.saveBenchmark(result).catch(() => undefined);
      const profile = get().deviceProfile;
      const updatedRecs = profile
        ? recommender.recommend(profile, get().intents, get().prefersSpeed, updatedBenchmarks)
        : get().recommendations;
      set({
        lastBenchmark: result,
        benchmarks: updatedBenchmarks,
        recommendations: updatedRecs,
        isRunningBench: false,
      });
      if (result.decodeTokensPerSec < 3) {
        get().showToast(
          `Slow decode (${result.decodeTokensPerSec} tok/s < 3 tok/s) — fit adjusted toward Faster model`
        );
      } else {
        get().showToast(
          `Bench: ${result.decodeTokensPerSec} tok/s decode • ${result.promptTokensPerSec} tok/s prompt`
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ localError: message, isRunningBench: false });
      get().showToast(message);
    }
  },

  sendMessage: async (text) => {
    const queuedFiles = get().pendingFiles;
    const queuedImages = get().pendingImages;
    const rawTrimmed = text.trim();
    const hasAttachments = queuedFiles.length > 0 || queuedImages.length > 0;
    if ((!rawTrimmed && !hasAttachments) || get().isGenerating || get().isStopping) return;

    const trimmed =
      rawTrimmed ||
      (queuedImages.length > 0
        ? 'Please inspect the attached image.'
        : 'Summarize the key points from the attached document.');

    const { activeProvider, activeModelId, localEngineReady, localModelLabel } = get();
    const origin = activeProvider === 'local' ? 'on_device' : 'cloud';
    const privacyNote =
      activeProvider === 'gemini'
        ? GEMINI_FREE_TIER_MODELS.find((m) => m.id === activeModelId)?.privacyNote
        : activeProvider === 'groq'
          ? GROQ_FREE_TIER_DEFAULT_MODELS.find((m) => m.id === activeModelId)?.rateLimitNote
          : undefined;

    const modelLabel =
      activeProvider === 'local'
        ? localEngineReady
          ? localModelLabel ?? activeModelId
          : `${activeModelId} (mock)`
        : activeModelId;

    let targetChatId = get().activeChatId;
    if (!targetChatId) {
      targetChatId = `chat_${Date.now()}`;
      const newThread: ChatThreadItem = {
        id: targetChatId,
        group: 'Today',
        title: trimmed.slice(0, 34),
        badge: activeProvider === 'local' ? 'On-device' : `Cloud • ${activeProvider}`,
        time: 'Just now',
        modelLabel,
        isCloud: activeProvider !== 'local',
        messages: [],
      };
      set((state) => ({
        chats: [newThread, ...state.chats],
        activeChatId: targetChatId,
      }));
    }

    const attachmentNotes: string[] = queuedFiles.map((f) => `[File: ${f.name}]`);
    const displayUserContent =
      attachmentNotes.length > 0 && rawTrimmed
        ? `${attachmentNotes.join(' ')}\n${rawTrimmed}`
        : attachmentNotes.length > 0
          ? `${attachmentNotes.join(' ')}\n${trimmed}`
          : trimmed;

    const userMsg: UiChatMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: displayUserContent,
      ...(queuedImages.length > 0 ? { images: queuedImages } : {}),
      badge: { origin, provider: activeProvider, modelId: modelLabel },
    };

    const assistantId = `asst_${Date.now() + 1}`;
    const assistantMsg: UiChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      badge: { origin, provider: activeProvider, modelId: modelLabel, privacyNote },
    };

    set((state) => ({
      chats: state.chats.map((c) =>
        c.id === targetChatId
          ? { ...c, time: 'Just now', messages: [...c.messages, userMsg, assistantMsg] }
          : c
      ),
      pendingFiles: [],
      pendingImages: [],
      isGenerating: true,
    }));

    const startTime = Date.now();
    let tokenCount = 0;
    let reasoningStartTime: number | null = null;
    let thoughtDurationMs: number | undefined;
    let shouldSummariseAfter = false;
    let activePrefixSignature = '';

    try {
      await repo
        .createChatWithId(targetChatId, trimmed.slice(0, 34), activeModelId)
        .catch(() => undefined);

      // Persist and index newly attached documents once chat_id exists in SQLite
      const existingChatFileIds = get().chatFileIds[targetChatId] ?? [];
      const nextFileIdSet = new Set<string>(existingChatFileIds);
      for (const pf of queuedFiles) {
        const scopedFileRecord: StoredFileRecord = {
          ...pf.fileRecord,
          chatId: targetChatId,
        };
        const scopedDocs: RetrieverDocument[] = pf.retrieverDocs.map((doc) => ({
          ...doc,
          chatId: targetChatId,
        }));
        await repo.saveFileWithChunks(scopedFileRecord, scopedDocs);
        await retriever.index(scopedDocs);
        nextFileIdSet.add(pf.id);
      }
      const attachedFileIds = Array.from(nextFileIdSet);
      if (queuedFiles.length > 0) {
        set((state) => ({
          chatFileIds: {
            ...state.chatFileIds,
            [targetChatId]: attachedFileIds,
          },
        }));
      }

      // Resolve attached images: pass raw images when vision=true, or run on-device ML Kit OCR otherwise
      const resolvedImageContext = await resolveImageAttachmentContext({
        images: queuedImages,
        engine: activeEngine,
        modelLabel,
      });
      if (resolvedImageContext.errorMessage) {
        get().showToast(resolvedImageContext.errorMessage);
      }
      if (resolvedImageContext.ocrNotice) {
        set((state) => ({
          chats: state.chats.map((c) =>
            c.id === targetChatId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantId
                      ? { ...m, ocrNotice: resolvedImageContext.ocrNotice }
                      : m
                  ),
                }
              : c
          ),
        }));
      }

      const assembledPromptText = resolvedImageContext.ocrContextBlock
        ? `${resolvedImageContext.ocrContextBlock}\n\n${trimmed}`
        : trimmed;

      const bundle = await contextManager.assemble(
        {
          chatId: targetChatId,
          systemPrompt: getActiveSystemPrompt(get().thinkMode),
          userMessage: assembledPromptText,
          images: resolvedImageContext.imagesToSend,
          attachedFileIds: attachedFileIds.length > 0 ? attachedFileIds : undefined,
          outputReserveTokens: Math.min(512, get().maxOutputTokens),
        },
        activeEngine
      );
      shouldSummariseAfter = bundle.shouldScheduleSummarisation;
      activePrefixSignature = computePrefixSignature(activeModelId, bundle.messages);
      const liveKey = `${targetChatId}::${activeModelId}::${activePrefixSignature}`;

      set({
        activeContextStats: {
          usedTokens: bundle.usedTokens,
          budgetTokens: bundle.budgetTokens,
          retrievedCount: bundle.retrievedChunks.length,
          layerTokens: bundle.layerTokens,
        },
      });

      if (bundle.retrievedChunks.length > 0) {
        const note = `Recalled ${bundle.retrievedChunks.length} turn(s)`;
        set((state) => ({
          chats: state.chats.map((c) =>
            c.id === targetChatId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantId ? { ...m, retrievalNote: note } : m
                  ),
                }
              : c
          ),
        }));
      }

      // Only load disk KV prefix snapshot when resuming a cold/different chat rather
      // than clobbering llama.cpp's warm in-RAM KV cache on consecutive live turns.
      if (activeProvider === 'local' && localEngineReady && lastLiveSessionKey !== liveKey) {
        await sessionCoordinator.restoreIfMatching(
          realLocalEngine,
          targetChatId,
          activeModelId,
          activePrefixSignature
        );
      }

      const storedUser = await repo
        .appendMessage({
          chatId: targetChatId,
          role: 'user',
          content: trimmed,
          badge: userMsg.badge,
        })
        .catch(() => null);
      if (storedUser) {
        void retriever
          .index([
            {
              id: `msg_${storedUser.id}`,
              sourceType: 'message',
              sourceId: storedUser.id,
              chatId: targetChatId,
              text: formatIndexedTurnText('user', trimmed),
              createdAt: storedUser.createdAt,
            },
          ])
          .catch(() => undefined);
      }

      let acc = '';
      let reasoningAcc = '';
      const thinkEnabled = get().thinkMode;
      const maxTokens = get().maxOutputTokens;
      for await (const token of activeEngine.generate({
        modelId: activeModelId,
        maxTokens,
        enableThinking: thinkEnabled,
        thinkingBudgetTokens: thinkEnabled ? Math.max(64, Math.floor(maxTokens * 0.4)) : undefined,
        messages: bundle.messages,
      })) {
        let shouldUpdate = false;
        if (token.reasoningText) {
          if (reasoningStartTime === null) {
            reasoningStartTime = Date.now();
          }
          reasoningAcc += token.reasoningText;
          tokenCount += 1;
          shouldUpdate = true;
        }
        if (token.text) {
          if (reasoningStartTime !== null && thoughtDurationMs === undefined) {
            thoughtDurationMs = Math.max(100, Date.now() - reasoningStartTime);
          }
          acc += token.text;
          tokenCount += 1;
          shouldUpdate = true;
        }
        if (shouldUpdate) {
          const elapsedSec = Math.max(0.05, (Date.now() - startTime) / 1000);
          const tps = Number((tokenCount / elapsedSec).toFixed(1));
          set((state) => ({
            chats: state.chats.map((c) =>
              c.id === targetChatId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantId
                        ? {
                            ...m,
                            content: acc,
                            ...(reasoningAcc ? { reasoningContent: reasoningAcc } : {}),
                            ...(thoughtDurationMs !== undefined ? { thoughtDurationMs } : {}),
                            tokensPerSec: tps,
                            completionTokens: tokenCount,
                          }
                        : m
                    ),
                  }
                : c
            ),
          }));
        }
        if (token.done) {
          if (reasoningStartTime !== null && thoughtDurationMs === undefined) {
            thoughtDurationMs = Math.max(100, Date.now() - reasoningStartTime);
          }
          if (token.usage?.completionTokens || thoughtDurationMs !== undefined) {
            const elapsedSec = Math.max(0.05, (Date.now() - startTime) / 1000);
            const finalTokens = token.usage?.completionTokens ?? tokenCount;
            const finalTps = Number((finalTokens / elapsedSec).toFixed(1));
            set((state) => ({
              chats: state.chats.map((c) =>
                c.id === targetChatId
                  ? {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantId
                          ? {
                              ...m,
                              ...(thoughtDurationMs !== undefined ? { thoughtDurationMs } : {}),
                              tokensPerSec: finalTps,
                              completionTokens: finalTokens,
                            }
                          : m
                      ),
                    }
                  : c
              ),
            }));
          }
        }
      }

      if (acc.trim().length > 0) {
        const finalChat = get().chats.find((c) => c.id === targetChatId);
        const finalAsstUi = finalChat?.messages.find((m) => m.id === assistantId);
        const storedAsst = await repo
          .appendMessage({
            chatId: targetChatId,
            role: 'assistant',
            content: acc,
            reasoningContent: reasoningAcc || undefined,
            thoughtDurationMs,
            tokensPerSec: finalAsstUi?.tokensPerSec,
            completionTokens: finalAsstUi?.completionTokens ?? tokenCount,
            retrievalNote: finalAsstUi?.retrievalNote,
            badge: assistantMsg.badge,
            tokenCount,
          })
          .catch(() => null);
        if (storedAsst) {
          void retriever
            .index([
              {
                id: `msg_${storedAsst.id}`,
                sourceType: 'message',
                sourceId: storedAsst.id,
                chatId: targetChatId,
                text: formatIndexedTurnText('assistant', acc),
                createdAt: storedAsst.createdAt,
              },
            ])
            .catch(() => undefined);
        }
        if (activeProvider === 'local' && localEngineReady && activePrefixSignature) {
          const liveKey = `${targetChatId}::${activeModelId}::${activePrefixSignature}`;
          const isNewPrefixSession = lastLiveSessionKey !== liveKey;
          lastLiveSessionKey = liveKey;
          if (isNewPrefixSession) {
            const prefixTokenSize =
              bundle.layerTokens.system + bundle.layerTokens.pinned + bundle.layerTokens.summary;
            void sessionCoordinator.snapshotPrefix(
              realLocalEngine,
              targetChatId,
              activeModelId,
              activePrefixSignature,
              prefixTokenSize
            );
          }
        }
        if (shouldSummariseAfter) {
          // Run deterministic rolling compression right away so native llama.rn never collides on "Context is busy"
          void rollingSummariser.summariseChat(targetChatId).then((summary) => {
            if (summary && get().activeChatId === targetChatId) {
              set({ activeChatSummary: summary });
            }
          });
        }
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const friendly = /context is busy/i.test(rawMsg)
        ? 'Engine was still finishing the previous step — tap Send again in a moment.'
        : `Error: ${rawMsg}`;
      set((state) => ({
        chats: state.chats.map((c) =>
          c.id === targetChatId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantId ? { ...m, content: friendly } : m
                ),
              }
            : c
        ),
      }));
    } finally {
      set({ isGenerating: false, isStopping: false });
    }
  },

  attachDocumentFile: async () => {
    if (get().isAttaching) return;
    set({ isAttaching: true });
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'text/plain',
          'text/markdown',
          'text/csv',
          '*/*',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      const fileName = asset.name || 'document';
      const pickedFile = new File(asset.uri);
      const buffer = await pickedFile.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      const parsed = parseFileBytes({
        fileName,
        bytes,
        mimeType: asset.mimeType ?? undefined,
      });

      if (parsed.status !== 'ok') {
        get().showToast(parsed.message ?? 'Could not attach that file.');
        return;
      }

      const fileId = `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const chunkResult = chunkSections(parsed.sections, {
        fileId,
        fileName,
        maxTokens: 320,
        overlapTokens: 48,
      });

      const createdAt = Date.now();
      const fileRecord: StoredFileRecord = {
        id: fileId,
        chatId: get().activeChatId ?? undefined,
        name: fileName,
        mimeType: parsed.mimeType,
        sizeBytes: parsed.sizeBytes,
        status: parsed.status,
        chunkCount: chunkResult.chunks.length,
        createdAt,
      };

      const retrieverDocs: RetrieverDocument[] = chunkResult.chunks.map((c) => {
        const label = typeof c.metadata?.label === 'string' ? c.metadata.label : undefined;
        return {
          ...c,
          metadata: {
            ...(c.metadata ?? {}),
            ...(label ? { label } : {}),
          },
        };
      });

      set((state) => ({
        pendingFiles: [
          ...state.pendingFiles,
          {
            id: fileId,
            name: fileName,
            mimeType: parsed.mimeType,
            sizeBytes: parsed.sizeBytes,
            chunkCount: chunkResult.chunks.length,
            fileRecord,
            retrieverDocs,
          },
        ],
      }));
      get().showToast(`Attached ${fileName} (${chunkResult.chunks.length} chunks)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to read document.';
      get().showToast(msg);
    } finally {
      set({ isAttaching: false });
    }
  },

  attachImageFromLibrary: async () => {
    if (get().isAttaching) return;
    set({ isAttaching: true });
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        get().showToast('Photo library permission is required to attach images.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (res.canceled || !res.assets || res.assets.length === 0) {
        return;
      }
      const asset = res.assets[0];
      const prepared = await prepareResizedImageAttachment({
        uri: asset.uri,
        width: asset.width,
        height: asset.height,
      });
      set((state) => ({ pendingImages: [...state.pendingImages, prepared] }));
      get().showToast('Image attached');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to attach image.';
      get().showToast(msg);
    } finally {
      set({ isAttaching: false });
    }
  },

  attachImageFromCamera: async () => {
    if (get().isAttaching) return;
    set({ isAttaching: true });
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        get().showToast('Camera permission is required to capture a photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (res.canceled || !res.assets || res.assets.length === 0) {
        return;
      }
      const asset = res.assets[0];
      const prepared = await prepareResizedImageAttachment({
        uri: asset.uri,
        width: asset.width,
        height: asset.height,
      });
      set((state) => ({ pendingImages: [...state.pendingImages, prepared] }));
      get().showToast('Photo attached');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to capture photo.';
      get().showToast(msg);
    } finally {
      set({ isAttaching: false });
    }
  },

  removePendingFile: (fileId) =>
    set((state) => ({
      pendingFiles: state.pendingFiles.filter((f) => f.id !== fileId),
    })),

  removePendingImage: (uri) =>
    set((state) => ({
      pendingImages: state.pendingImages.filter((img) => img.uri !== uri),
    })),

  stopGenerating: async () => {
    if (get().isStopping) return;
    set({ isStopping: true });
    activeEngine.stop();
    await realLocalEngine.stopAndWait().catch(() => undefined);
    set({ isGenerating: false, isStopping: false });
  },

  refreshActiveContext: async (chatIdOverride) => {
    const targetId = chatIdOverride === undefined ? get().activeChatId : chatIdOverride;
    if (!targetId) {
      set({ activeChatSummary: null, activeContextStats: null });
      return;
    }
    try {
      const [summary, bundle] = await Promise.all([
        repo.getSummary(targetId),
        contextManager.assemble(
          {
            chatId: targetId,
            systemPrompt: getActiveSystemPrompt(get().thinkMode),
            userMessage: '',
            outputReserveTokens: Math.min(512, get().maxOutputTokens),
          },
          activeEngine
        ),
      ]);
      set({
        activeChatSummary: summary,
        activeContextStats: {
          usedTokens: bundle.usedTokens,
          budgetTokens: bundle.budgetTokens,
          retrievedCount: bundle.retrievedChunks.length,
          layerTokens: bundle.layerTokens,
        },
      });
    } catch {
      // Keep graceful fallback
    }
  },

  summariseActiveChatNow: async () => {
    const targetId = get().activeChatId;
    if (!targetId) {
      get().showToast('Open or send a chat first to build a summary');
      return;
    }
    const summary = await rollingSummariser.summariseChat(targetId);
    if (summary) {
      set({ activeChatSummary: summary });
      await get().refreshActiveContext(targetId);
      get().showToast('Rolling summary updated');
    } else {
      get().showToast('Not enough older turns yet — all messages still fit cleanly');
    }
  },

  addPinnedMemory: (text) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    set((s) => ({ pinnedMemory: [...s.pinnedMemory, trimmed] }));
    sessionCoordinator.invalidateAll();
    lastLiveSessionKey = null;
    void repo
      .upsertMemoryItem({
        id: `mem_${Date.now()}`,
        content: trimmed,
        enabled: true,
      })
      .then(() => get().refreshActiveContext())
      .catch(() => undefined);
  },

  removePinnedMemory: (index) => {
    const targetText = get().pinnedMemory[index];
    set((s) => ({
      pinnedMemory: s.pinnedMemory.filter((_, idx) => idx !== index),
    }));
    sessionCoordinator.invalidateAll();
    lastLiveSessionKey = null;
    if (targetText) {
      void repo
        .listMemoryItems()
        .then(async (items) => {
          const match = items.find((m) => m.content === targetText);
          if (match) await repo.deleteMemoryItem(match.id);
          await get().refreshActiveContext();
        })
        .catch(() => undefined);
    }
  },

  toggleOriginalTurns: () => set((s) => ({ showOriginalTurns: !s.showOriginalTurns })),
  toggleLocalFirst: () => set((s) => ({ localFirst: !s.localFirst })),
  toggleThinkMode: () => {
    const next = !get().thinkMode;
    set({ thinkMode: next });
    get().showToast(next ? 'Think mode ON (deeper reasoning)' : 'Think mode OFF (faster replies)');
  },
  openModelSheet: () => set({ showModelSheet: true, drawerOpen: false }),
  closeModelSheet: () => set({ showModelSheet: false }),
  setMaxOutputTokens: (maxOutputTokens) => set({ maxOutputTokens }),

  setSelectedCloudModel: (provider, modelId) => {
    set(
      provider === 'gemini'
        ? { selectedGeminiModelId: modelId }
        : { selectedGroqModelId: modelId }
    );
    if (get().activeProvider === provider) {
      get().setEngineTarget(provider, modelId);
    }
  },

  saveProviderApiKey: async (provider, key) => {
    const trimmed = key.trim();
    if (!trimmed) {
      get().showToast('Enter a valid API key first');
      return;
    }
    const storeKey = provider === 'gemini' ? 'raven_byok_gemini' : 'raven_byok_groq';
    await SecureStore.setItemAsync(storeKey, trimmed);
    cachedCloudKeys[provider] = trimmed;
    set(provider === 'gemini' ? { hasGeminiKey: true } : { hasGroqKey: true });

    if (get().activeProvider === provider) {
      const modelId =
        provider === 'gemini' ? get().selectedGeminiModelId : get().selectedGroqModelId;
      activeEngine = buildFallbackEngine(provider, modelId);
      set({ activeEngineSupportsVision: activeEngine.capabilities.vision });
    }
    get().showToast(
      `${provider === 'gemini' ? 'Gemini' : 'Groq'} key saved in Android Keystore & ready`
    );
  },

  verifyProviderApiKey: async (provider) => {
    const apiKey = cachedCloudKeys[provider];
    const res = await validateRemoteApiKey({ provider, apiKey });
    if (res.ok) {
      get().showToast(`${provider === 'gemini' ? 'Gemini' : 'Groq'} API key verified ✓`);
      return true;
    }
    get().showToast(res.error ?? 'API key verification failed');
    return false;
  },

  clearProviderApiKey: async (provider) => {
    const storeKey = provider === 'gemini' ? 'raven_byok_gemini' : 'raven_byok_groq';
    await SecureStore.deleteItemAsync(storeKey);
    cachedCloudKeys[provider] = '';
    set(provider === 'gemini' ? { hasGeminiKey: false } : { hasGroqKey: false });
    if (get().activeProvider === provider) {
      const modelId =
        provider === 'gemini' ? get().selectedGeminiModelId : get().selectedGroqModelId;
      activeEngine = buildFallbackEngine(provider, modelId);
    }
    get().showToast(`${provider === 'gemini' ? 'Gemini' : 'Groq'} API key cleared`);
  },

  toggleMcpServer: (index) =>
    set((s) => ({
      mcpServers: s.mcpServers.map((srv, idx) =>
        idx === index ? { ...srv, active: !srv.active } : srv
      ),
    })),

  toggleOfflineTool: (index) =>
    set((s) => ({
      offlineTools: s.offlineTools.map((tool, idx) =>
        idx === index ? { ...tool, on: !tool.on } : tool
      ),
    })),

  openMcpSheet: () => set({ showMcpSheet: true, drawerOpen: false }),
  closeMcpSheet: () => set({ showMcpSheet: false }),
  approveMcpDemo: () => {
    set({ showMcpSheet: false });
    get().showToast('MCP write action approved & logged locally');
  },
}));
