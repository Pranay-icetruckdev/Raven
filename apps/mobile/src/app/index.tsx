import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Image,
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
import { ModelSwitcherSheet } from '@/components/raven/ModelSwitcherSheet';
import { RavenCrest } from '@/components/raven/RavenCrest';
import { WorkspaceTopBar } from '@/components/raven/WorkspaceTopBar';
import { RavenColors, RavenMonoStyle } from '@/constants/ravenTheme';
import { M1_STARTER_MODEL } from '@/services/m1LocalModel';
import { useRavenStore, type UiChatMessage } from '@/store/useRavenStore';
import { parseInlineSpans, splitMessageSegments } from '@/utils/formatMessage';

const STARTER_PROMPTS = [
  'Explain Red-Black Tree rotations in C++',
  'Derive DFT vs FFT complexity',
];

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<UiChatMessage>>(null);
  const [draft, setDraft] = useState('');
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});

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
    thinkMode,
    isGenerating,
    isStopping,
    showHybridBanner,
    localEngineReady,
    localLoadStatus,
    localLoadProgress,
    localModelLabel,
    localError,
    installedGgufs,
    createNewChat,
    dismissHybridBanner,
    downloadAndLoadStarterModel,
    loadLocalModelRecord,
    cancelStarterModelDownload,
    openModelSheet,
    toggleThinkMode,
    sendMessage,
    stopGenerating,
    showToast,
    pendingFiles,
    pendingImages,
    isAttaching,
    attachDocumentFile,
    attachImageFromLibrary,
    attachImageFromCamera,
    removePendingFile,
    removePendingImage,
    activeEngineSupportsVision,
  } = useRavenStore();

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;
  const primaryLocalCandidate = installedGgufs[0] ?? null;
  const lastMsgContentLen =
    activeChat?.messages[activeChat.messages.length - 1]?.content.length ?? 0;

  useEffect(() => {
    if (!activeChatId) return;
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: !isGenerating });
    });
  }, [activeChatId, activeChat?.messages.length, lastMsgContentLen, isGenerating]);

  const topTitle = activeChat ? activeChat.title : 'New Chat';
  const topSubtitle =
    activeProvider !== 'local'
      ? `${activeModelId}${thinkMode ? ' • Think ON' : ''}`
      : localEngineReady
        ? `${localModelLabel ?? activeModelId}${thinkMode ? ' • Think ON' : ''}`
        : localLoadStatus === 'downloading'
          ? `Downloading ${localModelLabel ?? M1_STARTER_MODEL.displayName} • ${Math.round(localLoadProgress * 100)}%`
          : localLoadStatus === 'loading'
            ? `Loading ${localModelLabel ?? 'GGUF'} • ${Math.round(localLoadProgress * 100)}%`
            : 'No model loaded • Tap to load';

  const subtitleTone: 'default' | 'crimson' =
    activeProvider === 'local' && !localEngineReady ? 'crimson' : 'default';

  const handleSend = () => {
    const text = draft;
    if ((!text.trim() && pendingFiles.length === 0 && pendingImages.length === 0) || isGenerating) {
      return;
    }
    setDraft('');
    setAttachMenuOpen(false);
    void sendMessage(text);
  };

  const showRuntimeProgress =
    activeProvider === 'local' &&
    (localLoadStatus === 'downloading' || localLoadStatus === 'loading' || Boolean(localError));

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <WorkspaceTopBar
        title={topTitle}
        subtitle={topSubtitle}
        subtitleTone={subtitleTone}
        onSubtitlePress={openModelSheet}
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
        {/* Compact progress/error strip only while actively downloading/loading weights */}
        {showRuntimeProgress ? (
          <View style={styles.runtimeBanner}>
            {localLoadStatus === 'downloading' || localLoadStatus === 'loading' ? (
              <View style={styles.runtimeCol}>
                <View style={styles.runtimeRow}>
                  <Text numberOfLines={1} style={[styles.runtimeText, RavenMonoStyle]}>
                    {localLoadStatus === 'downloading'
                      ? `Downloading ${localModelLabel ?? M1_STARTER_MODEL.fileName} (${Math.round(localLoadProgress * 100)}%)`
                      : `Loading ${localModelLabel ?? 'GGUF'} (${Math.round(localLoadProgress * 100)}%)`}
                  </Text>
                  {localLoadStatus === 'downloading' ? (
                    <Pressable onPress={cancelStarterModelDownload}>
                      <Text style={styles.cancelLink}>Cancel</Text>
                    </Pressable>
                  ) : null}
                </View>
                <AnimatedProgressBar progress={localLoadProgress} />
              </View>
            ) : localError ? (
              <Text style={styles.errorText}>{localError}</Text>
            ) : null}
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
            {activeProvider === 'local' && !localEngineReady ? (
              <MattePill
                crimson
                mono
                label={
                  primaryLocalCandidate
                    ? `Load ${primaryLocalCandidate.displayName} (${Math.round(primaryLocalCandidate.sizeBytes / (1024 * 1024))} MB) →`
                    : `Download Starter Model (~${M1_STARTER_MODEL.approxSizeMb} MB) →`
                }
                onPress={() => {
                  if (primaryLocalCandidate) {
                    void loadLocalModelRecord(primaryLocalCandidate);
                  } else {
                    void downloadAndLoadStarterModel();
                  }
                }}
              />
            ) : (
              <MattePill
                mono
                label={`${activeProvider === 'local' ? localModelLabel ?? activeModelId : activeModelId} • Ready`}
                onPress={openModelSheet}
              />
            )}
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
            keyboardShouldPersistTaps="always"
            removeClippedSubviews={false}
            contentContainerStyle={[
              styles.threadContent,
              { paddingBottom: 16 },
            ]}
            renderItem={({ item, index }) => {
              const isStreamingMessage =
                isGenerating &&
                item.role === 'assistant' &&
                index === activeChat.messages.length - 1;
              return (
                <MessageBubble
                  item={item}
                  isStreaming={isStreamingMessage}
                  thoughtExpanded={Boolean(expandedThoughts[item.id])}
                  onToggleThought={() =>
                    setExpandedThoughts((prev) => ({
                      ...prev,
                      [item.id]: !prev[item.id],
                    }))
                  }
                  onOpenModelSwitcher={openModelSheet}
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
                      onPress={openModelSheet}
                    />
                  </View>
                </View>
              ) : undefined
            }
          />
        )}

        {/* Floating Two-Row Liquid Glass Composer Dock */}
        <View
          style={[
            styles.dockAnchor,
            {
              paddingBottom: keyboardVisible ? 6 : Math.max(insets.bottom, 10) + 4,
            },
          ]}>
          {attachMenuOpen ? (
            <GlassCapsule borderRadius={18} style={styles.attachMenuCard}>
              <View style={styles.attachMenuRow}>
                <MattePill
                  label={isAttaching ? 'Reading…' : 'File (PDF/DOCX/TXT)'}
                  onPress={() => {
                    setAttachMenuOpen(false);
                    void attachDocumentFile();
                  }}
                />
                <MattePill
                  label="Photo"
                  onPress={() => {
                    setAttachMenuOpen(false);
                    void attachImageFromLibrary();
                  }}
                />
                <MattePill
                  label="Camera"
                  onPress={() => {
                    setAttachMenuOpen(false);
                    void attachImageFromCamera();
                  }}
                />
                <MattePill
                  label="Models"
                  crimson
                  onPress={() => {
                    setAttachMenuOpen(false);
                    openModelSheet();
                  }}
                />
              </View>
            </GlassCapsule>
          ) : null}

          {pendingImages.length > 0 && !activeEngineSupportsVision ? (
            <GlassCapsule borderRadius={16} style={styles.visionWarningBanner}>
              <Text style={styles.visionWarningText}>
                This model cannot process images directly. Try a vision model (e.g. Gemini or a local VLM with mmproj), or send to extract text via OCR.
              </Text>
              <MattePill
                label="Switch Model"
                crimson
                onPress={openModelSheet}
              />
            </GlassCapsule>
          ) : null}

          <GlassCapsule borderRadius={24} style={styles.composerDock}>
            {pendingFiles.length > 0 || pendingImages.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.pendingChipsRow}>
                {pendingFiles.map((file) => (
                  <View key={file.id} style={styles.pendingChip}>
                    <Text style={styles.pendingChipText} numberOfLines={1}>
                      {file.name} ({file.chunkCount})
                    </Text>
                    <Pressable
                      onPress={() => removePendingFile(file.id)}
                      hitSlop={6}
                      accessibilityLabel={`Remove ${file.name}`}>
                      <Text style={styles.pendingChipRemove}>✕</Text>
                    </Pressable>
                  </View>
                ))}
                {pendingImages.map((img, idx) => (
                  <View key={img.uri} style={styles.pendingImageThumbWrap}>
                    <Image
                      source={{ uri: img.uri }}
                      style={styles.pendingImageThumb}
                      resizeMode="cover"
                    />
                    <Pressable
                      onPress={() => removePendingImage(img.uri)}
                      hitSlop={6}
                      accessibilityLabel={`Remove image ${idx + 1}`}
                      style={({ pressed }) => [
                        styles.pendingImageRemoveBtn,
                        pressed && { opacity: 0.78 },
                      ]}>
                      <Text style={styles.pendingImageRemoveText}>✕</Text>
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            ) : null}

            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Message Raven..."
              placeholderTextColor={RavenColors.textMuted}
              multiline
              scrollEnabled
              submitBehavior="newline"
              textAlignVertical="top"
              style={styles.composerInput}
            />

            <View style={styles.composerToolbar}>
              <View style={styles.composerToolsLeft}>
                <GlassIconButton
                  size={32}
                  onPress={() => setAttachMenuOpen((prev) => !prev)}
                  accessibilityLabel="Attach file, photo, or switch model">
                  <Text style={styles.plusText}>{attachMenuOpen ? '×' : '+'}</Text>
                </GlassIconButton>

                <Pressable
                  onPress={toggleThinkMode}
                  accessibilityLabel="Toggle deeper reasoning mode"
                  style={({ pressed }) => [
                    styles.thinkTogglePill,
                    thinkMode && styles.thinkTogglePillActive,
                    pressed && { opacity: 0.78 },
                  ]}>
                  <Text
                    style={[
                      styles.thinkToggleText,
                      thinkMode && styles.thinkToggleTextActive,
                    ]}>
                    {thinkMode ? '✦ Think: On' : '✦ Think: Off'}
                  </Text>
                </Pressable>
              </View>

              {isGenerating ? (
                <GlassIconButton
                  size={34}
                  variant="crimson"
                  onPress={() => void stopGenerating()}
                  accessibilityLabel={isStopping ? 'Stopping generation' : 'Stop generation'}>
                  <Text style={styles.sendIcon}>{isStopping ? '…' : '■'}</Text>
                </GlassIconButton>
              ) : (
                <GlassIconButton
                  size={34}
                  variant="crimson"
                  onPress={handleSend}
                  accessibilityLabel="Send message">
                  <Text style={styles.sendIcon}>↑</Text>
                </GlassIconButton>
              )}
            </View>
          </GlassCapsule>
          <Text style={styles.disclaimerText}>AI can make mistakes.</Text>
        </View>
      </KeyboardAvoidingView>

      <ModelSwitcherSheet />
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

function InlineSpanText({
  text,
  baseStyle,
}: {
  text: string;
  baseStyle: object | Array<object | false | undefined>;
}) {
  const spans = parseInlineSpans(text);
  return (
    <Text selectable style={baseStyle}>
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
  );
}

function TableCard({
  headers,
  rows,
  onCopy,
}: {
  headers: string[];
  rows: string[][];
  onCopy: (text: string, label: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const markdown = [
      `| ${headers.join(' | ')} |`,
      `| ${headers.map(() => '---').join(' | ')} |`,
      ...rows.map((r) => `| ${r.join(' | ')} |`),
    ].join('\n');
    onCopy(markdown, 'Table copied');
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <View style={styles.tableCard}>
      <View style={styles.tableToolbar}>
        <Text style={[styles.codeLang, RavenMonoStyle]}>table</Text>
        <Pressable
          onPress={handleCopy}
          hitSlop={8}
          accessibilityLabel="Copy table"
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
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View>
          <View style={styles.tableHeaderRow}>
            {headers.map((header, idx) => (
              <View key={`h_${idx}`} style={styles.tableCell}>
                <InlineSpanText text={header} baseStyle={styles.tableHeaderText} />
              </View>
            ))}
          </View>
          {rows.map((row, rIdx) => (
            <View
              key={`r_${rIdx}`}
              style={[styles.tableRow, rIdx === rows.length - 1 && styles.tableLastRow]}>
              {row.map((cell, cIdx) => (
                <View key={`c_${rIdx}_${cIdx}`} style={styles.tableCell}>
                  <InlineSpanText text={cell} baseStyle={styles.tableCellText} />
                </View>
              ))}
            </View>
          ))}
        </View>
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

        return (
          <View key={idx} style={bulletMatch ? styles.bulletRow : undefined}>
            {bulletMatch ? <Text style={styles.bulletGlyph}>•</Text> : null}
            <InlineSpanText
              text={contentLine}
              baseStyle={[
                styles.assistantText,
                bulletMatch && styles.flex1,
                headingMatch && styles.headingText,
              ]}
            />
          </View>
        );
      })}
    </View>
  );
}

function ThoughtAccordion({
  reasoning,
  durationMs,
  streamingReasoning,
  expanded,
  onToggle,
}: {
  reasoning: string;
  durationMs?: number;
  streamingReasoning: boolean;
  expanded: boolean;
  onToggle: () => void;
}) {
  const seconds = durationMs !== undefined ? `${(durationMs / 1000).toFixed(1)}s` : '';

  return (
    <View style={styles.thoughtCard}>
      <Pressable
        onPress={onToggle}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'Hide reasoning' : 'Expand reasoning'}
        style={({ pressed }) => [styles.thoughtHeader, pressed && { opacity: 0.78 }]}>
        <Text style={styles.thoughtTitle}>
          {streamingReasoning
            ? '✦ Thinking…'
            : `✦ Thought${seconds ? ` for ${seconds}` : ''} (reasoning hidden)`}
        </Text>
        <Text style={[styles.thoughtToggle, RavenMonoStyle]}>
          {expanded ? 'Hide ▴' : 'Expand ▾'}
        </Text>
      </Pressable>
      {expanded ? (
        <ScrollView
          style={styles.thoughtScroll}
          nestedScrollEnabled
          showsVerticalScrollIndicator>
          <Text selectable style={styles.thoughtBody}>
            {reasoning}
          </Text>
        </ScrollView>
      ) : null}
    </View>
  );
}

function MessageBubble({
  item,
  isStreaming,
  thoughtExpanded,
  onToggleThought,
  onOpenModelSwitcher,
  onCopyText,
}: {
  item: UiChatMessage;
  isStreaming: boolean;
  thoughtExpanded: boolean;
  onToggleThought: () => void;
  onOpenModelSwitcher: () => void;
  onCopyText: (text: string, label: string) => void;
}) {
  const [copiedReply, setCopiedReply] = useState(false);

  if (item.role === 'user') {
    return (
      <Animated.View entering={FadeInUp.duration(220)} style={styles.userBubble}>
        {item.images && item.images.length > 0 ? (
          <View style={styles.userThumbRow}>
            {item.images.map((img) => (
              <Image
                key={img.uri}
                source={{ uri: img.uri }}
                style={styles.userMsgThumb}
                resizeMode="cover"
              />
            ))}
          </View>
        ) : null}
        <Text style={styles.userText}>{item.content}</Text>
      </Animated.View>
    );
  }

  const isCloud = item.badge.origin === 'cloud';
  const provenanceLabel = isCloud ? `Cloud • ${item.badge.provider}` : 'On-device';
  const segments = item.content ? splitMessageSegments(item.content) : [];
  const hasReasoning = Boolean(item.reasoningContent);
  const streamingReasoning = isStreaming && hasReasoning && !item.content;
  const waitingFirstToken = isStreaming && !item.content && !hasReasoning;

  const metaParts: string[] = [provenanceLabel];
  if (item.tokensPerSec) metaParts.push(`${item.tokensPerSec} tok/s`);
  if (item.completionTokens) metaParts.push(`${item.completionTokens} tok`);
  if (isStreaming && item.content) metaParts.push('Streaming…');

  return (
    <Animated.View entering={FadeInUp.duration(220)} style={styles.assistantWrap}>
      {item.retrievalNote || isCloud ? (
        <View style={styles.pillRow}>
          {isCloud ? <MattePill label={provenanceLabel} crimson /> : null}
          {item.retrievalNote ? <MattePill label={item.retrievalNote} /> : null}
        </View>
      ) : null}

      {hasReasoning && item.reasoningContent ? (
        <ThoughtAccordion
          reasoning={item.reasoningContent}
          durationMs={item.thoughtDurationMs}
          streamingReasoning={streamingReasoning}
          expanded={thoughtExpanded}
          onToggle={onToggleThought}
        />
      ) : null}

      {item.ocrNotice ? (
        <View style={[styles.noticeCard, { borderColor: RavenColors.crimsonBorder }]}>
          <Text style={styles.noticeText}>{item.ocrNotice}</Text>
          {/vision|cannot process images|ocr failed|no readable text/i.test(item.ocrNotice) ? (
            <View style={{ marginTop: 6, alignSelf: 'flex-start' }}>
              <MattePill label="Try Vision Model" crimson onPress={onOpenModelSwitcher} />
            </View>
          ) : null}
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
        ) : seg.type === 'table' ? (
          <TableCard
            key={`${item.id}_table_${idx}`}
            headers={seg.headers}
            rows={seg.rows}
            onCopy={onCopyText}
          />
        ) : (
          <RichTextBlock key={`${item.id}_txt_${idx}`} text={seg.body} />
        )
      )}

      {item.badge.privacyNote ? (
        <Text style={styles.privacyNote}>{item.badge.privacyNote}</Text>
      ) : null}

      {(item.content || item.tokensPerSec || item.completionTokens) ? (
        <View style={styles.footerMetaRow}>
          <Text style={[styles.telemetryText, RavenMonoStyle]}>
            {metaParts.join(' • ')}
          </Text>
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
  tableCard: {
    backgroundColor: RavenColors.codeBg,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    marginTop: 4,
    gap: 8,
  },
  tableToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
    paddingBottom: 6,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: RavenColors.bgSurface,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderStrong,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
  },
  tableLastRow: {
    borderBottomWidth: 0,
  },
  tableCell: {
    minWidth: 112,
    maxWidth: 210,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRightWidth: 1,
    borderRightColor: RavenColors.borderHairline,
  },
  tableHeaderText: {
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 18,
    color: RavenColors.textPrimary,
  },
  tableCellText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: RavenColors.textSecondary,
  },
  thoughtScroll: {
    maxHeight: 220,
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
  attachMenuCard: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 4,
  },
  attachMenuRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pendingChipsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 2,
  },
  pendingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: RavenColors.bgSurface,
    borderWidth: 1,
    borderColor: RavenColors.crimsonBorder,
    maxWidth: 210,
  },
  pendingChipText: {
    fontSize: 11.5,
    color: RavenColors.textPrimary,
    flexShrink: 1,
  },
  pendingChipRemove: {
    fontSize: 11,
    color: RavenColors.crimsonText,
    fontWeight: '700',
  },
  visionWarningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 2,
    borderColor: RavenColors.crimsonBorder,
  },
  visionWarningText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    color: RavenColors.textSecondary,
  },
  pendingImageThumbWrap: {
    position: 'relative',
    width: 60,
    height: 60,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: RavenColors.crimsonBorder,
    backgroundColor: RavenColors.bgSurface,
  },
  pendingImageThumb: {
    width: '100%',
    height: '100%',
  },
  pendingImageRemoveBtn: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(10, 10, 14, 0.85)',
    borderWidth: 1,
    borderColor: RavenColors.crimsonBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingImageRemoveText: {
    fontSize: 10.5,
    lineHeight: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  userThumbRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  userMsgThumb: {
    width: 68,
    height: 68,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
  },
  composerDock: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    flexDirection: 'column',
    gap: 6,
  },
  composerInput: {
    width: '100%',
    fontSize: 14.5,
    lineHeight: 20,
    color: RavenColors.textPrimary,
    minHeight: 28,
    maxHeight: 120,
    paddingTop: 4,
    paddingBottom: 2,
    paddingHorizontal: 2,
  },
  composerToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  composerToolsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  thinkTogglePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: RavenColors.bgSurface,
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
  },
  thinkTogglePillActive: {
    backgroundColor: RavenColors.crimsonTint,
    borderColor: RavenColors.crimsonBorder,
  },
  thinkToggleText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: RavenColors.textSecondary,
  },
  thinkToggleTextActive: {
    color: RavenColors.crimsonPillText,
  },
  thoughtCard: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  thoughtHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  thoughtTitle: {
    fontSize: 12,
    fontWeight: '500',
    color: RavenColors.crimsonText,
  },
  thoughtToggle: {
    fontSize: 11,
    color: RavenColors.textSecondary,
  },
  thoughtBody: {
    fontSize: 12.5,
    lineHeight: 18,
    color: RavenColors.textSecondary,
    borderTopWidth: 1,
    borderTopColor: RavenColors.borderHairline,
    paddingTop: 8,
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
