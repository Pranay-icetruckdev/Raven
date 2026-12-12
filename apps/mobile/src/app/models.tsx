import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { UseCaseIntent } from '@raven/contracts';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { M1_STARTER_MODEL } from '@/services/m1LocalModel';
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
    localEngineReady,
    localLoadStatus,
    localLoadProgress,
    localModelLabel,
    starterInstalled,
    lastBenchmark,
    toggleIntent,
    setPrefersSpeed,
    startMockDownload,
    loadInstalledStarterModel,
    pickAndLoadLocalModel,
    unloadLocalModel,
    removeStarterModel,
    runLocalBenchmark,
  } = useRavenStore();

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="subtitle">Models & Local Engine (M1)</ThemedText>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">M1 Real Inference (`llama.rn`)</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Starter: {M1_STARTER_MODEL.displayName} (~{M1_STARTER_MODEL.approxSizeMb} MB, nCtx{' '}
              {M1_STARTER_MODEL.nCtx})
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Status:{' '}
              {localEngineReady
                ? `Loaded (${localModelLabel})`
                : `${localLoadStatus}${localLoadProgress > 0 ? ` (${Math.round(localLoadProgress * 100)}%)` : ''}`}
            </ThemedText>
            <View style={styles.chipRow}>
              {localEngineReady ? (
                <>
                  <Pressable onPress={() => void runLocalBenchmark()}>
                    <ThemedView type="backgroundSelected" style={styles.toggle}>
                      <ThemedText type="smallBold">Run Bench</ThemedText>
                    </ThemedView>
                  </Pressable>
                  <Pressable onPress={() => void unloadLocalModel()}>
                    <ThemedView type="background" style={styles.toggle}>
                      <ThemedText type="small">Unload</ThemedText>
                    </ThemedView>
                  </Pressable>
                </>
              ) : (
                <Pressable onPress={() => void loadInstalledStarterModel()}>
                  <ThemedView type="backgroundSelected" style={styles.toggle}>
                    <ThemedText type="smallBold">
                      {starterInstalled ? 'Load Starter GGUF' : 'Download & Load Starter'}
                    </ThemedText>
                  </ThemedView>
                </Pressable>
              )}
              <Pressable onPress={() => void pickAndLoadLocalModel()}>
                <ThemedView type="background" style={styles.toggle}>
                  <ThemedText type="small">Pick Local .gguf</ThemedText>
                </ThemedView>
              </Pressable>
              {starterInstalled ? (
                <Pressable onPress={() => void removeStarterModel()}>
                  <ThemedView type="background" style={styles.toggle}>
                    <ThemedText type="small">Delete Starter</ThemedText>
                  </ThemedView>
                </Pressable>
              ) : null}
            </View>
            {lastBenchmark ? (
              <ThemedText type="small" themeColor="textSecondary">
                Last bench: prompt {lastBenchmark.promptTokensPerSec} tok/s • decode{' '}
                {lastBenchmark.decodeTokensPerSec} tok/s
              </ThemedText>
            ) : null}
          </ThemedView>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">Silent Device Profile (Mock 4 GB Tier until M3)</ThemedText>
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

          <ThemedText type="smallBold">Catalog Preview (M2 Download Manager)</ThemedText>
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
