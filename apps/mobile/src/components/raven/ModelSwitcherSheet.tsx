import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { GEMINI_FREE_TIER_MODELS, GROQ_FREE_TIER_DEFAULT_MODELS } from '@raven/contracts';

import { MattePill } from '@/components/raven/LiquidGlass';
import { RavenColors, RavenMonoStyle, RavenShadows } from '@/constants/ravenTheme';
import { M1_STARTER_MODEL } from '@/services/m1LocalModel';
import { useRavenStore } from '@/store/useRavenStore';

function formatMbOrGb(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}

export function ModelSwitcherSheet() {
  const router = useRouter();
  const {
    showModelSheet,
    closeModelSheet,
    deviceProfile,
    installedGgufs,
    localEngineReady,
    localLoadStatus,
    activeProvider,
    activeModelId,
    selectedGeminiModelId,
    selectedGroqModelId,
    loadLocalModelRecord,
    unloadLocalModel,
    downloadAndLoadStarterModel,
    pickAndLoadLocalModel,
    setEngineTarget,
  } = useRavenStore();

  const availRamBytes = deviceProfile?.availRamBytes ?? 0;
  const geminiPreset =
    GEMINI_FREE_TIER_MODELS.find((m) => m.id === selectedGeminiModelId) ??
    GEMINI_FREE_TIER_MODELS[0]!;
  const groqPreset =
    GROQ_FREE_TIER_DEFAULT_MODELS.find((m) => m.id === selectedGroqModelId) ??
    GROQ_FREE_TIER_DEFAULT_MODELS[0]!;

  const isBusy = localLoadStatus === 'downloading' || localLoadStatus === 'loading';

  return (
    <Modal
      visible={showModelSheet}
      transparent
      animationType="slide"
      onRequestClose={closeModelSheet}>
      <View style={styles.overlay}>
        <Pressable style={styles.scrim} onPress={closeModelSheet} />

        <View style={[styles.sheet, RavenShadows.sheet]}>
          <View style={styles.handleWrap}>
            <View style={styles.handle} />
          </View>

          <View style={styles.headerRow}>
            <Text style={styles.sheetTitle}>Switch or Load Model</Text>
            {availRamBytes > 0 ? (
              <MattePill label={`${formatMbOrGb(availRamBytes)} RAM free`} mono />
            ) : null}
          </View>

          <Text style={styles.sectionLabel}>INSTALLED ON DEVICE</Text>
          <ScrollView
            style={styles.installedScroll}
            contentContainerStyle={styles.installedList}
            showsVerticalScrollIndicator={false}>
            {installedGgufs.length === 0 ? (
              <View style={styles.emptyCard}>
                <View style={styles.flex1}>
                  <Text style={styles.rowTitle}>{M1_STARTER_MODEL.displayName}</Text>
                  <Text style={[styles.rowSub, RavenMonoStyle]}>
                    ~{M1_STARTER_MODEL.approxSizeMb} MB • Not downloaded yet
                  </Text>
                </View>
                <MattePill
                  label={isBusy ? 'Working...' : 'Download'}
                  crimson
                  onPress={() => {
                    closeModelSheet();
                    void downloadAndLoadStarterModel();
                  }}
                />
              </View>
            ) : (
              installedGgufs.map((model, idx) => {
                const isActive =
                  activeProvider === 'local' && localEngineReady && activeModelId === model.id;
                const isLoadingThis =
                  localLoadStatus === 'loading' && activeModelId === model.id;
                return (
                  <View
                    key={model.fileName}
                    style={[
                      styles.modelRow,
                      idx === installedGgufs.length - 1 && styles.lastRow,
                    ]}>
                    <View style={styles.flex1}>
                      <Text numberOfLines={1} style={styles.rowTitle}>
                        {model.displayName}
                      </Text>
                      <Text style={[styles.rowSub, RavenMonoStyle]}>
                        {formatMbOrGb(model.sizeBytes)} •{' '}
                        {isActive ? 'Loaded in RAM' : 'Ready on disk'}
                        {model.mmprojUri ? ' • Vision (mmproj)' : ''}
                      </Text>
                    </View>
                    {isActive ? (
                      <MattePill
                        label="Active"
                        crimson
                        onPress={() => {
                          closeModelSheet();
                          void unloadLocalModel();
                        }}
                      />
                    ) : (
                      <MattePill
                        label={isLoadingThis ? 'Loading...' : 'Load'}
                        onPress={() => {
                          closeModelSheet();
                          void loadLocalModelRecord(model);
                        }}
                      />
                    )}
                  </View>
                );
              })
            )}
          </ScrollView>

          <Text style={styles.sectionLabel}>CLOUD (M6 BYOK)</Text>
          <View style={styles.cloudRow}>
            <MattePill
              label={`${geminiPreset.displayName}${geminiPreset.supportsVision ? ' • Vision' : ''}`}
              crimson={activeProvider === 'gemini'}
              onPress={() => {
                setEngineTarget('gemini', geminiPreset.id);
                closeModelSheet();
              }}
            />
            <MattePill
              label={`${groqPreset.displayName}${groqPreset.supportsVision ? ' • Vision' : ''}`}
              crimson={activeProvider === 'groq'}
              onPress={() => {
                setEngineTarget('groq', groqPreset.id);
                closeModelSheet();
              }}
            />
          </View>

          <View style={styles.footerRow}>
            <Pressable
              onPress={() => {
                closeModelSheet();
                void pickAndLoadLocalModel();
              }}
              style={({ pressed }) => [styles.footerBtn, pressed && { opacity: 0.78 }]}>
              <Text style={styles.footerBtnText}>Import .gguf</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                closeModelSheet();
                router.push('/models');
              }}
              style={({ pressed }) => [
                styles.footerBtn,
                styles.footerBtnCrimson,
                pressed && { opacity: 0.78 },
              ]}>
              <Text style={styles.footerBtnCrimsonText}>Catalog & Storage ›</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: RavenColors.scrim,
  },
  sheet: {
    backgroundColor: '#111116',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 12,
    maxHeight: '78%',
  },
  handleWrap: {
    alignItems: 'center',
    paddingBottom: 4,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 99,
    backgroundColor: RavenColors.borderStrong,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: RavenColors.textPrimary,
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: RavenColors.textMuted,
    marginTop: 2,
  },
  installedScroll: {
    maxHeight: 220,
    backgroundColor: RavenColors.bgCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
  },
  installedList: {
    paddingHorizontal: 12,
  },
  emptyCard: {
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  modelRow: {
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
  },
  lastRow: {
    borderBottomWidth: 0,
  },
  flex1: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: RavenColors.textPrimary,
  },
  rowSub: {
    fontSize: 11,
    color: RavenColors.textMuted,
  },
  cloudRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  footerBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
    backgroundColor: RavenColors.bgSurface,
    alignItems: 'center',
  },
  footerBtnCrimson: {
    backgroundColor: RavenColors.crimsonTint,
    borderColor: RavenColors.crimsonBorder,
  },
  footerBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: RavenColors.textPrimary,
  },
  footerBtnCrimsonText: {
    fontSize: 13,
    fontWeight: '600',
    color: RavenColors.crimsonPillText,
  },
});
