import { create } from 'zustand';
import type {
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

export interface UiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  badge: MessageBadge;
}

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
  initM0: () => Promise<void>;
  setEngineTarget: (provider: ProviderId, modelId: string) => void;
  toggleIntent: (intent: UseCaseIntent) => void;
  setPrefersSpeed: (prefersSpeed: boolean) => void;
  startMockDownload: (entry: CatalogEntry) => Promise<void>;
  sendMessage: (text: string) => Promise<void>;
  stopGenerating: () => void;
}

const repo = new MockChatRepository();
const profiler = new MockDeviceProfiler(MOCK_DEVICE_PROFILES.low4Gb);
const recommender = new MockRecommender();
const downloadManager = new MockDownloadManager();

let activeEngine: ChatEngine = new MockChatEngine({ kind: 'local', provider: 'local' });

function buildEngine(provider: ProviderId): ChatEngine {
  if (provider === 'local') {
    return new MockChatEngine({ kind: 'local', provider: 'local' });
  }
  return new MockChatEngine({
    kind: 'remote',
    provider,
    capabilities: { vision: true, tools: true, maxCtx: 131_072 }
  });
}

export const useRavenStore = create<RavenState>((set, get) => ({
  activeProvider: 'local',
  activeModelId: 'llama-3.2-1b-instruct-q4km',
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
        'Raven M0 shell ready. Local inference runs on-device via llama.rn in M1; right now you are testing the frozen @raven/contracts mocks.',
      badge: {
        origin: 'on_device',
        provider: 'local',
        modelId: 'llama-3.2-1b-instruct-q4km'
      }
    }
  ],
  isGenerating: false,
  isGuest: true,

  initM0: async () => {
    const profile = await profiler.getProfile();
    const { intents, prefersSpeed } = get();
    const recommendations = recommender.recommend(profile, intents, prefersSpeed);
    await repo.createChat('M0 Smoke Chat');
    set({ deviceProfile: profile, recommendations });
  },

  setEngineTarget: (provider, modelId) => {
    activeEngine.stop();
    activeEngine = buildEngine(provider);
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

  sendMessage: async (text) => {
    const trimmed = text.trim();
    if (!trimmed || get().isGenerating) return;

    const { activeProvider, activeModelId } = get();
    const origin = activeProvider === 'local' ? 'on_device' : 'cloud';
    const privacyNote =
      activeProvider === 'gemini'
        ? GEMINI_FREE_TIER_MODELS.find((m) => m.id === activeModelId)?.privacyNote
        : activeProvider === 'groq'
          ? GROQ_FREE_TIER_DEFAULT_MODELS.find((m) => m.id === activeModelId)?.rateLimitNote
          : undefined;

    const userMsg: UiChatMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: trimmed,
      badge: { origin, provider: activeProvider, modelId: activeModelId }
    };

    const assistantId = `asst_${Date.now() + 1}`;
    const assistantMsg: UiChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      badge: { origin, provider: activeProvider, modelId: activeModelId, privacyNote }
    };

    set((state) => ({
      messages: [...state.messages, userMsg, assistantMsg],
      isGenerating: true
    }));

    try {
      let acc = '';
      for await (const token of activeEngine.generate({
        modelId: activeModelId,
        messages: [{ role: 'user', content: trimmed }]
      })) {
        if (token.text) {
          acc += token.text;
          set((state) => ({
            messages: state.messages.map((m) =>
              m.id === assistantId ? { ...m, content: acc } : m
            )
          }));
        }
      }
    } finally {
      set({ isGenerating: false });
    }
  },

  stopGenerating: () => {
    activeEngine.stop();
    set({ isGenerating: false });
  }
}));
