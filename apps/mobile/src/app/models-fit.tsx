import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AnimatedProgressBar,
  GlassButton,
  MattePill,
} from '@/components/raven/LiquidGlass';
import { WingDivider } from '@/components/raven/WingDivider';
import { RavenColors, RavenMonoStyle } from '@/constants/ravenTheme';
import { M1_STARTER_MODEL } from '@/services/m1LocalModel';
import { useRavenStore } from '@/store/useRavenStore';

function formatGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function ModelsFitScreen() {
  const router = useRouter();
  const {
    recommendations,
    localEngineReady,
    localLoadStatus,
    localLoadProgress,
    localError,
    lastBenchmark,
    starterInstalled,
    downloadAndLoadStarterModel,
    loadInstalledStarterModel,
    cancelStarterModelDownload,
    runLocalBenchmark,
    pickAndLoadLocalModel,
  } = useRavenStore();

  const starterBusy =
    localLoadStatus === 'downloading' || localLoadStatus === 'loading';

  const starterProgressLabel =
    localLoadStatus === 'downloading'
      ? `Downloading GGUF • ${Math.round(localLoadProgress * 100)}%`
      : localLoadStatus === 'loading'
        ? `Loading into llama.rn RAM • ${Math.round(localLoadProgress * 100)}%`
        : localEngineReady && lastBenchmark
          ? `Ready • ${lastBenchmark.decodeTokensPerSec} tok/s • ${lastBenchmark.promptTokensPerSec} pp tok/s`
          : localEngineReady
            ? 'Ready • Loaded in llama.rn'
            : '';

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>Recommended for your phone</Text>
        <WingDivider />

        {/* M1 Real Starter Card */}
        <View style={[styles.card, styles.cardPrimary]}>
          <View style={styles.cardHeader}>
            <MattePill label="M1 Live Starter" crimson />
            <Text style={styles.tags}>Chat • Fast CPU • Ungated</Text>
          </View>
          <Text style={styles.modelName}>{M1_STARTER_MODEL.displayName}</Text>
          <Text style={[styles.modelMeta, RavenMonoStyle]}>
            {M1_STARTER_MODEL.approxSizeMb} MB • nCtx {M1_STARTER_MODEL.nCtx} • Apache-2.0
          </Text>

          {starterBusy || localEngineReady ? (
            <View style={styles.progressWrap}>
              <Text style={[styles.progressText, RavenMonoStyle]}>
                {starterProgressLabel}
              </Text>
              <AnimatedProgressBar
                progress={localEngineReady ? 1 : localLoadProgress}
              />
            </View>
          ) : null}

          {localError ? <Text style={styles.errorText}>{localError}</Text> : null}

          <View style={styles.btnRow}>
            {localEngineReady ? (
              <>
                <GlassButton
                  label="Start Chatting"
                  variant="crimson"
                  onPress={() => router.push('/')}
                  style={styles.flex1}
                />
                <GlassButton
                  label="Bench"
                  onPress={() => void runLocalBenchmark()}
                />
              </>
            ) : localLoadStatus === 'downloading' ? (
              <GlassButton
                label="Cancel"
                onPress={cancelStarterModelDownload}
                style={styles.flex1}
              />
            ) : (
              <GlassButton
                label={
                  starterInstalled ? 'Load into RAM' : 'One-Tap Download'
                }
                variant="crimson"
                disabled={starterBusy}
                onPress={() =>
                  void (starterInstalled
                    ? loadInstalledStarterModel()
                    : downloadAndLoadStarterModel())
                }
                style={styles.flex1}
              />
            )}
          </View>

          <GlassButton
            label="Import local .gguf from phone"
            onPress={() => void pickAndLoadLocalModel()}
            style={styles.importBtn}
          />
        </View>

        {/* Recommender Previews */}
        {recommendations.map((rec) => {
          const isBest = rec.slot === 'best_fit';
          const slotLabel =
            rec.slot === 'best_fit'
              ? 'Best Fit'
              : rec.slot === 'faster'
                ? 'Faster'
                : 'Smarter';
          return (
            <View key={rec.entry.id} style={styles.card}>
              <View style={styles.cardHeader}>
                <MattePill label={slotLabel} crimson={isBest} />
                <Text style={styles.tags}>{rec.entry.tags.slice(0, 3).join(' • ')}</Text>
              </View>
              <Text style={styles.modelName}>{rec.entry.displayName}</Text>
              <Text style={[styles.modelMeta, RavenMonoStyle]}>
                {rec.entry.quant} • ~{rec.estimatedTokensPerSec} tok/s • Est{' '}
                {formatGb(rec.estimatedMemoryBytes)} RAM
              </Text>
              <View style={styles.btnRow}>
                <GlassButton
                  label="Open Models & Catalog"
                  onPress={() => router.push('/models')}
                  style={styles.flex1}
                />
              </View>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 36,
    gap: 14,
  },
  title: {
    fontSize: 23,
    fontWeight: '600',
    letterSpacing: -0.45,
    color: RavenColors.textPrimary,
  },
  card: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 18,
    padding: 16,
  },
  cardPrimary: {
    borderColor: 'rgba(184, 29, 44, 0.36)',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  tags: {
    fontSize: 11.5,
    color: RavenColors.textMuted,
  },
  modelName: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: RavenColors.textPrimary,
  },
  modelMeta: {
    fontSize: 12,
    color: RavenColors.textSecondary,
    marginTop: 3,
  },
  progressWrap: {
    marginTop: 12,
    gap: 8,
  },
  progressText: {
    fontSize: 11.5,
    color: RavenColors.textPrimary,
  },
  errorText: {
    fontSize: 12,
    color: RavenColors.crimsonText,
    marginTop: 10,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  flex1: {
    flex: 1,
  },
  importBtn: {
    marginTop: 8,
  },
});
