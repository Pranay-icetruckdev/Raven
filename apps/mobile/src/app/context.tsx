import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GlassButton } from '@/components/raven/LiquidGlass';
import { WorkspaceTopBar } from '@/components/raven/WorkspaceTopBar';
import { RavenColors, RavenMonoStyle } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';

export default function ContextScreen() {
  const [newFact, setNewFact] = useState('');
  const {
    pinnedMemory,
    showOriginalTurns,
    addPinnedMemory,
    removePinnedMemory,
    toggleOriginalTurns,
    showToast,
  } = useRavenStore();

  const handleAdd = () => {
    if (!newFact.trim()) return;
    addPinnedMemory(newFact);
    setNewFact('');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <WorkspaceTopBar
        title="Context & Memory"
        subtitle="q8_0 KV • prefix cached (M4)"
        rightAccessibilityLabel="KV cache info"
        onRightPress={() =>
          showToast('Prefix layers 1 & 2 stay byte-identical for KV cache reuse')
        }
        rightIcon={<Text style={styles.infoIcon}>i</Text>}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Context Budget Meter */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardHeading}>Active Context Budget</Text>
            <Text style={[styles.budgetValue, RavenMonoStyle]}>1,540 / 2,048</Text>
          </View>
          <View style={styles.budgetBar}>
            <View style={{ width: '10%', backgroundColor: '#52525B' }} />
            <View style={{ width: '9%', backgroundColor: '#F4F4F6' }} />
            <View style={{ width: '15%', backgroundColor: '#8A1622' }} />
            <View style={{ width: '14%', backgroundColor: RavenColors.crimson }} />
            <View style={{ width: '27%', backgroundColor: RavenColors.crimsonHighlight }} />
          </View>
          <Text style={styles.legendText}>
            System • Pinned • Summary • Retrieved • Recent
          </Text>
        </View>

        {/* Pinned Memory */}
        <View>
          <Text style={styles.sectionHeading}>Pinned Memory (KV Prefix Cached)</Text>
          <View style={styles.card}>
            <View style={styles.memList}>
              {pinnedMemory.map((item, idx) => (
                <View key={`${item}_${idx}`} style={styles.memRow}>
                  <Text style={styles.memText}>{item}</Text>
                  <Pressable onPress={() => removePinnedMemory(idx)}>
                    <Text style={styles.deleteBtn}>✕</Text>
                  </Pressable>
                </View>
              ))}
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

        {/* Rolling Summary */}
        <View>
          <View style={styles.summaryHeader}>
            <Text style={[styles.sectionHeading, { marginBottom: 0 }]}>Rolling Summary</Text>
            <Pressable onPress={toggleOriginalTurns}>
              <Text style={styles.toggleLink}>
                {showOriginalTurns ? 'Show summary' : 'View original turns'}
              </Text>
            </Pressable>
          </View>
          <View style={styles.card}>
            <Text style={styles.summaryBody}>
              {showOriginalTurns
                ? 'Turn #8: "Implement left-rotation without sentinel nodes." — Turn #9: "Ensure root pointer updates when x->parent is null."'
                : 'Working through C++20 Red-Black Tree balancing operations and Raven local-first Q4_K_M inference.'}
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
