import { useEffect, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ProviderId } from '@raven/contracts';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Colors, Spacing } from '@/constants/theme';
import { M1_STARTER_MODEL } from '@/services/m1LocalModel';
import { useRavenStore } from '@/store/useRavenStore';

const ENGINE_PRESETS: Array<{ label: string; provider: ProviderId; modelId: string }> = [
  { label: 'On-device (GGUF)', provider: 'local', modelId: M1_STARTER_MODEL.id },
  { label: 'Gemini 4 Hydrogen', provider: 'gemini', modelId: 'gemini-4-hydrogen' },
  { label: 'Groq Llama 3.1 8B', provider: 'groq', modelId: 'llama-3.1-8b-instant' },
];

export default function ChatScreen() {
  const [draft, setDraft] = useState('');
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const {
    activeProvider,
    activeModelId,
    messages,
    isGenerating,
    localEngineReady,
    localLoadStatus,
    localLoadProgress,
    localModelLabel,
    localError,
    starterInstalled,
    initM0,
    setEngineTarget,
    loadInstalledStarterModel,
    cancelStarterModelDownload,
    unloadLocalModel,
    sendMessage,
    stopGenerating,
  } = useRavenStore();

  useEffect(() => {
    void initM0();
  }, [initM0]);

  const handleSend = () => {
    const text = draft;
    if (!text.trim()) return;
    setDraft('');
    void sendMessage(text);
  };

  const statusText =
    activeProvider !== 'local'
      ? `Cloud (${activeProvider}) • BYOK mock until M6`
      : localEngineReady
        ? `On device • ${localModelLabel ?? activeModelId} (llama.rn)`
        : localLoadStatus === 'downloading'
          ? `Downloading starter GGUF... ${Math.round(localLoadProgress * 100)}%`
          : localLoadStatus === 'loading'
            ? `Loading GGUF into RAM... ${Math.round(localLoadProgress * 100)}%`
            : 'On device • mock fallback (load starter GGUF below)';

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.header}>
          <ThemedText type="subtitle">Raven Chat (M1)</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {statusText}
          </ThemedText>
          {localError ? (
            <ThemedText type="small" style={styles.errorText}>
              {localError}
            </ThemedText>
          ) : null}
        </View>

        <View style={styles.presetRow}>
          {ENGINE_PRESETS.map((preset) => {
            const selected = activeProvider === preset.provider;
            return (
              <Pressable
                key={preset.provider}
                onPress={() => setEngineTarget(preset.provider, preset.modelId)}>
                <ThemedView
                  type={selected ? 'backgroundSelected' : 'backgroundElement'}
                  style={styles.chip}>
                  <ThemedText type="small">{preset.label}</ThemedText>
                </ThemedView>
              </Pressable>
            );
          })}
        </View>

        {activeProvider === 'local' ? (
          <View style={styles.presetRow}>
            {localLoadStatus === 'downloading' ? (
              <Pressable onPress={cancelStarterModelDownload}>
                <ThemedView type="backgroundSelected" style={styles.chip}>
                  <ThemedText type="smallBold">Cancel Download</ThemedText>
                </ThemedView>
              </Pressable>
            ) : localEngineReady ? (
              <Pressable onPress={() => void unloadLocalModel()}>
                <ThemedView type="backgroundElement" style={styles.chip}>
                  <ThemedText type="small">Unload GGUF</ThemedText>
                </ThemedView>
              </Pressable>
            ) : (
              <Pressable onPress={() => void loadInstalledStarterModel()}>
                <ThemedView type="backgroundSelected" style={styles.chip}>
                  <ThemedText type="smallBold">
                    {starterInstalled
                      ? 'Load Starter GGUF (Qwen 0.5B)'
                      : 'Download & Load Qwen 0.5B (~400 MB)'}
                  </ThemedText>
                </ThemedView>
              </Pressable>
            )}
          </View>
        ) : null}

        <FlatList
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.messageList}
          renderItem={({ item }) => (
            <ThemedView
              type={item.role === 'user' ? 'backgroundSelected' : 'backgroundElement'}
              style={[
                styles.bubble,
                item.role === 'user' ? styles.userBubble : styles.assistantBubble,
              ]}>
              <ThemedText type="small" themeColor="textSecondary">
                {item.role === 'user'
                  ? 'You'
                  : item.badge.origin === 'on_device'
                    ? `On device (${item.badge.modelId})${item.tokensPerSec ? ` • ${item.tokensPerSec} tok/s` : ''}`
                    : `Cloud (${item.badge.provider}: ${item.badge.modelId})`}
              </ThemedText>
              <ThemedText type="default">{item.content || '...'}</ThemedText>
              {item.badge.privacyNote ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {item.badge.privacyNote}
                </ThemedText>
              ) : null}
            </ThemedView>
          )}
        />

        <View style={styles.composerRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Ask Raven anything (offline-first)..."
            placeholderTextColor={colors.textSecondary}
            style={[
              styles.input,
              { color: colors.text, borderColor: colors.backgroundSelected },
            ]}
            onSubmitEditing={handleSend}
          />
          {isGenerating ? (
            <Pressable onPress={stopGenerating} style={styles.actionBtn}>
              <ThemedView type="backgroundSelected" style={styles.actionBtnInner}>
                <ThemedText type="smallBold">Stop</ThemedText>
              </ThemedView>
            </Pressable>
          ) : (
            <Pressable onPress={handleSend} style={styles.actionBtn}>
              <ThemedView type="backgroundSelected" style={styles.actionBtnInner}>
                <ThemedText type="smallBold">Send</ThemedText>
              </ThemedView>
            </Pressable>
          )}
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: {
    flex: 1,
    paddingHorizontal: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.two,
    gap: Spacing.two,
  },
  header: {
    paddingTop: Spacing.two,
    gap: Spacing.one,
  },
  errorText: {
    color: '#ef4444',
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.three,
  },
  messageList: {
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  bubble: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.one,
    maxWidth: '92%',
  },
  userBubble: {
    alignSelf: 'flex-end',
  },
  assistantBubble: {
    alignSelf: 'flex-start',
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  actionBtn: {
    justifyContent: 'center',
  },
  actionBtnInner: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.three,
  },
});
