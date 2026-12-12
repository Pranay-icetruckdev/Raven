import { create } from 'zustand';
import type {
  BenchmarkResult,
  CatalogEntry,
  ChatEngine,
  DeviceProfile,
  DownloadProgress,
  MessageBadge,
  ProviderId,
  Recommendation,
  UseCaseIntent
} from '@raven/contracts';
import {
  GEMINI_FREE_TIER_MODELS,
  GROQ_FREE_TIER_DEFAULT_MODELS
} from '@raven/contracts';
import {
  MOCK_DEVICE_PROFILES,
  MockChatEngine,
  MockChatRepository,
  MockDeviceProfiler,
  MockDownloadManager,
  MockRecommender
} from '@raven/contracts/mocks';
import { LocalEngine } from '@raven/engine-local';
import {
  M1_STARTER_MODEL,
  cancelStarterDownload,
  deleteStarterModel,
  downloadStarterModel,
  getStarterModelFile,
  isStarterModelInstalled,
  pickLocalGgufFile
} from '@/services/m1LocalModel';

export interface UiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  badge: MessageBadge;
  tokensPerSec?: number;
}

export type LocalLoadStatus = 'unloaded' | 'downloading' | 'loading' | 'ready' | 'error';

interface RavenState {
  activeProvider: ProviderId;
  activeModelId: string;
  intents: UseCaseIntent[];
  prefersSpeed: boolean;
  deviceProfile: DeviceProfile | null;
  recommendations: Recommendation[];
  downloads: Record<string, DownloadProgress>;
  messages: UiChatMessage[];
  isGenerating: boolean;
  isGuest: boolean;

  // M1 real local inference state
  localEngineReady: boolean;
  localLoadStatus: LocalLoadStatus;
  localLoadProgress: number;
  localModelLabel: string | null;
  localError: string | null;
  starterInstalled: boolean;
  lastBenchmark: BenchmarkResult | null;

  initM0: () => Promise<void>;
  setEngineTarget: (provider: ProviderId, modelId: string) => void;
  toggleIntent: (intent: UseCaseIntent) => void;
  setPrefersSpeed: (prefersSpeed: boolean) => void;
  startMockDownload: (entry: CatalogEntry) => Promise<void>;
  downloadAndLoadStarterModel: () => Promise<void>;
  cancelStarterModelDownload: () => void;
  loadInstalledStarterModel: () => Promise<void>;
  pickAndLoadLocalModel: () => Promise<void>;
  unloadLocalModel: () => Promise<void>;
  removeStarterModel: () => Promise<void>;
  runLocalBenchmark: () => Promise<void>;
  sendMessage: (text: string) => Promise<void>;
  stopGenerating: () => void;
}

const repo = new MockChatRepository();
const profiler = new MockDeviceProfiler(MOCK_DEVICE_PROFILES.low4Gb);
const recommender = new MockRecommender();
const downloadManager = new MockDownloadManager();
const realLocalEngine = new LocalEngine();

let activeEngine: ChatEngine = new MockChatEngine({ kind: 'local', provider: 'local' });

function buildFallbackEngine(provider: ProviderId): ChatEngine {
  if (provider === 'local') {
    return new MockChatEngine({ kind: 'local', provider: 'local' });
  }
  return new MockChatEngine({
    kind: 'remote',
    provider,
    capabilities: { vision: true, tools: true, maxCtx: 131_072 }
  });
}

async function loadIntoLocalEngine(
  modelId: string,
  modelPath: string,
  displayName: string,
  set: (partial: Partial<RavenState>) => void
): Promise<void> {
  set({
    localLoadStatus: 'loading',
    localLoadProgress: 0,
    localError: null
  });

  try {
    await realLocalEngine.load({
      modelId,
      modelPath,
      nCtx: M1_STARTER_MODEL.nCtx,
      nThreads: 4,
      nBatch: 256,
      nGpuLayers: 0,
      useMmap: true,
      onProgress: (progress) => {
        set({ localLoadProgress: Math.min(1, Math.max(0, progress / 100)) });
      }
    });
    activeEngine = realLocalEngine;
    set({
      activeProvider: 'local',
      activeModelId: modelId,
      localEngineReady: true,
      localLoadStatus: 'ready',
      localLoadProgress: 1,
      localModelLabel: displayName,
      localError: null
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    activeEngine = buildFallbackEngine('local');
    set({
      localEngineReady: false,
      localLoadStatus: 'error',
      localLoadProgress: 0,
      localError: message
    });
  }
}

export const useRavenStore = create<RavenState>((set, get) => ({
  activeProvider: 'local',
  activeModelId: M1_STARTER_MODEL.id,
  intents: ['chatting'],
  prefersSpeed: true,
  deviceProfile: null,
  recommendations: [],
  downloads: {},
  messages: [
    {
      id: 'welcome_1',
      role: 'assistant',
      content:
        'Raven M1 ready. Tap "Load Starter GGUF" on the Chat or Models tab to run real offline llama.rn inference, or chat immediately using the mock fallback.',
      badge: {
        origin: 'on_device',
        provider: 'local',
        modelId: M1_STARTER_MODEL.id
      }
    }
  ],
  isGenerating: false,
  isGuest: true,

  localEngineReady: false,
  localLoadStatus: 'unloaded',
  localLoadProgress: 0,
  localModelLabel: null,
  localError: null,
  starterInstalled: false,
  lastBenchmark: null,

  initM0: async () => {
    const profile = await profiler.getProfile();
    const { intents, prefersSpeed } = get();
    const recommendations = recommender.recommend(profile, intents, prefersSpeed);
    const starterInstalled = isStarterModelInstalled();
    await repo.createChat('M1 Local Chat');
    set({ deviceProfile: profile, recommendations, starterInstalled });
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

  toggleIntent: (intent) => {
    const current = get().intents;
    const exists = current.includes(intent);
    let next: UseCaseIntent[];
    if (exists) {
      next = current.length > 1 ? current.filter((i) => i !== intent) : current;
    } else if (current.length >= 3) {
      next = [...current.slice(1), intent];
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
        downloads: { ...state.downloads, [entry.id]: progress }
      }));
    });
    try {
      await downloadManager.start(entry, {
        allowMobileData: true,
        acceptedLicense: true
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
      set({ starterInstalled: true });
      await loadIntoLocalEngine(
        M1_STARTER_MODEL.id,
        file.uri,
        M1_STARTER_MODEL.displayName,
        set
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({
        localLoadStatus: 'error',
        localLoadProgress: 0,
        localError: message
      });
    }
  },

  cancelStarterModelDownload: () => {
    cancelStarterDownload();
    set({ localLoadStatus: 'unloaded', localLoadProgress: 0 });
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
  },

  pickAndLoadLocalModel: async () => {
    try {
      const file = await pickLocalGgufFile();
      if (!file) return;
      await loadIntoLocalEngine(file.name, file.uri, file.name, set);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ localLoadStatus: 'error', localError: message });
    }
  },

  unloadLocalModel: async () => {
    await realLocalEngine.unload();
    activeEngine = buildFallbackEngine(get().activeProvider);
    set({
      localEngineReady: false,
      localLoadStatus: 'unloaded',
      localLoadProgress: 0,
      localModelLabel: null
    });
  },

  removeStarterModel: async () => {
    if (get().localEngineReady && get().activeModelId === M1_STARTER_MODEL.id) {
      await get().unloadLocalModel();
    }
    deleteStarterModel();
    set({ starterInstalled: false });
  },

  runLocalBenchmark: async () => {
    if (!get().localEngineReady) return;
    try {
      const result = await realLocalEngine.runBenchmark({
        totalRamBytes: get().deviceProfile?.totalRamBytes,
        deviceSocModel: get().deviceProfile?.socModel,
        thermalStatus: get().deviceProfile?.thermalStatus
      });
      set({ lastBenchmark: result });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ localError: message });
    }
  },

  sendMessage: async (text) => {
    const trimmed = text.trim();
    if (!trimmed || get().isGenerating) return;

    const { activeProvider, activeModelId, localEngineReady } = get();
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
          ? `${activeModelId} (llama.rn)`
          : `${activeModelId} (mock)`
        : activeModelId;

    const userMsg: UiChatMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: trimmed,
      badge: { origin, provider: activeProvider, modelId: modelLabel }
    };

    const assistantId = `asst_${Date.now() + 1}`;
    const assistantMsg: UiChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      badge: { origin, provider: activeProvider, modelId: modelLabel, privacyNote }
    };

    set((state) => ({
      messages: [...state.messages, userMsg, assistantMsg],
      isGenerating: true
    }));

    const startTime = Date.now();
    let tokenCount = 0;

    try {
      const history = get()
        .messages.filter((m) => m.id !== assistantId && m.id !== 'welcome_1')
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content }));

      let acc = '';
      for await (const token of activeEngine.generate({
        modelId: activeModelId,
        maxTokens: 256,
        messages: [
          {
            role: 'system',
            content: 'You are Raven, a concise, helpful offline-first mobile AI assistant.'
          },
          ...history
        ]
      })) {
        if (token.text) {
          acc += token.text;
          tokenCount += 1;
          const elapsedSec = Math.max(0.05, (Date.now() - startTime) / 1000);
          const tps = Number((tokenCount / elapsedSec).toFixed(1));
          set((state) => ({
            messages: state.messages.map((m) =>
              m.id === assistantId ? { ...m, content: acc, tokensPerSec: tps } : m
            )
          }));
        }
        if (token.done && token.usage?.completionTokens) {
          const elapsedSec = Math.max(0.05, (Date.now() - startTime) / 1000);
          const finalTps = Number((token.usage.completionTokens / elapsedSec).toFixed(1));
          set((state) => ({
            messages: state.messages.map((m) =>
              m.id === assistantId ? { ...m, tokensPerSec: finalTps } : m
            )
          }));
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set((state) => ({
        messages: state.messages.map((m) =>
          m.id === assistantId ? { ...m, content: `Error: ${msg}` } : m
        )
      }));
    } finally {
      set({ isGenerating: false });
    }
  },

  stopGenerating: () => {
    activeEngine.stop();
    set({ isGenerating: false });
  }
}));
