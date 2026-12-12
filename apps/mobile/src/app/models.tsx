import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import {
  AnimatedProgressBar,
  GlassButton,
  MattePill,
} from '@/components/raven/LiquidGlass';
import { WorkspaceTopBar } from '@/components/raven/WorkspaceTopBar';
import { RavenColors, RavenMonoStyle } from '@/constants/ravenTheme';
import { M1_STARTER_MODEL } from '@/services/m1LocalModel';
import { useRavenStore } from '@/store/useRavenStore';

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export default function ModelsScreen() {
  const router = useRouter();
  const {
    freeStorageBytes,
    totalStorageBytes,
    installedGgufs,
    recommendations,
    localEngineReady,
    localLoadStatus,
    localLoadProgress,
    localModelLabel,
    localError,
    activeModelId,
    lastBenchmark,
    starterInstalled,
    refreshInstalledModels,
    downloadAndLoadStarterModel,
    cancelStarterModelDownload,
    loadInstalledStarterModel,
    loadLocalModelRecord,
    pickAndLoadLocalModel,
    unloadLocalModel,
    removeLocalModel,
    runLocalBenchmark,
    showToast,
  } = useRavenStore();

  const usedModelBytes = installedGgufs.reduce((sum, m) => sum + m.sizeBytes, 0);
  const freeFrac =
    totalStorageBytes > 0
      ? Math.min(1, Math.max(0.08, (totalStorageBytes - freeStorageBytes) / totalStorageBytes))
      : 0.2;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <WorkspaceTopBar
        title="Models & Storage"
        subtitle={`${formatBytes(usedModelBytes)} models • ${formatBytes(freeStorageBytes)} free`}
        rightAccessibilityLabel="Refresh installed models"
        onRightPress={() => {
          refreshInstalledModels();
          showToast('Local GGUF storage refreshed');
        }}
        rightIcon={
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
            <Path
              d="M20 11A8 8 0 1 0 18.3 16.5M20 4V11H13"
              stroke={RavenColors.textPrimary}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        }
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Storage Bar */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.secText}>Internal App Storage</Text>
            <Text style={[styles.monoText, RavenMonoStyle]}>
              {formatBytes(usedModelBytes)} models / {formatBytes(freeStorageBytes)} free
            </Text>
          </View>
          <View style={styles.barSpacer}>
            <AnimatedProgressBar progress={freeFrac} />
          </View>
        </View>

        {/* Active M1 Runtime */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardHeading}>Local Engine (`llama.rn`)</Text>
            <MattePill
              label={localEngineReady ? 'Loaded' : localLoadStatus}
              crimson={localEngineReady}
              mono
            />
          </View>
          <Text style={[styles.subMono, RavenMonoStyle]}>
            {localEngineReady
              ? `Active: ${localModelLabel}`
              : `${M1_STARTER_MODEL.displayName} (~${M1_STARTER_MODEL.approxSizeMb} MB, nCtx ${M1_STARTER_MODEL.nCtx})`}
          </Text>

          {localLoadStatus === 'downloading' || localLoadStatus === 'loading' ? (
            <View style={styles.barSpacer}>
              <Text style={[styles.subMono, RavenMonoStyle]}>
                {localLoadStatus === 'downloading'
                  ? `Downloading GGUF • ${Math.round(localLoadProgress * 100)}%`
                  : `Mapping weights into RAM • ${Math.round(localLoadProgress * 100)}%`}
              </Text>
              <AnimatedProgressBar progress={localLoadProgress} />
            </View>
          ) : null}

          {localError ? <Text style={styles.errorText}>{localError}</Text> : null}

          {lastBenchmark ? (
            <Text style={[styles.subMono, RavenMonoStyle]}>
              Bench: {lastBenchmark.decodeTokensPerSec} tok/s decode •{' '}
              {lastBenchmark.promptTokensPerSec} tok/s prompt
            </Text>
          ) : null}

          <View style={styles.btnGrid}>
            {localEngineReady ? (
              <>
                <GlassButton
                  label="Run Bench"
                  variant="crimson"
                  onPress={() => void runLocalBenchmark()}
                  style={styles.flex1}
                />
                <GlassButton
                  label="Unload"
                  onPress={() => void unloadLocalModel()}
                  style={styles.flex1}
                />
              </>
            ) : localLoadStatus === 'downloading' ? (
              <GlassButton
                label="Cancel Download"
                onPress={cancelStarterModelDownload}
                style={styles.flex1}
              />
            ) : (
              <GlassButton
                label={starterInstalled ? 'Load Qwen 0.5B' : 'Download Qwen 0.5B'}
                variant="crimson"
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
            label="Import local .gguf from device"
            onPress={() => void pickAndLoadLocalModel()}
          />
        </View>

        {/* Installed Local Models */}
        <View>
          <Text style={styles.sectionHeading}>Installed Local Models</Text>
          <View style={styles.group}>
            {installedGgufs.length === 0 ? (
              <View style={styles.groupRow}>
                <Text style={styles.secText}>
                  No GGUF models in app storage yet. Download Qwen 0.5B or import a .gguf file.
                </Text>
              </View>
            ) : (
              installedGgufs.map((m, idx) => {
                const isActive = localEngineReady && activeModelId === m.id;
                return (
                  <View
                    key={m.fileName}
                    style={[
                      styles.groupRow,
                      idx === installedGgufs.length - 1 && styles.lastRow,
                    ]}>
                    <View style={styles.flex1}>
                      <View style={styles.rowGap}>
                        <Text style={styles.rowTitle}>{m.displayName}</Text>
                        {isActive ? <MattePill label="Active" crimson /> : null}
                      </View>
                      <Text style={[styles.subMono, RavenMonoStyle]}>
                        {formatBytes(m.sizeBytes)} • {m.fileName}
                      </Text>
                    </View>
                    <View style={styles.rowGap}>
                      {!isActive ? (
                        <MattePill
                          label="Use"
                          onPress={() => void loadLocalModelRecord(m)}
                        />
                      ) : null}
                      <Pressable onPress={() => void removeLocalModel(m)}>
                        <Text style={styles.deleteBtn}>✕</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        </View>

        {/* Curated Catalog Preview */}
        <View>
          <Text style={styles.sectionHeading}>Curated Device-Fit Catalog (M2)</Text>
          <View style={styles.group}>
            {recommendations.map((rec, idx) => (
              <View
                key={rec.entry.id}
                style={[
                  styles.groupRow,
                  idx === recommendations.length - 1 && styles.lastRow,
                ]}>
                <View style={styles.flex1}>
                  <Text style={styles.rowTitle}>{rec.entry.displayName}</Text>
                  <Text style={[styles.subMono, RavenMonoStyle]}>
                    {formatBytes(rec.entry.sizeBytes)} • ~{rec.estimatedTokensPerSec} tok/s • nCtx{' '}
                    {rec.recommendedCtx}
                  </Text>
                </View>
                <MattePill
                  label="Fit View"
                  crimson
                  onPress={() => router.push('/models-fit')}
                />
              </View>
            ))}
          </View>
        </View>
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
    gap: 20,
  },
  card: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  cardHeading: {
    fontSize: 15,
    fontWeight: '600',
    color: RavenColors.textPrimary,
  },
  sectionHeading: {
    fontSize: 13.5,
    fontWeight: '600',
    letterSpacing: -0.1,
    color: RavenColors.textPrimary,
    marginBottom: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rowGap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex1: {
    flex: 1,
  },
  secText: {
    fontSize: 13,
    color: RavenColors.textSecondary,
  },
  monoText: {
    fontSize: 12,
    color: RavenColors.textPrimary,
  },
  subMono: {
    fontSize: 11.5,
    color: RavenColors.textSecondary,
  },
  barSpacer: {
    marginTop: 4,
    gap: 6,
  },
  btnGrid: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  errorText: {
    fontSize: 12,
    color: RavenColors.crimsonText,
  },
  group: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 18,
    overflow: 'hidden',
  },
  groupRow: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
  },
  lastRow: {
    borderBottomWidth: 0,
  },
  rowTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: RavenColors.textPrimary,
  },
  deleteBtn: {
    fontSize: 15,
    color: RavenColors.textMuted,
    paddingHorizontal: 6,
  },
});
