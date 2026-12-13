import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import type { CatalogEntry } from '@raven/contracts';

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
  const [licenseModalEntry, setLicenseModalEntry] = useState<CatalogEntry | null>(null);
  const {
    freeStorageBytes,
    totalStorageBytes,
    deviceProfile,
    catalog,
    installedGgufs,
    downloads,
    acceptedLicenses,
    localEngineReady,
    localLoadStatus,
    localLoadProgress,
    localModelLabel,
    localError,
    activeModelId,
    isRunningBench,
    lastBenchmark,
    starterInstalled,
    refreshInstalledModels,
    refreshDeviceProfile,
    downloadAndLoadStarterModel,
    cancelStarterModelDownload,
    loadInstalledStarterModel,
    loadLocalModelRecord,
    pickAndLoadLocalModel,
    unloadLocalModel,
    removeLocalModel,
    runLocalBenchmark,
    acceptCatalogLicense,
    preflightCatalogDownload,
    startCatalogDownload,
    pauseCatalogDownload,
    resumeCatalogDownload,
    cancelCatalogDownload,
    showToast,
  } = useRavenStore();

  const memoryCeilingBytes = deviceProfile
    ? Math.min(0.45 * deviceProfile.totalRamBytes, 0.8 * deviceProfile.availRamBytes)
    : 1.8 * 1024 * 1024 * 1024;

  const confirmAndStartDownload = async (
    entry: CatalogEntry,
    acceptedOverride?: boolean
  ) => {
    const preflight = await preflightCatalogDownload(entry, {
      acceptedLicense: acceptedOverride ?? Boolean(acceptedLicenses[entry.id]),
      allowMobileData: false,
    });

    if (preflight.blockingReason === 'insufficient_storage') {
      const reqMb = Math.ceil(preflight.requiredBytes / (1024 * 1024));
      const freeMb = Math.floor(preflight.freeBytes / (1024 * 1024));
      Alert.alert(
        'Not Enough Free Storage',
        `${entry.displayName} needs ${reqMb} MB free (including 1.2x headroom). This device has ${freeMb} MB available.`
      );
      return;
    }

    if (preflight.blockingReason === 'missing_license_acceptance') {
      setLicenseModalEntry(entry);
      return;
    }

    if (!preflight.ok) {
      showToast('Model is incompatible with this device API level');
      return;
    }

    const hasMobileWarning = preflight.warnings.includes('mobile_data_over_200mb');
    const hasBatteryWarning = preflight.warnings.includes('battery_saver_or_low_battery');

    if (hasMobileWarning || hasBatteryWarning) {
      const notes: string[] = [];
      if (hasMobileWarning) {
        notes.push(
          `You are on cellular data and ${entry.displayName} is ${formatBytes(entry.sizeBytes)}.`
        );
      }
      if (hasBatteryWarning) {
        notes.push('Battery saver or low battery is active.');
      }
      Alert.alert('Download Confirmation', notes.join(' '), [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Download Anyway',
          onPress: () => {
            void startCatalogDownload(entry, {
              allowMobileData: true,
              acceptedLicense: acceptedOverride ?? Boolean(acceptedLicenses[entry.id]),
            });
          },
        },
      ]);
      return;
    }

    void startCatalogDownload(entry, {
      allowMobileData: true,
      acceptedLicense: acceptedOverride ?? Boolean(acceptedLicenses[entry.id]),
    });
  };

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
          void refreshDeviceProfile();
          showToast('Local GGUF storage & device profile refreshed');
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
              : localLoadStatus === 'loading'
                ? `Loading: ${localModelLabel ?? 'GGUF model'}...`
                : localLoadStatus === 'downloading'
                  ? `Downloading: ${localModelLabel ?? M1_STARTER_MODEL.displayName}...`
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
                  label={isRunningBench ? 'Running Bench...' : 'Run Bench'}
                  variant="crimson"
                  disabled={isRunningBench}
                  onPress={() => void runLocalBenchmark()}
                  style={styles.flex1}
                />
                <GlassButton
                  label="Unload"
                  disabled={isRunningBench}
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

        {/* Curated M2 Catalog & Downloads */}
        <View>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>Curated GGUF Catalog ({catalog.length})</Text>
            <Pressable onPress={() => router.push('/models-fit')}>
              <Text style={styles.fitLink}>Fit View ›</Text>
            </Pressable>
          </View>
          <View style={styles.group}>
            {catalog.map((entry, idx) => {
              const installed = installedGgufs.find(
                (m) =>
                  m.id === entry.id ||
                  m.fileName.toLowerCase() === entry.file.toLowerCase()
              );
              const isActive =
                Boolean(installed) &&
                localEngineReady &&
                activeModelId === installed?.id;
              const dl = downloads[entry.id];
              const isDownloading = dl?.status === 'downloading' || dl?.status === 'preflight';
              const isVerifying = dl?.status === 'verifying' || dl?.status === 'installing';
              const isPaused = dl?.status === 'paused';
              const estTotalMem = entry.sizeBytes + entry.kvBytesPerToken * 2048 + 220 * 1024 * 1024;
              const fitsSafeBudget = estTotalMem <= memoryCeilingBytes;

              return (
                <View
                  key={entry.id}
                  style={[
                    styles.catalogItem,
                    idx === catalog.length - 1 && styles.lastRow,
                  ]}>
                  <View style={styles.rowBetween}>
                    <View style={styles.flex1}>
                      <View style={styles.rowGap}>
                        <Text style={styles.rowTitle}>{entry.displayName}</Text>
                        <MattePill
                          label={fitsSafeBudget ? 'Fits RAM' : 'Heavy'}
                          crimson={fitsSafeBudget}
                          mono
                        />
                      </View>
                      <Text style={[styles.subMono, RavenMonoStyle]}>
                        {formatBytes(entry.sizeBytes)} • {entry.paramsB}B {entry.quant} •{' '}
                        {entry.license.requiresAcceptance ? `${entry.license.name}` : entry.license.name}
                      </Text>
                      <Text style={styles.tagsLine}>{entry.tags.join(' • ')}</Text>
                    </View>

                    {installed ? (
                      isActive ? (
                        <MattePill label="Active" crimson />
                      ) : (
                        <MattePill
                          label="Load"
                          crimson
                          onPress={() => void loadLocalModelRecord(installed)}
                        />
                      )
                    ) : isDownloading || isVerifying ? (
                      <View style={styles.rowGap}>
                        {isDownloading ? (
                          <MattePill
                            label="Pause"
                            onPress={() => void pauseCatalogDownload(entry.id)}
                          />
                        ) : null}
                        <Pressable onPress={() => void cancelCatalogDownload(entry.id)}>
                          <Text style={styles.deleteBtn}>✕</Text>
                        </Pressable>
                      </View>
                    ) : isPaused ? (
                      <View style={styles.rowGap}>
                        <MattePill
                          label="Resume"
                          crimson
                          onPress={() => void resumeCatalogDownload(entry)}
                        />
                        <Pressable onPress={() => void cancelCatalogDownload(entry.id)}>
                          <Text style={styles.deleteBtn}>✕</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <MattePill
                        label="Download"
                        crimson={fitsSafeBudget}
                        onPress={() => void confirmAndStartDownload(entry)}
                      />
                    )}
                  </View>

                  {isDownloading || isVerifying || isPaused ? (
                    <View style={styles.dlProgressWrap}>
                      <Text style={[styles.subMono, RavenMonoStyle]}>
                        {isVerifying
                          ? 'Verifying SHA-256 & installing...'
                          : isPaused
                            ? `Paused at ${formatBytes(dl?.bytesDownloaded ?? 0)} / ${formatBytes(entry.sizeBytes)}`
                            : `${Math.round((dl?.progress ?? 0) * 100)}% • ${formatBytes(dl?.bytesDownloaded ?? 0)} / ${formatBytes(entry.sizeBytes)}${
                                dl?.speedBytesPerSec
                                  ? ` • ${(dl.speedBytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
                                  : ''
                              }`}
                      </Text>
                      <AnimatedProgressBar progress={dl?.progress ?? 0} />
                    </View>
                  ) : null}

                  {dl?.status === 'failed' && dl.errorMessage ? (
                    <Text style={styles.errorText}>{dl.errorMessage}</Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {/* Model License Acceptance Modal */}
      <Modal
        visible={Boolean(licenseModalEntry)}
        transparent
        animationType="fade"
        onRequestClose={() => setLicenseModalEntry(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.cardHeading}>Model License Required</Text>
            <Text style={styles.secText}>
              {licenseModalEntry?.displayName} is governed by{' '}
              {licenseModalEntry?.license.name}. Review and accept the license before downloading.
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
            <View style={styles.btnGrid}>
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
                    void confirmAndStartDownload(target, true);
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
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  fitLink: {
    fontSize: 12.5,
    fontWeight: '600',
    color: RavenColors.crimsonText,
  },
  catalogItem: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
  },
  tagsLine: {
    fontSize: 11,
    color: RavenColors.textMuted,
    marginTop: 2,
  },
  dlProgressWrap: {
    gap: 6,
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
