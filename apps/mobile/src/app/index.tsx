import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInUp } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import {
  AnimatedProgressBar,
  GlassCapsule,
  GlassIconButton,
  MattePill,
} from '@/components/raven/LiquidGlass';
import { RavenCrest } from '@/components/raven/RavenCrest';
import { WorkspaceTopBar } from '@/components/raven/WorkspaceTopBar';
import { RavenColors, RavenMonoStyle } from '@/constants/ravenTheme';
import { M1_STARTER_MODEL } from '@/services/m1LocalModel';
import { useRavenStore, type UiChatMessage } from '@/store/useRavenStore';

const STARTER_PROMPTS = [
  'Explain Red-Black Tree rotations in C++',
  'Summarize my attached PDF into 3 bullet points',
  'Extract equations from a whiteboard photo via OCR',
];

function splitMessageSegments(content: string): Array<{ type: 'text' | 'code'; body: string }> {
  const regex = /```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g;
  const parts: Array<{ type: 'text' | 'code'; body: string }> = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(content)) !== null) {
    if (match.index > lastIdx) {
      const textChunk = content.slice(lastIdx, match.index).trim();
      if (textChunk) parts.push({ type: 'text', body: textChunk });
    }
    parts.push({ type: 'code', body: (match[1] ?? '').trimEnd() });
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < content.length) {
    const tail = content.slice(lastIdx).trim();
    if (tail) parts.push({ type: 'text', body: tail });
  }

  if (parts.length === 0) {
    parts.push({ type: 'text', body: content });
  }
  return parts;
}

export default function ChatScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<UiChatMessage>>(null);
  const [draft, setDraft] = useState('');
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
      requestAnimationFrame(() => {
        listRef.current?.scrollToEnd({ animated: true });
      });
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const {
    chats,
    activeChatId,
    activeProvider,
    activeModelId,
    isGenerating,
    showHybridBanner,
    localEngineReady,
    localLoadStatus,
    localLoadProgress,
    localModelLabel,
    localError,
    starterInstalled,
    createNewChat,
    selectChat,
    dismissHybridBanner,
    loadInstalledStarterModel,
    cancelStarterModelDownload,
    pickAndLoadLocalModel,
    sendMessage,
    stopGenerating,
  } = useRavenStore();

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;

  const topTitle = activeChat ? activeChat.title : 'New Chat';
  const topSubtitle =
    activeProvider !== 'local'
      ? `${activeModelId} • Cloud (${activeProvider})`
      : localEngineReady
        ? `${localModelLabel ?? activeModelId} • On-device`
        : localLoadStatus === 'downloading'
          ? `Downloading Qwen 0.5B • ${Math.round(localLoadProgress * 100)}%`
          : localLoadStatus === 'loading'
            ? `Loading GGUF • ${Math.round(localLoadProgress * 100)}%`
            : 'Mock Fallback • Load GGUF in Models';

  const handleSend = () => {
    const text = draft;
    if (!text.trim() || isGenerating) return;
    setDraft('');
    void sendMessage(text);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <WorkspaceTopBar
        title={topTitle}
        subtitle={topSubtitle}
        onRightPress={createNewChat}
        rightAccessibilityLabel="Start new chat"
        rightIcon={
          <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
            <Path
              d="M12 5V19M5 12H19"
              stroke={RavenColors.textPrimary}
              strokeWidth={2}
              strokeLinecap="round"
            />
          </Svg>
        }
      />

      <KeyboardAvoidingView
        style={styles.flex1}
        behavior="padding">
        {/* M1 Quick Runtime Banner when local GGUF is unloaded/downloading/error */}
        {activeProvider === 'local' && !localEngineReady ? (
          <View style={styles.runtimeBanner}>
            {localLoadStatus === 'downloading' || localLoadStatus === 'loading' ? (
              <View style={styles.runtimeCol}>
                <View style={styles.runtimeRow}>
                  <Text style={[styles.runtimeText, RavenMonoStyle]}>
                    {localLoadStatus === 'downloading'
                      ? `Downloading ${M1_STARTER_MODEL.fileName} (${Math.round(localLoadProgress * 100)}%)`
                      : `Loading GGUF into RAM (${Math.round(localLoadProgress * 100)}%)`}
                  </Text>
                  {localLoadStatus === 'downloading' ? (
                    <Pressable onPress={cancelStarterModelDownload}>
                      <Text style={styles.cancelLink}>Cancel</Text>
                    </Pressable>
                  ) : null}
                </View>
                <AnimatedProgressBar progress={localLoadProgress} />
              </View>
            ) : (
              <View style={styles.runtimeCol}>
                <View style={styles.runtimeRow}>
                  <Text style={styles.runtimeHint}>
                    {starterInstalled
                      ? 'Starter GGUF ready on device'
                      : 'Load Qwen 0.5B or import a local .gguf'}
                  </Text>
                  <View style={styles.runtimeActions}>
                    <MattePill
                      label={starterInstalled ? 'Load GGUF' : 'Download 400 MB'}
                      crimson
                      onPress={() => void loadInstalledStarterModel()}
                    />
                    <MattePill
                      label="Import .gguf"
                      onPress={() => void pickAndLoadLocalModel()}
                    />
                  </View>
                </View>
                {localError ? <Text style={styles.errorText}>{localError}</Text> : null}
              </View>
            )}
          </View>
        ) : null}

        {/* Empty New Chat vs Active Conversation */}
        {!activeChat ? (
          <ScrollView
            style={styles.flex1}
            contentContainerStyle={styles.emptyWrap}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.emptyCrestBox}>
              <RavenCrest size={36} />
            </View>
            <Text style={styles.emptyTitle}>How can Raven help?</Text>
            <MattePill
              label={
                localEngineReady
                  ? `${localModelLabel ?? 'Local GGUF'} • On-device`
                  : 'Qwen 2.5 0.5B • Mock until loaded'
              }
              mono
            />
            <View style={styles.starterList}>
              {STARTER_PROMPTS.map((prompt) => (
                <Pressable
                  key={prompt}
                  onPress={() => void sendMessage(prompt)}
                  style={({ pressed }) => [
                    styles.starterChip,
                    pressed && { backgroundColor: RavenColors.bgSurface },
                  ]}>
                  <Text style={styles.starterChipText}>{prompt}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
        ) : (
          <FlatList
            ref={listRef}
            style={styles.flex1}
            data={activeChat.messages}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.threadContent,
              { paddingBottom: 16 },
            ]}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
            renderItem={({ item }) => <MessageBubble item={item} />}
            ListFooterComponent={
              showHybridBanner && !activeChat.isCloud ? (
                <View style={styles.hybridBanner}>
                  <Text style={styles.hybridText}>
                    Long prompt detected — Switch to Cloud model?
                  </Text>
                  <View style={styles.hybridActions}>
                    <MattePill label="No" onPress={dismissHybridBanner} />
                    <MattePill
                      label="Switch"
                      crimson
                      onPress={() => selectChat('cloud_mcp')}
                    />
                  </View>
                </View>
              ) : undefined
            }
          />
        )}

        {/* Floating Liquid Glass Composer Dock */}
        <View
          style={[
            styles.dockAnchor,
            {
              paddingBottom: keyboardVisible ? 8 : Math.max(insets.bottom, 12) + 8,
            },
          ]}>
          <GlassCapsule style={styles.composerDock}>
            <GlassIconButton
              size={36}
              onPress={() => router.push('/models')}
              accessibilityLabel="Manage models or import GGUF">
              <Text style={styles.plusText}>+</Text>
            </GlassIconButton>

            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Message Raven..."
              placeholderTextColor={RavenColors.textMuted}
              style={styles.composerInput}
              onSubmitEditing={handleSend}
              returnKeyType="send"
            />

            {isGenerating ? (
              <GlassIconButton
                size={36}
                variant="crimson"
                onPress={stopGenerating}
                accessibilityLabel="Stop generation">
                <Text style={styles.sendIcon}>■</Text>
              </GlassIconButton>
            ) : (
              <GlassIconButton
                size={36}
                variant="crimson"
                onPress={handleSend}
                accessibilityLabel="Send message">
                <Text style={styles.sendIcon}>↑</Text>
              </GlassIconButton>
            )}
          </GlassCapsule>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function MessageBubble({ item }: { item: UiChatMessage }) {
  if (item.role === 'user') {
    return (
      <Animated.View entering={FadeInUp.duration(220)} style={styles.userBubble}>
        <Text style={styles.userText}>{item.content}</Text>
      </Animated.View>
    );
  }

  const isCloud = item.badge.origin === 'cloud';
  const provenanceLabel = isCloud
    ? `Cloud • ${item.badge.provider}`
    : 'On-device';
  const segments = splitMessageSegments(item.content || '...');

  return (
    <Animated.View entering={FadeInUp.duration(220)} style={styles.assistantWrap}>
      <View style={styles.pillRow}>
        <MattePill label={provenanceLabel} crimson={isCloud} />
        {item.retrievalNote ? <MattePill label={item.retrievalNote} /> : null}
      </View>

      {item.ocrNotice ? (
        <View style={[styles.noticeCard, { borderColor: RavenColors.crimsonBorder }]}>
          <Text style={styles.noticeText}>{item.ocrNotice}</Text>
        </View>
      ) : null}

      {item.mcpLog ? (
        <View style={styles.noticeCard}>
          <Text style={[styles.mcpLogText, RavenMonoStyle]}>{item.mcpLog}</Text>
        </View>
      ) : null}

      {segments.map((seg, idx) =>
        seg.type === 'code' ? (
          <View key={idx} style={styles.codeBox}>
            <Text style={[styles.codeText, RavenMonoStyle]}>{seg.body}</Text>
          </View>
        ) : (
          <Text key={idx} selectable style={styles.assistantText}>
            {seg.body}
          </Text>
        )
      )}

      {item.badge.privacyNote ? (
        <Text style={styles.privacyNote}>{item.badge.privacyNote}</Text>
      ) : null}

      {item.tokensPerSec || item.completionTokens ? (
        <Text style={[styles.telemetryText, RavenMonoStyle]}>
          {item.tokensPerSec ? `${item.tokensPerSec} tok/s` : ''}
          {item.tokensPerSec && item.completionTokens ? ' • ' : ''}
          {item.completionTokens ? `${item.completionTokens} tokens` : ''}
        </Text>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  flex1: {
    flex: 1,
  },
  runtimeBanner: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: RavenColors.bgCard,
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
  },
  runtimeCol: {
    gap: 8,
  },
  runtimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  runtimeHint: {
    fontSize: 12,
    color: RavenColors.textSecondary,
  },
  runtimeText: {
    fontSize: 11.5,
    color: RavenColors.textPrimary,
    flex: 1,
  },
  runtimeActions: {
    flexDirection: 'row',
    gap: 6,
  },
  cancelLink: {
    fontSize: 12,
    fontWeight: '600',
    color: RavenColors.crimsonText,
  },
  errorText: {
    fontSize: 12,
    color: RavenColors.crimsonText,
  },
  emptyWrap: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 16,
    gap: 14,
  },
  emptyCrestBox: {
    width: 68,
    height: 68,
    borderRadius: 20,
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: -0.25,
    color: RavenColors.textPrimary,
  },
  starterList: {
    width: '100%',
    gap: 10,
    marginTop: 10,
  },
  starterChip: {
    width: '100%',
    paddingVertical: 13,
    paddingHorizontal: 15,
    borderRadius: 16,
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
  },
  starterChipText: {
    fontSize: 13.5,
    color: RavenColors.textPrimary,
  },
  threadContent: {
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 20,
  },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    paddingVertical: 12,
    paddingHorizontal: 15,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 6,
    backgroundColor: RavenColors.userBubbleBg,
    borderWidth: 1,
    borderColor: RavenColors.userBubbleBorder,
  },
  userText: {
    fontSize: 14.5,
    lineHeight: 22,
    color: RavenColors.textPrimary,
  },
  assistantWrap: {
    gap: 8,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  noticeCard: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  noticeText: {
    fontSize: 12,
    color: RavenColors.textSecondary,
  },
  mcpLogText: {
    fontSize: 11.5,
    color: RavenColors.crimsonText,
  },
  assistantText: {
    fontSize: 14.5,
    lineHeight: 23,
    color: RavenColors.textPrimary,
  },
  codeBox: {
    backgroundColor: RavenColors.codeBg,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 12,
    padding: 12,
    marginTop: 2,
  },
  codeText: {
    fontSize: 12,
    lineHeight: 18,
    color: '#E4E4E7',
  },
  privacyNote: {
    fontSize: 11.5,
    color: RavenColors.textMuted,
  },
  telemetryText: {
    fontSize: 11.5,
    color: RavenColors.textMuted,
    marginTop: 2,
  },
  hybridBanner: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  hybridText: {
    fontSize: 12.5,
    color: RavenColors.textSecondary,
    flex: 1,
  },
  hybridActions: {
    flexDirection: 'row',
    gap: 6,
  },
  dockAnchor: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  composerDock: {
    paddingVertical: 6,
    paddingLeft: 8,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  composerInput: {
    flex: 1,
    fontSize: 14.5,
    color: RavenColors.textPrimary,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  plusText: {
    fontSize: 18,
    fontWeight: '500',
    color: RavenColors.textPrimary,
    lineHeight: 20,
  },
  sendIcon: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
