import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GlassButton } from '@/components/raven/LiquidGlass';
import { WorkspaceTopBar } from '@/components/raven/WorkspaceTopBar';
import { RavenColors, RavenMonoStyle } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';

export default function ContextScreen() {
  const [newFact, setNewFact] = useState('');
  const {
    chats,
    activeChatId,
    pinnedMemory,
    showOriginalTurns,
    activeContextStats,
    activeChatSummary,
    addPinnedMemory,
    removePinnedMemory,
    toggleOriginalTurns,
    refreshActiveContext,
    summariseActiveChatNow,
    showToast,
  } = useRavenStore();

  useEffect(() => {
    void refreshActiveContext();
  }, [activeChatId, refreshActiveContext]);

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;
  const budgetTokens = activeContextStats?.budgetTokens ?? 1536;
  const usedTokens = activeContextStats?.usedTokens ?? 0;
  const pct = (tokens: number) =>
    `${Math.min(100, Math.max(tokens > 0 ? 3 : 0, Math.round((tokens / Math.max(1, budgetTokens)) * 100)))}%`;

  const layer = activeContextStats?.layerTokens ?? {
    system: 48,
    pinned: pinnedMemory.length * 10,
    summary: activeChatSummary?.tokenCount ?? 0,
    retrieved: 0,
    recent: 0,
    user: 0,
  };

  const originalTurnsPreview = activeChat?.messages
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'You' : 'Raven'}: "${m.content.slice(0, 120)}${m.content.length > 120 ? '…' : ''}"`)
    .join('\n\n');

  const handleAdd = () => {
    if (!newFact.trim()) return;
    addPinnedMemory(newFact);
    setNewFact('');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <WorkspaceTopBar
        title="Context & Memory"
        subtitle={
          activeChat ? `q8_0 KV • ${activeChat.title}` : 'q8_0 KV • No active chat'
        }
        rightAccessibilityLabel="KV cache info"
        onRightPress={() =>
          showToast('System + Pinned + Summary stay byte-identical at prompt start for KV reuse')
        }
        rightIcon={<Text style={styles.infoIcon}>i</Text>}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Live Context Budget Meter */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardHeading}>Active Context Budget</Text>
            <Text style={[styles.budgetValue, RavenMonoStyle]}>
              {usedTokens.toLocaleString()} / {budgetTokens.toLocaleString()}
            </Text>
          </View>
          <View style={styles.budgetBar}>
            <View style={{ width: pct(layer.system), backgroundColor: '#52525B' }} />
            <View style={{ width: pct(layer.pinned), backgroundColor: '#F4F4F6' }} />
            <View style={{ width: pct(layer.summary), backgroundColor: '#8A1622' }} />
            <View style={{ width: pct(layer.retrieved), backgroundColor: RavenColors.crimson }} />
            <View style={{ width: pct(layer.recent + layer.user), backgroundColor: RavenColors.crimsonHighlight }} />
          </View>
          <Text style={styles.legendText}>
            System ({layer.system}) • Pinned ({layer.pinned}) • Summary ({layer.summary}) • Retrieved ({layer.retrieved}) • Recent ({layer.recent + layer.user})
          </Text>
        </View>

        {/* Pinned Memory */}
        <View>
          <Text style={styles.sectionHeading}>Pinned Memory (KV Prefix Cached)</Text>
          <View style={styles.card}>
            <View style={styles.memList}>
              {pinnedMemory.length === 0 ? (
                <Text style={styles.summaryBody}>
                  No pinned memories yet — add facts or preferences you want carried across every chat.
                </Text>
              ) : (
                pinnedMemory.map((item, idx) => (
                  <View key={`${item}_${idx}`} style={styles.memRow}>
                    <Text style={styles.memText}>{item}</Text>
                    <Pressable onPress={() => removePinnedMemory(idx)}>
                      <Text style={styles.deleteBtn}>✕</Text>
                    </Pressable>
                  </View>
                ))
              )}
            </View>
            <View style={styles.addRow}>
              <TextInput
                value={newFact}
                onChangeText={setNewFact}
                placeholder="Add persistent memory..."
                placeholderTextColor={RavenColors.textMuted}
                style={styles.input}
                onSubmitEditing={handleAdd}
              />
              <GlassButton label="Add" onPress={handleAdd} style={styles.addBtn} />
            </View>
          </View>
        </View>

        {/* Live Rolling Summary */}
        <View>
          <View style={styles.summaryHeader}>
            <Text style={[styles.sectionHeading, { marginBottom: 0 }]}>Rolling Summary</Text>
            <View style={{ flexDirection: 'row', gap: 14 }}>
              <Pressable onPress={() => void summariseActiveChatNow()}>
                <Text style={styles.toggleLink}>Summarise now</Text>
              </Pressable>
              <Pressable onPress={toggleOriginalTurns}>
                <Text style={styles.toggleLink}>
                  {showOriginalTurns ? 'Show summary' : 'View original turns'}
                </Text>
              </Pressable>
            </View>
          </View>
          <View style={styles.card}>
            <Text style={styles.summaryBody}>
              {showOriginalTurns
                ? originalTurnsPreview || 'No messages in the active chat yet.'
                : activeChatSummary?.summaryText ||
                  (activeChat
                    ? `All ${activeChat.messages.length} turn(s) in "${activeChat.title}" currently fit in context without needing compression yet. Compression triggers automatically after 6+ turns overflow the window.`
                    : 'Open or send a chat first to inspect its rolling summary.')}
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 36,
    gap: 20,
  },
  infoIcon: {
    fontSize: 14,
    fontWeight: '600',
    color: RavenColors.textPrimary,
  },
  card: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 18,
    padding: 16,
    gap: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardHeading: {
    fontSize: 14,
    fontWeight: '600',
    color: RavenColors.textPrimary,
  },
  budgetValue: {
    fontSize: 12.5,
    color: RavenColors.crimsonText,
  },
  budgetBar: {
    flexDirection: 'row',
    height: 10,
    borderRadius: 999,
    overflow: 'hidden',
    gap: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  legendText: {
    fontSize: 11.5,
    color: RavenColors.textSecondary,
  },
  sectionHeading: {
    fontSize: 13.5,
    fontWeight: '600',
    color: RavenColors.textPrimary,
    marginBottom: 10,
  },
  memList: {
    gap: 10,
  },
  memRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  memText: {
    fontSize: 14,
    color: RavenColors.textPrimary,
    flex: 1,
  },
  deleteBtn: {
    fontSize: 14,
    color: RavenColors.textMuted,
    paddingHorizontal: 6,
  },
  addRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: 'rgba(9, 9, 12, 0.65)',
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: RavenColors.textPrimary,
  },
  addBtn: {
    minWidth: 72,
  },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  toggleLink: {
    fontSize: 12,
    fontWeight: '500',
    color: RavenColors.crimsonText,
  },
  summaryBody: {
    fontSize: 13.5,
    lineHeight: 21,
    color: RavenColors.textSecondary,
  },
});
