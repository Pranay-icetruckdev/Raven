import { create } from 'zustand';
import * as Device from 'expo-device';
import { Paths } from 'expo-file-system';
import type {
  BenchmarkResult,
  CatalogEntry,
  ChatEngine,
  DeviceProfile,
  DownloadProgress,
  MessageBadge,
  ProviderId,
  Recommendation,
  UseCaseIntent,
} from '@raven/contracts';
import {
  GEMINI_FREE_TIER_MODELS,
  GROQ_FREE_TIER_DEFAULT_MODELS,
} from '@raven/contracts';
import {
  MOCK_DEVICE_PROFILES,
  MockChatEngine,
  MockChatRepository,
  MockDownloadManager,
  MockRecommender,
} from '@raven/contracts/mocks';
import { LocalEngine } from '@raven/engine-local';
import {
  M1_STARTER_MODEL,
  cancelStarterDownload,
  deleteLocalModelFile,
  downloadStarterModel,
  getStarterModelFile,
  isStarterModelInstalled,
  listInstalledGgufModels,
  pickLocalGgufFile,
  type LocalGgufRecord,
} from '@/services/m1LocalModel';

export interface UiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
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

export type LocalLoadStatus = 'unloaded' | 'downloading' | 'loading' | 'ready' | 'error';

interface RavenState {
  // Navigation & overlay state
  drawerOpen: boolean;
  drawerSearch: string;
  showMcpSheet: boolean;
  toastMessage: string | null;

  // Chat workspace state
  chats: ChatThreadItem[];
  activeChatId: string | null;
  activeProvider: ProviderId;
  activeModelId: string;
  isGenerating: boolean;
  showHybridBanner: boolean;

  // Device, Onboarding & Recommender state
  intents: UseCaseIntent[];
  prefersSpeed: boolean;
  deviceProfile: DeviceProfile | null;
  deviceLabel: string;
  freeStorageBytes: number;
  totalStorageBytes: number;
  recommendations: Recommendation[];
  downloads: Record<string, DownloadProgress>;

  // M1 real local inference state
  installedGgufs: LocalGgufRecord[];
  localEngineReady: boolean;
  localLoadStatus: LocalLoadStatus;
  localLoadProgress: number;
  localModelLabel: string | null;
  localError: string | null;
  starterInstalled: boolean;
  lastBenchmark: BenchmarkResult | null;

  // Context & Memory state (Prototype 06)
  pinnedMemory: string[];
  showOriginalTurns: boolean;

  // Settings & MCP state (Prototype 07)
  isGuest: boolean;
  localFirst: boolean;
  mcpServers: Array<{ name: string; url: string; active: boolean }>;
  offlineTools: Array<{ name: string; on: boolean }>;

  // Actions
  initM0: () => Promise<void>;
  refreshInstalledModels: () => void;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  setDrawerSearch: (q: string) => void;
  showToast: (msg: string) => void;

  createNewChat: () => void;
  selectChat: (chatId: string) => void;
  setEngineTarget: (provider: ProviderId, modelId: string) => void;
  dismissHybridBanner: () => void;

  toggleIntent: (intent: UseCaseIntent) => void;
  setPrefersSpeed: (prefersSpeed: boolean) => void;
  startMockDownload: (entry: CatalogEntry) => Promise<void>;

  downloadAndLoadStarterModel: () => Promise<void>;
  cancelStarterModelDownload: () => void;
  loadInstalledStarterModel: () => Promise<void>;
  loadLocalModelRecord: (record: LocalGgufRecord) => Promise<void>;
  pickAndLoadLocalModel: () => Promise<void>;
  unloadLocalModel: () => Promise<void>;
  removeLocalModel: (record: LocalGgufRecord) => Promise<void>;
  runLocalBenchmark: () => Promise<void>;

  sendMessage: (text: string) => Promise<void>;
  stopGenerating: () => void;

  addPinnedMemory: (text: string) => void;
  removePinnedMemory: (index: number) => void;
  toggleOriginalTurns: () => void;

  toggleLocalFirst: () => void;
  toggleMcpServer: (index: number) => void;
  toggleOfflineTool: (index: number) => void;
  openMcpSheet: () => void;
  closeMcpSheet: () => void;
  approveMcpDemo: () => void;
}

const repo = new MockChatRepository();
const recommender = new MockRecommender();
const downloadManager = new MockDownloadManager();
const realLocalEngine = new LocalEngine();

let activeEngine: ChatEngine = new MockChatEngine({ kind: 'local', provider: 'local' });
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function buildFallbackEngine(provider: ProviderId): ChatEngine {
  if (provider === 'local') {
    return new MockChatEngine({ kind: 'local', provider: 'local' });
  }
  return new MockChatEngine({
    kind: 'remote',
    provider,
    capabilities: { vision: true, tools: true, maxCtx: 131_072 },
  });
}

function readRealDeviceSnapshot(): {
  profile: DeviceProfile;
  deviceLabel: string;
  freeStorageBytes: number;
  totalStorageBytes: number;
} {
  const base = MOCK_DEVICE_PROFILES.low4Gb!;
  const totalRamBytes =
    typeof Device.totalMemory === 'number' && Device.totalMemory > 0
      ? Device.totalMemory
      : base.totalRamBytes;

  let freeStorageBytes = base.freeStorageBytes;
  let totalStorageBytes = 64 * 1024 * 1024 * 1024;
  try {
    if (typeof Paths.availableDiskSpace === 'number' && Paths.availableDiskSpace > 0) {
      freeStorageBytes = Paths.availableDiskSpace;
    }
    if (typeof Paths.totalDiskSpace === 'number' && Paths.totalDiskSpace > 0) {
      totalStorageBytes = Paths.totalDiskSpace;
    }
  } catch {
    // Fallback to mock storage metrics on web.
  }

  const abi =
    Device.supportedCpuArchitectures && Device.supportedCpuArchitectures.length > 0
      ? Device.supportedCpuArchitectures
      : base.abi;

  const profile: DeviceProfile = {
    ...base,
    totalRamBytes,
    availRamBytes: Math.round(totalRamBytes * 0.58),
    freeStorageBytes,
    abi,
    socModel: Device.modelName ?? base.socModel,
  };

  return {
    profile,
    deviceLabel: Device.modelName ?? (Device.isDevice ? 'Android Handset' : 'Android Emulator'),
    freeStorageBytes,
    totalStorageBytes,
  };
}

const INITIAL_CHATS: ChatThreadItem[] = [
  {
    id: 'rb_tree',
    group: 'Today',
    title: 'C++ Red-Black Tree Rotations',
    badge: 'On-device',
    time: 'Sample',
    modelLabel: 'Qwen 2.5 0.5B',
    isCloud: false,
    messages: [
      {
        id: 'sample_u1',
        role: 'user',
        content: 'Write a clean left-rotate helper for a C++ Red-Black Tree node.',
        badge: { origin: 'on_device', provider: 'local', modelId: M1_STARTER_MODEL.id },
      },
      {
        id: 'sample_a1',
        role: 'assistant',
        content:
          'Here is a minimal left-rotation preserving parent pointers and root updates:\n```cpp\nvoid rotateLeft(Node*& root, Node* x) {\n  Node* y = x->right;\n  x->right = y->left;\n  if (y->left) y->left->parent = x;\n  y->parent = x->parent;\n  if (!x->parent) root = y;\n  else if (x == x->parent->left) x->parent->left = y;\n  else x->parent->right = y;\n  y->left = x;\n  x->parent = y;\n}\n```',
        badge: { origin: 'on_device', provider: 'local', modelId: M1_STARTER_MODEL.id },
        tokensPerSec: 11.4,
        completionTokens: 142,
      },
    ],
  },
  {
    id: 'whiteboard_ocr',
    group: 'Today',
    title: 'Whiteboard Lecture Notes (OCR)',
    badge: 'On-device • OCR',
    time: 'Sample',
    modelLabel: 'Qwen 2.5 0.5B',
    isCloud: false,
    messages: [
      {
        id: 'ocr_u1',
        role: 'user',
        content: 'Clean up the equations from this lecture board photo.',
        badge: { origin: 'on_device', provider: 'local', modelId: M1_STARTER_MODEL.id },
      },
      {
        id: 'ocr_a1',
        role: 'assistant',
        ocrNotice: 'Text extracted via ML Kit OCR — text-only model cannot view photo details',
        content:
          'Cleaned equations from extracted text:\n• Bayes’ Rule: P(A|B) = P(B|A) · P(A) / P(B)\n• Chain Rule: P(A ∩ B) = P(A|B) · P(B)',
        badge: { origin: 'on_device', provider: 'local', modelId: M1_STARTER_MODEL.id },
        tokensPerSec: 11.9,
        completionTokens: 94,
      },
    ],
  },
  {
    id: 'cloud_mcp',
    group: 'Yesterday',
    title: 'Cloud Refactor + GitHub MCP',
    badge: 'Cloud • Gemini',
    time: 'Sample',
    modelLabel: 'gemini-4-hydrogen',
    isCloud: true,
    messages: [
      {
        id: 'mcp_u1',
        role: 'user',
        content: 'Open a GitHub issue to track Q8 KV cache verification on Snapdragon 8s Gen 3.',
        badge: { origin: 'cloud', provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      },
      {
        id: 'mcp_a1',
        role: 'assistant',
        mcpLog: 'MCP Executed: github-mcp / create_issue → #418 Created',
        content:
          'Issue #418 ("Verify Q8 KV cache on Snapdragon 8s Gen 3") has been created in raven-mobile after your approval.',
        badge: { origin: 'cloud', provider: 'gemini', modelId: 'gemini-4-hydrogen' },
        tokensPerSec: 48.2,
        completionTokens: 64,
      },
    ],
  },
];

async function loadIntoLocalEngine(
  modelId: string,
  modelPath: string,
  displayName: string,
  set: (partial: Partial<RavenState>) => void
): Promise<void> {
  set({
    localLoadStatus: 'loading',
    localLoadProgress: 0,
    localError: null,
  });

  try {
    await realLocalEngine.load({
      modelId,
      modelPath,
      nCtx: M1_STARTER_MODEL.nCtx,
      nThreads: 4,
      nBatch: 512,
      nGpuLayers: 0,
      useMmap: true,
      onProgress: (progress) => {
        set({ localLoadProgress: Math.min(1, Math.max(0, progress / 100)) });
      },
    });
    activeEngine = realLocalEngine;
    set({
      activeProvider: 'local',
      activeModelId: modelId,
      localEngineReady: true,
      localLoadStatus: 'ready',
      localLoadProgress: 1,
      localModelLabel: displayName,
      localError: null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    activeEngine = buildFallbackEngine('local');
    set({
      localEngineReady: false,
      localLoadStatus: 'error',
      localLoadProgress: 0,
      localError: message,
    });
  }
}

export const useRavenStore = create<RavenState>((set, get) => ({
  drawerOpen: false,
  drawerSearch: '',
  showMcpSheet: false,
  toastMessage: null,

  chats: INITIAL_CHATS,
  activeChatId: null,
  activeProvider: 'local',
  activeModelId: M1_STARTER_MODEL.id,
  isGenerating: false,
  showHybridBanner: true,

  intents: ['chatting', 'coding', 'study'],
  prefersSpeed: true,
  deviceProfile: null,
  deviceLabel: 'Scanning...',
  freeStorageBytes: 0,
  totalStorageBytes: 0,
  recommendations: [],
  downloads: {},

  installedGgufs: [],
  localEngineReady: false,
  localLoadStatus: 'unloaded',
  localLoadProgress: 0,
  localModelLabel: null,
  localError: null,
  starterInstalled: false,
  lastBenchmark: null,

  pinnedMemory: ['CS student', 'Answer concisely', 'Prefer TypeScript & C++20'],
  showOriginalTurns: false,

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
    const snapshot = readRealDeviceSnapshot();
    const { intents, prefersSpeed } = get();
    const recommendations = recommender.recommend(snapshot.profile, intents, prefersSpeed);
    const starterInstalled = isStarterModelInstalled();
    const installedGgufs = listInstalledGgufModels();
    await repo.createChat('M1 Local Chat');
    set({
      deviceProfile: snapshot.profile,
      deviceLabel: snapshot.deviceLabel,
      freeStorageBytes: snapshot.freeStorageBytes,
      totalStorageBytes: snapshot.totalStorageBytes,
      recommendations,
      starterInstalled,
      installedGgufs,
    });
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
    activeEngine.stop();
    set({ activeChatId: null, drawerOpen: false, isGenerating: false });
  },

  selectChat: (chatId) => {
    activeEngine.stop();
    const chat = get().chats.find((c) => c.id === chatId);
    if (chat) {
      const nextProvider: ProviderId = chat.isCloud ? 'gemini' : 'local';
      if (nextProvider === 'local' && get().localEngineReady) {
        activeEngine = realLocalEngine;
      } else {
        activeEngine = buildFallbackEngine(nextProvider);
      }
      set({
        activeChatId: chatId,
        activeProvider: nextProvider,
        drawerOpen: false,
        isGenerating: false,
      });
    } else {
      set({ activeChatId: chatId, drawerOpen: false, isGenerating: false });
    }
  },

  setEngineTarget: (provider, modelId) => {
    activeEngine.stop();
    if (provider === 'local' && get().localEngineReady) {
      activeEngine = realLocalEngine;
    } else {
      activeEngine = buildFallbackEngine(provider);
    }
    set({ activeProvider: provider, activeModelId: modelId, isGenerating: false });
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
      ? recommender.recommend(profile, next, get().prefersSpeed)
      : get().recommendations;
    set({ intents: next, recommendations });
  },

  setPrefersSpeed: (prefersSpeed) => {
    const profile = get().deviceProfile;
    const recommendations = profile
      ? recommender.recommend(profile, get().intents, prefersSpeed)
      : get().recommendations;
    set({ prefersSpeed, recommendations });
  },

  startMockDownload: async (entry) => {
    const unsub = downloadManager.onProgress(entry.id, (progress) => {
      set((state) => ({
        downloads: { ...state.downloads, [entry.id]: progress },
      }));
    });
    try {
      await downloadManager.start(entry, {
        allowMobileData: true,
        acceptedLicense: true,
      });
    } finally {
      unsub();
    }
  },

  downloadAndLoadStarterModel: async () => {
    if (get().localLoadStatus === 'downloading' || get().localLoadStatus === 'loading') {
      return;
    }
    set({ localLoadStatus: 'downloading', localLoadProgress: 0, localError: null });
    try {
      const file = await downloadStarterModel((fraction) => {
        set({ localLoadProgress: fraction });
      });
      get().refreshInstalledModels();
      await loadIntoLocalEngine(
        M1_STARTER_MODEL.id,
        file.uri,
        M1_STARTER_MODEL.displayName,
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
      set
    );
    if (get().localEngineReady) {
      get().showToast('Loaded Qwen 2.5 0.5B');
    }
  },

  loadLocalModelRecord: async (record) => {
    await loadIntoLocalEngine(record.id, record.uri, record.displayName, set);
    if (get().localEngineReady) {
      get().showToast(`Active model: ${record.displayName}`);
    }
  },

  pickAndLoadLocalModel: async () => {
    try {
      const imported = await pickLocalGgufFile();
      if (!imported) return;
      get().refreshInstalledModels();
      await loadIntoLocalEngine(imported.id, imported.uri, imported.displayName, set);
      if (get().localEngineReady) {
        get().showToast(`Imported & loaded ${imported.displayName}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ localLoadStatus: 'error', localError: message });
      get().showToast(message);
    }
  },

  unloadLocalModel: async () => {
    await realLocalEngine.unload();
    activeEngine = buildFallbackEngine(get().activeProvider);
    set({
      localEngineReady: false,
      localLoadStatus: 'unloaded',
      localLoadProgress: 0,
      localModelLabel: null,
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
    if (!get().localEngineReady) return;
    try {
      const result = await realLocalEngine.runBenchmark({
        totalRamBytes: get().deviceProfile?.totalRamBytes,
        deviceSocModel: get().deviceProfile?.socModel,
        thermalStatus: get().deviceProfile?.thermalStatus,
      });
      set({ lastBenchmark: result });
      get().showToast(
        `Bench: ${result.decodeTokensPerSec} tok/s decode • ${result.promptTokensPerSec} tok/s prompt`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ localError: message });
    }
  },

  sendMessage: async (text) => {
    const trimmed = text.trim();
    if (!trimmed || get().isGenerating) return;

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

    const userMsg: UiChatMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: trimmed,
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
      isGenerating: true,
    }));

    const startTime = Date.now();
    let tokenCount = 0;

    try {
      const currentChat = get().chats.find((c) => c.id === targetChatId);
      const history = (currentChat?.messages ?? [])
        .filter((m) => m.id !== assistantId)
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content }));

      let acc = '';
      for await (const token of activeEngine.generate({
        modelId: activeModelId,
        maxTokens: 256,
        messages: [
          {
            role: 'system',
            content: 'You are Raven, a concise, helpful offline-first mobile AI assistant.',
          },
          ...history,
        ],
      })) {
        if (token.text) {
          acc += token.text;
          tokenCount += 1;
          const elapsedSec = Math.max(0.05, (Date.now() - startTime) / 1000);
          const tps = Number((tokenCount / elapsedSec).toFixed(1));
          set((state) => ({
            chats: state.chats.map((c) =>
              c.id === targetChatId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantId
                        ? { ...m, content: acc, tokensPerSec: tps, completionTokens: tokenCount }
                        : m
                    ),
                  }
                : c
            ),
          }));
        }
        if (token.done && token.usage?.completionTokens) {
          const elapsedSec = Math.max(0.05, (Date.now() - startTime) / 1000);
          const finalTps = Number((token.usage.completionTokens / elapsedSec).toFixed(1));
          set((state) => ({
            chats: state.chats.map((c) =>
              c.id === targetChatId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantId
                        ? {
                            ...m,
                            tokensPerSec: finalTps,
                            completionTokens: token.usage?.completionTokens,
                          }
                        : m
                    ),
                  }
                : c
            ),
          }));
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set((state) => ({
        chats: state.chats.map((c) =>
          c.id === targetChatId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantId ? { ...m, content: `Error: ${msg}` } : m
                ),
              }
            : c
        ),
      }));
    } finally {
      set({ isGenerating: false });
    }
  },

  stopGenerating: () => {
    activeEngine.stop();
    set({ isGenerating: false });
  },

  addPinnedMemory: (text) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    set((s) => ({ pinnedMemory: [...s.pinnedMemory, trimmed] }));
  },

  removePinnedMemory: (index) => {
    set((s) => ({
      pinnedMemory: s.pinnedMemory.filter((_, idx) => idx !== index),
    }));
  },

  toggleOriginalTurns: () => set((s) => ({ showOriginalTurns: !s.showOriginalTurns })),
  toggleLocalFirst: () => set((s) => ({ localFirst: !s.localFirst })),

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
    set({ showMcpSheet: false, activeChatId: 'cloud_mcp' });
    get().showToast('MCP write action approved & logged locally');
  },
}));
