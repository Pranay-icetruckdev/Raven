import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { UseCaseIntent } from '@raven/contracts';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { useRavenStore } from '@/store/useRavenStore';

const ALL_INTENTS: Array<{ id: UseCaseIntent; label: string }> = [
  { id: 'chatting', label: 'Chatting' },
  { id: 'study', label: 'Study' },
  { id: 'coding', label: 'Coding' },
  { id: 'writing', label: 'Writing & scripts' },
  { id: 'summarise', label: 'Summarise docs' },
  { id: 'images', label: 'Understand images' },
];

function formatGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function ModelsScreen() {
  const {
    deviceProfile,
    intents,
    prefersSpeed,
    recommendations,
    downloads,
    toggleIntent,
    setPrefersSpeed,
    startMockDownload,
  } = useRavenStore();

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="subtitle">Models & Device Fit (M0)</ThemedText>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">Silent Device Profile (Mock 4 GB Tier)</ThemedText>
            {deviceProfile ? (
              <ThemedText type="small" themeColor="textSecondary">
                RAM: {formatGb(deviceProfile.totalRamBytes)} total /{' '}
                {formatGb(deviceProfile.availRamBytes)} free • Storage:{' '}
                {formatGb(deviceProfile.freeStorageBytes)} free • ABI:{' '}
                {deviceProfile.abi.join(', ')}
              </ThemedText>
            ) : (
              <ThemedText type="small" themeColor="textSecondary">
                Scanning device...
              </ThemedText>
            )}
          </ThemedView>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">Use-case checklist (pick up to 3)</ThemedText>
            <View style={styles.chipRow}>
              {ALL_INTENTS.map((item) => {
                const selected = intents.includes(item.id);
                return (
                  <Pressable key={item.id} onPress={() => toggleIntent(item.id)}>
                    <ThemedView
                      type={selected ? 'backgroundSelected' : 'background'}
                      style={styles.chip}>
                      <ThemedText type="small">{item.label}</ThemedText>
                    </ThemedView>
                  </Pressable>
                );
              })}
            </View>
            <Pressable onPress={() => setPrefersSpeed(!prefersSpeed)}>
              <ThemedView type="backgroundSelected" style={styles.toggle}>
                <ThemedText type="small">
                  Priority: {prefersSpeed ? 'Prefer faster replies' : 'Prefer smarter replies'}
                </ThemedText>
              </ThemedView>
            </Pressable>
          </ThemedView>

          <ThemedText type="smallBold">Recommendations</ThemedText>
          {recommendations.length === 0 ? (
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="small" themeColor="textSecondary">
                No local model fits this device RAM budget for the selected constraints (e.g.
                on-device vision requires 6 GB+ tier). Use OCR fallback or cloud mode.
              </ThemedText>
            </ThemedView>
          ) : (
            recommendations.map((rec) => {
              const dl = downloads[rec.entry.id];
              return (
                <ThemedView key={rec.entry.id} type="backgroundElement" style={styles.card}>
                  <ThemedText type="smallBold">
                    [{rec.slot.toUpperCase()}] {rec.entry.displayName}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {rec.entry.quant} • ~{rec.estimatedTokensPerSec} tok/s est • nCtx{' '}
                    {rec.recommendedCtx} • Est RAM {formatGb(rec.estimatedMemoryBytes)}
                  </ThemedText>
                  <Pressable onPress={() => void startMockDownload(rec.entry)}>
                    <ThemedView type="backgroundSelected" style={styles.toggle}>
                      <ThemedText type="smallBold">
                        {dl?.status === 'completed'
                          ? 'Installed (mock)'
                          : dl
                            ? `${dl.status} (${Math.round(dl.progress * 100)}%)`
                            : 'One-tap Download (mock)'}
                      </ThemedText>
                    </ThemedView>
                  </Pressable>
                </ThemedView>
              );
            })
          )}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, paddingBottom: BottomTabInset + Spacing.two },
  scroll: { padding: Spacing.three, gap: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: Spacing.three },
  toggle: {
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.three,
  },
});
