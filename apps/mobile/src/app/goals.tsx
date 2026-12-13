import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import type { UseCaseIntent } from '@raven/contracts';

import { GlassButton } from '@/components/raven/LiquidGlass';
import { RavenColors, RavenMonoStyle } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';

const GOAL_OPTIONS: Array<{ id: UseCaseIntent; label: string }> = [
  { id: 'chatting', label: 'Chatting' },
  { id: 'study', label: 'Study' },
  { id: 'coding', label: 'Coding' },
  { id: 'writing', label: 'Writing & scripts' },
  { id: 'summarise', label: 'Summarise documents' },
  { id: 'images', label: 'Understand images' },
];

function formatGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export default function GoalsScreen() {
  const router = useRouter();
  const {
    intents,
    prefersSpeed,
    deviceProfile,
    deviceLabel,
    safeMemoryBudgetBytes,
    toggleIntent,
    setPrefersSpeed,
  } = useRavenStore();

  const budgetBytes = safeMemoryBudgetBytes;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>What will you use Raven for?</Text>
        <Text style={styles.subtitle}>
          Pick up to 3. Everything else is inferred silently.
        </Text>

        <View style={styles.grid}>
          {GOAL_OPTIONS.map((item) => {
            const selected = intents.includes(item.id);
            return (
              <Pressable
                key={item.id}
                onPress={() => toggleIntent(item.id)}
                style={({ pressed }) => [
                  styles.goalTile,
                  selected && styles.goalTileSelected,
                  pressed && { transform: [{ scale: 0.98 }] },
                ]}>
                <Text style={styles.goalLabel}>{item.label}</Text>
                <Text
                  style={[
                    styles.goalCheck,
                    selected && { color: RavenColors.crimsonPillText },
                  ]}>
                  {selected ? '✓' : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Segmented Liquid Glass Toggle */}
        <View style={styles.segmentedGlass}>
          <BlurView
            intensity={24}
            tint="dark"
            experimentalBlurMethod="dimezisBlurView"
            style={StyleSheet.absoluteFill}
          />
          <View pointerEvents="none" style={styles.segmentedTint} />
          <Pressable
            onPress={() => setPrefersSpeed(true)}
            style={[styles.segBtn, prefersSpeed && styles.segBtnActive]}>
            <Text style={[styles.segText, prefersSpeed && styles.segTextActive]}>
              Prefer faster replies
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setPrefersSpeed(false)}
            style={[styles.segBtn, !prefersSpeed && styles.segBtnActive]}>
            <Text style={[styles.segText, !prefersSpeed && styles.segTextActive]}>
              Prefer smarter replies
            </Text>
          </Pressable>
        </View>

        <View style={styles.footer}>
          <View style={styles.scanCard}>
            <Text style={styles.scanEyebrow}>SILENT DEVICE SCAN COMPLETE</Text>
            <Text style={[styles.scanMeta, RavenMonoStyle]}>
              {deviceProfile ? formatGb(deviceProfile.totalRamBytes) : '4.0 GB'} RAM (
              {deviceProfile ? formatGb(deviceProfile.availRamBytes) : '2.3 GB'} free) •{' '}
              {formatGb(budgetBytes)} budget • {deviceLabel}
              {deviceProfile?.socModel ? ` (${deviceProfile.socModel})` : ''} •{' '}
              {deviceProfile?.hasVulkan ? 'Vulkan' : 'CPU'} •{' '}
              {deviceProfile?.abi[0] ?? 'arm64-v8a'}
            </Text>
          </View>

          <GlassButton
            label="See recommended models"
            variant="crimson"
            onPress={() => router.push('/models-fit')}
          />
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
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
  },
  title: {
    fontSize: 23,
    fontWeight: '600',
    letterSpacing: -0.45,
    lineHeight: 28,
    color: RavenColors.textPrimary,
  },
  subtitle: {
    fontSize: 14,
    color: RavenColors.textSecondary,
    lineHeight: 21,
    marginTop: 6,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 20,
    marginBottom: 16,
  },
  goalTile: {
    width: '48.4%',
    paddingVertical: 15,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  goalTileSelected: {
    backgroundColor: RavenColors.crimsonTint,
    borderColor: RavenColors.crimsonBorder,
  },
  goalLabel: {
    fontSize: 13.5,
    fontWeight: '500',
    color: RavenColors.textPrimary,
    flex: 1,
  },
  goalCheck: {
    fontSize: 13,
    color: RavenColors.textMuted,
  },
  segmentedGlass: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: RavenColors.glassBorder,
    overflow: 'hidden',
    marginBottom: 20,
  },
  segmentedTint: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: RavenColors.glassFill,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
  },
  segBtnActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  segText: {
    fontSize: 12.5,
    fontWeight: '500',
    color: RavenColors.textSecondary,
  },
  segTextActive: {
    color: RavenColors.textPrimary,
  },
  footer: {
    marginTop: 'auto',
    gap: 12,
  },
  scanCard: {
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 18,
    paddingVertical: 13,
    paddingHorizontal: 15,
  },
  scanEyebrow: {
    fontSize: 11,
    fontWeight: '600',
    color: RavenColors.textMuted,
    letterSpacing: 0.7,
    marginBottom: 4,
  },
  scanMeta: {
    fontSize: 12,
    color: RavenColors.textSecondary,
  },
});
