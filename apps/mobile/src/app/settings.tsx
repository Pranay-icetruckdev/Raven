import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  GEMINI_FREE_TIER_MODELS,
  GROQ_FREE_TIER_DEFAULT_MODELS,
} from '@raven/contracts';

import { GlassButton, MattePill } from '@/components/raven/LiquidGlass';
import { RavenSwitch } from '@/components/raven/RavenSwitch';
import { WorkspaceTopBar } from '@/components/raven/WorkspaceTopBar';
import { RavenColors, RavenMonoStyle } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';

export default function SettingsScreen() {
  const router = useRouter();
  const {
    activeProvider,
    activeModelId,
    localFirst,
    mcpServers,
    offlineTools,
    setEngineTarget,
    toggleLocalFirst,
    toggleMcpServer,
    toggleOfflineTool,
    openMcpSheet,
    showToast,
  } = useRavenStore();

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <WorkspaceTopBar
        title="Settings & MCP"
        subtitle="Local-first • Hybrid ready"
        rightAccessibilityLabel="Device profile summary"
        onRightPress={() => showToast('Offline core active • Supabase sync in M6')}
        rightIcon={<Text style={styles.gearIcon}>⚙</Text>}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Hybrid & Online Mode */}
        <View>
          <Text style={styles.sectionHeading}>Hybrid & Online Mode</Text>
          <View style={styles.group}>
            <View style={styles.groupRow}>
              <View style={styles.flex1}>
                <Text style={styles.rowTitle}>Local-first default</Text>
                <Text style={styles.rowSub}>Never auto-escalate to cloud</Text>
              </View>
              <RavenSwitch
                value={localFirst}
                onValueChange={toggleLocalFirst}
                accessibilityLabel="Local-first default"
              />
            </View>

            <View style={styles.groupRow}>
              <View style={styles.flex1}>
                <Text style={styles.rowTitle}>Gemini API (Free Tier BYOK)</Text>
                <Text style={[styles.rowSubMono, RavenMonoStyle]}>
                  {GEMINI_FREE_TIER_MODELS.map((m) => m.id).join(' • ')}
                </Text>
              </View>
              <MattePill
                label={activeProvider === 'gemini' ? 'Active' : 'Use'}
                crimson={activeProvider === 'gemini'}
                onPress={() => {
                  setEngineTarget('gemini', 'gemini-4-hydrogen');
                  showToast('Switched to Gemini 4 Hydrogen (M6 BYOK preview)');
                }}
              />
            </View>

            <View style={[styles.groupRow, styles.lastRow]}>
              <View style={styles.flex1}>
                <Text style={styles.rowTitle}>Groq API (Free Tier BYOK)</Text>
                <Text style={[styles.rowSubMono, RavenMonoStyle]}>
                  {GROQ_FREE_TIER_DEFAULT_MODELS.slice(0, 3)
                    .map((m) => m.id)
                    .join(' • ')}
                </Text>
              </View>
              <MattePill
                label={activeProvider === 'groq' ? 'Active' : 'Use'}
                crimson={activeProvider === 'groq'}
                onPress={() => {
                  setEngineTarget('groq', 'llama-3.1-8b-instant');
                  showToast('Switched to Groq Llama 3.1 8B (M6 BYOK preview)');
                }}
              />
            </View>
          </View>
          <Text style={styles.privacyFootnote}>
            Active engine: {activeProvider} ({activeModelId}). Gemini Free Tier prompts may be
            used by Google to improve products; keys will be stored in Android Keystore via
            expo-secure-store in M6.
          </Text>
        </View>

        {/* Remote MCP Connectors */}
        <View>
          <Text style={styles.sectionHeading}>Remote MCP Connectors</Text>
          <View style={[styles.group, { marginBottom: 10 }]}>
            {mcpServers.map((srv, idx) => (
              <View
                key={srv.name}
                style={[
                  styles.groupRow,
                  idx === mcpServers.length - 1 && styles.lastRow,
                ]}>
                <View style={styles.flex1}>
                  <Text style={styles.rowTitle}>{srv.name}</Text>
                  <Text style={styles.rowSub}>{srv.url}</Text>
                </View>
                <RavenSwitch
                  value={srv.active}
                  onValueChange={() => toggleMcpServer(idx)}
                  accessibilityLabel={srv.name}
                />
              </View>
            ))}
          </View>
          <GlassButton
            label="Preview MCP Write-Action Confirmation"
            onPress={openMcpSheet}
          />
        </View>

        {/* Offline Native Tools */}
        <View>
          <Text style={styles.sectionHeading}>Offline Native Tools</Text>
          <View style={styles.group}>
            {offlineTools.map((tool, idx) => (
              <View
                key={tool.name}
                style={[
                  styles.groupRow,
                  idx === offlineTools.length - 1 && styles.lastRow,
                ]}>
                <Text style={styles.rowTitle}>{tool.name}</Text>
                <RavenSwitch
                  value={tool.on}
                  onValueChange={() => toggleOfflineTool(idx)}
                  accessibilityLabel={tool.name}
                />
              </View>
            ))}
          </View>
        </View>

        <GlassButton label="Change my goals" onPress={() => router.push('/goals')} />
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
  gearIcon: {
    fontSize: 16,
    color: RavenColors.textPrimary,
  },
  sectionHeading: {
    fontSize: 13.5,
    fontWeight: '600',
    color: RavenColors.textPrimary,
    marginBottom: 10,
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
  flex1: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: RavenColors.textPrimary,
  },
  rowSub: {
    fontSize: 12,
    color: RavenColors.textSecondary,
    marginTop: 2,
  },
  rowSubMono: {
    fontSize: 11,
    color: RavenColors.textSecondary,
    marginTop: 3,
  },
  privacyFootnote: {
    fontSize: 11.5,
    lineHeight: 17,
    color: RavenColors.textMuted,
    marginTop: 8,
    paddingHorizontal: 4,
  },
});
