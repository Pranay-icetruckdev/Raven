import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { CatalogEntry } from '@raven/contracts';

import {
  AnimatedProgressBar,
  GlassButton,
  MattePill,
} from '@/components/raven/LiquidGlass';
import { WingDivider } from '@/components/raven/WingDivider';
import { RavenColors, RavenMonoStyle } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';

function formatGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export default function ModelsFitScreen() {
  const router = useRouter();
  const [licenseModalEntry, setLicenseModalEntry] = useState<CatalogEntry | null>(null);
  const {
    deviceProfile,
    deviceLabel,
    ramTier,
    safeMemoryBudgetBytes,
    freeStorageBytes,
    recommendations,
    installedGgufs,
    downloads,
    acceptedLicenses,
    localEngineReady,
    activeModelId,
    isRunningBench,
    lastBenchmark,
    refreshDeviceProfile,
    loadLocalModelRecord,
    pickAndLoadLocalModel,
    runLocalBenchmark,
    acceptCatalogLicense,
    preflightCatalogDownload,
    startCatalogDownload,
    pauseCatalogDownload,
    resumeCatalogDownload,
    cancelCatalogDownload,
    completeOnboarding,
    showToast,
  } = useRavenStore();

  const handleContinueToChat = async () => {
    await completeOnboarding();
    router.replace('/');
  };

  const confirmAndDownload = async (entry: CatalogEntry, acceptedOverride?: boolean) => {
    const preflight = await preflightCatalogDownload(entry, {
      acceptedLicense: acceptedOverride ?? Boolean(acceptedLicenses[entry.id]),
      allowMobileData: false,
    });

    if (preflight.blockingReason === 'insufficient_storage') {
      const reqMb = Math.ceil(preflight.requiredBytes / (1024 * 1024));
      const freeMb = Math.floor(preflight.freeBytes / (1024 * 1024));
      Alert.alert(
        'Not Enough Free Storage',
        `${entry.displayName} needs ${reqMb} MB free (1.2x headroom). Only ${freeMb} MB free.`
      );
      return;
    }

    if (preflight.blockingReason === 'missing_license_acceptance') {
      setLicenseModalEntry(entry);
      return;
    }

    if (!preflight.ok) {
      showToast('Model is incompatible with this Android API level');
      return;
    }

    const hasMobileWarning = preflight.warnings.includes('mobile_data_over_200mb');
    const hasBatteryWarning = preflight.warnings.includes('battery_saver_or_low_battery');

    if (hasMobileWarning || hasBatteryWarning) {
      const parts: string[] = [];
      if (hasMobileWarning) {
        parts.push(`Cellular data detected (${formatBytes(entry.sizeBytes)}).`);
      }
      if (hasBatteryWarning) {
        parts.push('Battery saver or low battery is active.');
      }
      Alert.alert('Download Confirmation', parts.join(' '), [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Download',
          onPress: () =>
            void startCatalogDownload(entry, {
              allowMobileData: true,
              acceptedLicense: acceptedOverride ?? Boolean(acceptedLicenses[entry.id]),
            }),
        },
      ]);
      return;
    }

    void startCatalogDownload(entry, {
      allowMobileData: true,
      acceptedLicense: acceptedOverride ?? Boolean(acceptedLicenses[entry.id]),
    });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>Recommended for your phone</Text>
        <WingDivider />

        {/* Live Device Profile Telemetry Strip */}
        <View style={styles.telemetryCard}>
          <View style={styles.cardHeader}>
            <MattePill label={`Tier: ${ramTier.toUpperCase()}`} crimson mono />
            <Pressable onPress={() => void refreshDeviceProfile()}>
              <Text style={styles.rescanLink}>Rescan ↻</Text>
            </Pressable>
          </View>
          <Text style={[styles.telemetryMeta, RavenMonoStyle]}>
            {deviceLabel}
            {deviceProfile?.socModel ? ` • ${deviceProfile.socModel}` : ''} •{' '}
            {deviceProfile?.hasVulkan ? 'Vulkan' : 'CPU'} • Thermal:{' '}
            {deviceProfile?.thermalStatus ?? 'unknown'}
          </Text>
          <Text style={[styles.telemetrySub, RavenMonoStyle]}>
            Budget {formatGb(safeMemoryBudgetBytes)} • Avail RAM{' '}
            {formatGb(deviceProfile?.availRamBytes ?? 0)} /{' '}
            {formatGb(deviceProfile?.totalRamBytes ?? 0)} • Free storage{' '}
            {formatGb(freeStorageBytes)}
          </Text>
        </View>

        {/* Recommender Slot Cards */}
        {recommendations.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.modelName}>Tight memory or storage detected</Text>
            <Text style={styles.reasonText}>
              Free up storage or close background apps, then tap Rescan — or import a custom GGUF
              file from your device.
            </Text>
          </View>
        ) : (
          recommendations.map((rec) => {
            const isBest = rec.slot === 'best_fit';
            const slotLabel =
              rec.slot === 'best_fit'
                ? 'Best Fit'
                : rec.slot === 'faster'
                  ? 'Faster'
                  : 'Smarter';
            const installed = installedGgufs.find(
              (m) =>
                m.id === rec.entry.id ||
                m.fileName.toLowerCase() === rec.entry.file.toLowerCase()
            );
            const isActive =
              Boolean(installed) && localEngineReady && activeModelId === installed?.id;
            const dl = downloads[rec.entry.id];
            const isDownloading = dl?.status === 'downloading' || dl?.status === 'preflight';
            const isVerifying = dl?.status === 'verifying' || dl?.status === 'installing';
            const isPaused = dl?.status === 'paused';

            return (
              <View
                key={rec.entry.id}
                style={[styles.card, isBest && styles.cardPrimary]}>
                <View style={styles.cardHeader}>
                  <MattePill label={slotLabel} crimson={isBest} />
                  <Text style={styles.tags}>{rec.entry.tags.slice(0, 3).join(' • ')}</Text>
                </View>

                <Text style={styles.modelName}>{rec.entry.displayName}</Text>
                <Text style={[styles.modelMeta, RavenMonoStyle]}>
                  {formatBytes(rec.entry.sizeBytes)} • {rec.entry.quant} • ~
                  {rec.estimatedTokensPerSec} tok/s • Est {formatGb(rec.estimatedMemoryBytes)} RAM •
                  nCtx {rec.recommendedCtx}
                </Text>

                {rec.reasons.map((reason, idx) => (
                  <Text key={idx} style={styles.reasonText}>
                    • {reason}
                  </Text>
                ))}

                {isDownloading || isVerifying || isPaused ? (
                  <View style={styles.progressWrap}>
                    <Text style={[styles.progressText, RavenMonoStyle]}>
                      {isVerifying
                        ? 'Verifying SHA-256 checksum & installing...'
                        : isPaused
                          ? `Paused at ${formatBytes(dl?.bytesDownloaded ?? 0)} / ${formatBytes(rec.entry.sizeBytes)}`
                          : `Downloading • ${Math.round((dl?.progress ?? 0) * 100)}% (${formatBytes(dl?.bytesDownloaded ?? 0)})`}
                    </Text>
                    <AnimatedProgressBar progress={dl?.progress ?? 0} />
                  </View>
                ) : null}

                {dl?.status === 'failed' && dl.errorMessage ? (
                  <Text style={styles.errorText}>{dl.errorMessage}</Text>
                ) : null}

                <View style={styles.btnRow}>
                  {installed ? (
                    isActive ? (
                      <>
                        <GlassButton
                          label="Start Chatting"
                          variant="crimson"
                          onPress={() => void handleContinueToChat()}
                          style={styles.flex1}
                        />
                        <GlassButton
                          label={isRunningBench ? 'Benching...' : 'Bench'}
                          disabled={isRunningBench}
                          onPress={() => void runLocalBenchmark()}
                        />
                      </>
                    ) : (
                      <GlassButton
                        label="Load & Chat"
                        variant="crimson"
                        onPress={() =>
                          void loadLocalModelRecord(installed).then(() => handleContinueToChat())
                        }
                        style={styles.flex1}
                      />
                    )
                  ) : isDownloading ? (
                    <>
                      <GlassButton
                        label="Pause"
                        onPress={() => void pauseCatalogDownload(rec.entry.id)}
                        style={styles.flex1}
                      />
                      <GlassButton
                        label="Cancel"
                        onPress={() => void cancelCatalogDownload(rec.entry.id)}
                      />
                    </>
                  ) : isVerifying ? (
                    <GlassButton
                      label="Verifying SHA-256..."
                      disabled
                      onPress={() => undefined}
                      style={styles.flex1}
                    />
                  ) : isPaused ? (
                    <>
                      <GlassButton
                        label="Resume Download"
                        variant="crimson"
                        onPress={() => void resumeCatalogDownload(rec.entry)}
                        style={styles.flex1}
                      />
                      <GlassButton
                        label="Cancel"
                        onPress={() => void cancelCatalogDownload(rec.entry.id)}
                      />
                    </>
                  ) : (
                    <GlassButton
                      label="One-Tap Download"
                      variant={isBest ? 'crimson' : 'default'}
                      onPress={() => void confirmAndDownload(rec.entry)}
                      style={styles.flex1}
                    />
                  )}
                </View>
              </View>
            );
          })
        )}

        {/* Benchmark Calibration Summary */}
        {lastBenchmark ? (
          <View style={styles.telemetryCard}>
            <Text style={styles.scanEyebrow}>LATEST BENCHMARK CALIBRATION</Text>
            <Text style={[styles.telemetrySub, RavenMonoStyle]}>
              Decode {lastBenchmark.decodeTokensPerSec} tok/s • Prompt{' '}
              {lastBenchmark.promptTokensPerSec} tok/s • nCtx {lastBenchmark.nCtx}
            </Text>
          </View>
        ) : null}

        <GlassButton
          label="Import local .gguf from phone"
          onPress={() => void pickAndLoadLocalModel()}
        />

        <View style={styles.btnRow}>
          <GlassButton
            label="Browse All Models"
            onPress={() => {
              void completeOnboarding().then(() => router.replace('/models'));
            }}
            style={styles.flex1}
          />
          <GlassButton
            label="Continue to Chat"
            variant="crimson"
            onPress={() => void handleContinueToChat()}
            style={styles.flex1}
          />
        </View>
      </ScrollView>

      {/* License Acceptance Modal */}
      <Modal
        visible={Boolean(licenseModalEntry)}
        transparent
        animationType="fade"
        onRequestClose={() => setLicenseModalEntry(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modelName}>Model License Required</Text>
            <Text style={styles.reasonText}>
              {licenseModalEntry?.displayName} uses {licenseModalEntry?.license.name}. Review and
              accept terms before downloading.
            </Text>
            {licenseModalEntry?.license.url ? (
              <Pressable
                onPress={() => {
                  if (licenseModalEntry?.license.url) {
                    void Linking.openURL(licenseModalEntry.license.url);
                  }
                }}>
                <Text style={[styles.licenseLink, RavenMonoStyle]}>
                  {licenseModalEntry.license.url} ↗
                </Text>
              </Pressable>
            ) : null}
            <View style={styles.btnRow}>
              <GlassButton
                label="Cancel"
                onPress={() => setLicenseModalEntry(null)}
                style={styles.flex1}
              />
              <GlassButton
                label="Accept & Download"
                variant="crimson"
                onPress={() => {
                  const target = licenseModalEntry;
                  setLicenseModalEntry(null);
                  if (target) {
                    acceptCatalogLicense(target.id);
                    void confirmAndDownload(target, true);
                  }
                }}
                style={styles.flex1}
              />
            </View>
          </View>
        </View>
      </Modal>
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
  telemetryCard: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  rescanLink: {
    fontSize: 12,
    fontWeight: '600',
    color: RavenColors.crimsonText,
  },
  telemetryMeta: {
    fontSize: 12,
    color: RavenColors.textPrimary,
  },
  telemetrySub: {
    fontSize: 11.5,
    color: RavenColors.textSecondary,
  },
  scanEyebrow: {
    fontSize: 10.5,
    fontWeight: '600',
    color: RavenColors.textMuted,
    letterSpacing: 0.7,
  },
  card: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 18,
    padding: 16,
    gap: 6,
  },
  cardPrimary: {
    borderColor: 'rgba(184, 29, 44, 0.36)',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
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
    fontSize: 11.5,
    color: RavenColors.textSecondary,
  },
  reasonText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: RavenColors.textSecondary,
  },
  progressWrap: {
    marginTop: 6,
    gap: 6,
  },
  progressText: {
    fontSize: 11.5,
    color: RavenColors.textPrimary,
  },
  errorText: {
    fontSize: 12,
    color: RavenColors.crimsonText,
    marginTop: 4,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  flex1: {
    flex: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalCard: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
    borderRadius: 20,
    padding: 20,
    gap: 12,
  },
  licenseLink: {
    fontSize: 11.5,
    color: RavenColors.crimsonText,
    textDecorationLine: 'underline',
  },
});
