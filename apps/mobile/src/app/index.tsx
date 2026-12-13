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
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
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
import { parseInlineSpans, splitMessageSegments } from '@/utils/formatMessage';

const STARTER_PROMPTS = [
  'Explain Red-Black Tree rotations in C++',
  'Summarize my attached PDF into 3 bullet points',
  'Extract equations from a whiteboard photo via OCR',
];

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
    showToast,
  } = useRavenStore();

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;

  const topTitle = activeChat ? activeChat.title : 'New Chat';
  const topSubtitle =
    activeProvider !== 'local'
      ? `${activeModelId} • Cloud (${activeProvider})`
      : localEngineReady
        ? `${localModelLabel ?? activeModelId} • On-device`
        : localLoadStatus === 'downloading'
          ? `Downloading ${localModelLabel ?? M1_STARTER_MODEL.displayName} • ${Math.round(localLoadProgress * 100)}%`
          : localLoadStatus === 'loading'
            ? `Loading ${localModelLabel ?? 'GGUF'} • ${Math.round(localLoadProgress * 100)}%`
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
                      ? `Downloading ${localModelLabel ?? M1_STARTER_MODEL.fileName} (${Math.round(localLoadProgress * 100)}%)`
                      : `Loading ${localModelLabel ?? 'GGUF'} into RAM (${Math.round(localLoadProgress * 100)}%)`}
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
            <Text style={styles.craftedWatermark}>Raven Beta • Made by Pranay</Text>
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
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: !isGenerating })}
            renderItem={({ item, index }) => {
              const isStreamingMessage =
                isGenerating &&
                item.role === 'assistant' &&
                index === activeChat.messages.length - 1;
              return (
                <MessageBubble
                  item={item}
                  isStreaming={isStreamingMessage}
                  onCopyText={(copiedText, label) => {
                    void Clipboard.setStringAsync(copiedText).then(() => {
                      showToast(label);
                    });
                  }}
                />
              );
            }}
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
              paddingBottom: keyboardVisible ? 6 : Math.max(insets.bottom, 10) + 4,
            },
          ]}>
          <GlassCapsule borderRadius={26} style={styles.composerDock}>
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
              multiline
              scrollEnabled
              submitBehavior="newline"
              textAlignVertical="center"
              style={styles.composerInput}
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
          <Text style={styles.disclaimerText}>AI can make mistakes.</Text>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ThinkingIndicator({ label }: { label: string }) {
  const pulse = useSharedValue(0.35);

  useEffect(() => {
    pulse.value = withRepeat(
      withSequence(withTiming(1, { duration: 650 }), withTiming(0.35, { duration: 650 })),
      -1,
      false
    );
  }, [pulse]);

  const dotStyle = useAnimatedStyle(() => ({
    opacity: pulse.value,
    transform: [{ scale: 0.85 + pulse.value * 0.25 }],
  }));

  return (
    <View style={styles.thinkingRow}>
      <Animated.View style={[styles.thinkingDot, dotStyle]} />
      <Text style={[styles.thinkingText, RavenMonoStyle]}>{label}</Text>
    </View>
  );
}

function CodeBlockCard({
  lang,
  body,
  onCopy,
}: {
  lang: string;
  body: string;
  onCopy: (text: string, label: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    onCopy(body, 'Code copied to clipboard');
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <View style={styles.codeBox}>
      <View style={styles.codeHeader}>
        <Text style={[styles.codeLang, RavenMonoStyle]}>{lang}</Text>
        <Pressable
          onPress={handleCopy}
          hitSlop={8}
          accessibilityLabel="Copy code block"
          style={({ pressed }) => [
            styles.copyBtn,
            copied && styles.copyBtnActive,
            pressed && { opacity: 0.7 },
          ]}>
          <Text style={[styles.copyBtnText, copied && styles.copyBtnTextActive, RavenMonoStyle]}>
            {copied ? 'Copied ✓' : 'Copy'}
          </Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Text selectable style={[styles.codeText, RavenMonoStyle]}>
          {body}
        </Text>
      </ScrollView>
    </View>
  );
}

function FormulaCard({
  body,
  onCopy,
}: {
  body: string;
  onCopy: (text: string, label: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    onCopy(body, 'Formula copied');
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <View style={styles.formulaBox}>
      <View style={styles.codeHeader}>
        <Text style={[styles.formulaLabel, RavenMonoStyle]}>formula</Text>
        <Pressable
          onPress={handleCopy}
          hitSlop={8}
          accessibilityLabel="Copy formula"
          style={({ pressed }) => [
            styles.copyBtn,
            copied && styles.copyBtnActive,
            pressed && { opacity: 0.7 },
          ]}>
          <Text style={[styles.copyBtnText, copied && styles.copyBtnTextActive, RavenMonoStyle]}>
            {copied ? 'Copied ✓' : 'Copy'}
          </Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Text selectable style={[styles.formulaText, RavenMonoStyle]}>
          {body}
        </Text>
      </ScrollView>
    </View>
  );
}

function RichTextBlock({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <View style={styles.proseBlock}>
      {lines.map((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          return <View key={idx} style={styles.proseSpacer} />;
        }

        const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
        const bulletMatch = trimmed.match(/^(?:[-*•])\s+(.+)$/);
        const contentLine = headingMatch
          ? headingMatch[2] ?? trimmed
          : bulletMatch
            ? bulletMatch[1] ?? trimmed
            : rawLine;
        const spans = parseInlineSpans(contentLine);

        return (
          <View key={idx} style={bulletMatch ? styles.bulletRow : undefined}>
            {bulletMatch ? <Text style={styles.bulletGlyph}>•</Text> : null}
            <Text
              selectable
              style={[
                styles.assistantText,
                bulletMatch && styles.flex1,
                headingMatch && styles.headingText,
              ]}>
              {spans.map((span, sIdx) => {
                if (span.kind === 'bold') {
                  return (
                    <Text key={sIdx} style={styles.boldText}>
                      {span.text}
                    </Text>
                  );
                }
                if (span.kind === 'code') {
                  return (
                    <Text key={sIdx} style={[styles.inlineCode, RavenMonoStyle]}>
                      {` ${span.text} `}
                    </Text>
                  );
                }
                if (span.kind === 'math') {
                  return (
                    <Text key={sIdx} style={[styles.inlineMath, RavenMonoStyle]}>
                      {span.text}
                    </Text>
                  );
                }
                return span.text;
              })}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function MessageBubble({
  item,
  isStreaming,
  onCopyText,
}: {
  item: UiChatMessage;
  isStreaming: boolean;
  onCopyText: (text: string, label: string) => void;
}) {
  const [copiedReply, setCopiedReply] = useState(false);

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
  const segments = item.content ? splitMessageSegments(item.content) : [];
  const waitingFirstToken = isStreaming && !item.content;

  return (
    <Animated.View entering={FadeInUp.duration(220)} style={styles.assistantWrap}>
      <View style={styles.pillRow}>
        <MattePill label={provenanceLabel} crimson={isCloud} />
        {item.retrievalNote ? <MattePill label={item.retrievalNote} /> : null}
        {isStreaming && item.content ? <MattePill label="Streaming…" mono /> : null}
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

      {waitingFirstToken ? (
        <ThinkingIndicator
          label={isCloud ? 'Working via cloud...' : 'Thinking on device...'}
        />
      ) : null}

      {segments.map((seg, idx) =>
        seg.type === 'code' ? (
          <CodeBlockCard
            key={`${item.id}_code_${idx}`}
            lang={seg.lang}
            body={seg.body}
            onCopy={onCopyText}
          />
        ) : seg.type === 'formula' ? (
          <FormulaCard
            key={`${item.id}_formula_${idx}`}
            body={seg.body}
            onCopy={onCopyText}
          />
        ) : (
          <RichTextBlock key={`${item.id}_txt_${idx}`} text={seg.body} />
        )
      )}

      {item.badge.privacyNote ? (
        <Text style={styles.privacyNote}>{item.badge.privacyNote}</Text>
      ) : null}

      {(item.tokensPerSec || item.completionTokens || (!isStreaming && item.content)) ? (
        <View style={styles.footerMetaRow}>
          {item.tokensPerSec || item.completionTokens ? (
            <Text style={[styles.telemetryText, RavenMonoStyle]}>
              {item.tokensPerSec ? `${item.tokensPerSec} tok/s` : ''}
              {item.tokensPerSec && item.completionTokens ? ' • ' : ''}
              {item.completionTokens ? `${item.completionTokens} tokens` : ''}
            </Text>
          ) : (
            <View />
          )}
          {!isStreaming && item.content ? (
            <Pressable
              onPress={() => {
                onCopyText(item.content, 'Response copied');
                setCopiedReply(true);
                setTimeout(() => setCopiedReply(false), 1800);
              }}
              hitSlop={8}>
              <Text style={[styles.copyLink, RavenMonoStyle]}>
                {copiedReply ? 'Copied ✓' : 'Copy'}
              </Text>
            </Pressable>
          ) : null}
        </View>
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
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 8,
    marginTop: 2,
    gap: 8,
  },
  codeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
    paddingBottom: 6,
  },
  codeLang: {
    fontSize: 11,
    color: RavenColors.textMuted,
    textTransform: 'lowercase',
  },
  copyBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: RavenColors.bgSurface,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
  },
  copyBtnActive: {
    borderColor: RavenColors.crimsonBorder,
    backgroundColor: RavenColors.glassCrimsonFill,
  },
  copyBtnText: {
    fontSize: 11,
    color: RavenColors.textSecondary,
  },
  copyBtnTextActive: {
    color: RavenColors.crimsonText,
  },
  codeText: {
    fontSize: 12,
    lineHeight: 18,
    color: '#E4E4E7',
  },
  formulaBox: {
    backgroundColor: '#121218',
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
    borderLeftWidth: 3,
    borderLeftColor: RavenColors.crimson,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 8,
    marginTop: 2,
    gap: 8,
  },
  formulaLabel: {
    fontSize: 11,
    color: RavenColors.crimsonText,
  },
  formulaText: {
    fontSize: 13.5,
    lineHeight: 20,
    color: RavenColors.textPrimary,
  },
  proseBlock: {
    gap: 4,
  },
  proseSpacer: {
    height: 4,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingLeft: 4,
  },
  bulletGlyph: {
    fontSize: 15,
    lineHeight: 22,
    color: RavenColors.crimsonText,
  },
  headingText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: RavenColors.textPrimary,
    marginTop: 4,
  },
  boldText: {
    fontWeight: '600',
    color: RavenColors.textPrimary,
  },
  inlineCode: {
    backgroundColor: RavenColors.bgSurface,
    color: '#E4E4E7',
    fontSize: 12.5,
  },
  inlineMath: {
    color: RavenColors.crimsonPillText,
    fontSize: 13,
  },
  craftedWatermark: {
    fontSize: 11,
    color: RavenColors.textMuted,
    marginTop: 8,
    letterSpacing: 0.2,
    opacity: 0.75,
  },
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  thinkingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: RavenColors.crimson,
  },
  thinkingText: {
    fontSize: 12,
    color: RavenColors.textSecondary,
  },
  privacyNote: {
    fontSize: 11.5,
    color: RavenColors.textMuted,
  },
  footerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  telemetryText: {
    fontSize: 11.5,
    color: RavenColors.textMuted,
  },
  copyLink: {
    fontSize: 11.5,
    color: RavenColors.textSecondary,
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
    paddingTop: 6,
    gap: 5,
  },
  composerDock: {
    paddingVertical: 6,
    paddingLeft: 8,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  composerInput: {
    flex: 1,
    fontSize: 14.5,
    lineHeight: 20,
    color: RavenColors.textPrimary,
    minHeight: 24,
    maxHeight: 120,
    paddingTop: 7,
    paddingBottom: 7,
    paddingHorizontal: 4,
  },
  disclaimerText: {
    fontSize: 10.5,
    color: RavenColors.textMuted,
    textAlign: 'center',
    opacity: 0.85,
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
