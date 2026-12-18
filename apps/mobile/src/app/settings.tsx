import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  GEMINI_FREE_TIER_MODELS,
  GROQ_FREE_TIER_DEFAULT_MODELS,
  type RemoteModelInfo,
} from '@raven/contracts';

import { GlassButton, MattePill } from '@/components/raven/LiquidGlass';
import { RavenSwitch } from '@/components/raven/RavenSwitch';
import { WorkspaceTopBar } from '@/components/raven/WorkspaceTopBar';
import { RavenColors, RavenMonoStyle, RavenShadows } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';

const TOKEN_PRESETS = [512, 1024, 1536, 2048] as const;

function CloudModelDropdown({
  label,
  models,
  selectedId,
  onSelect,
}: {
  label: string;
  models: readonly RemoteModelInfo[];
  selectedId: string;
  onSelect: (modelId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = models.find((m) => m.id === selectedId) ?? models[0]!;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.dropdownTrigger, pressed && { opacity: 0.8 }]}>
        <View style={styles.flex1}>
          <Text style={styles.dropdownLabel}>{label}</Text>
          <Text numberOfLines={1} style={[styles.dropdownValue, RavenMonoStyle]}>
            {current.displayName} ({current.id})
          </Text>
        </View>
        <Text style={[styles.dropdownCaret, RavenMonoStyle]}>▾</Text>
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}>
        <View style={styles.dropdownBackdrop}>
          <Pressable style={styles.dropdownBackdropTap} onPress={() => setOpen(false)} />
          <View style={[styles.dropdownMenu, RavenShadows.sheet]}>
            <View style={styles.dropdownMenuHeader}>
              <Text style={styles.dropdownMenuTitle}>{label}</Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={8}>
                <Text style={styles.dropdownClose}>Done</Text>
              </Pressable>
            </View>
            <ScrollView style={styles.dropdownScroll} showsVerticalScrollIndicator={false}>
              {models.map((item, idx) => {
                const selected = item.id === current.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => {
                      onSelect(item.id);
                      setOpen(false);
                    }}
                    style={[
                      styles.dropdownOption,
                      selected && styles.dropdownOptionSelected,
                      idx === models.length - 1 && styles.lastRow,
                    ]}>
                    <View style={styles.flex1}>
                      <Text style={styles.rowTitle}>{item.displayName}</Text>
                      <Text style={[styles.rowSub, RavenMonoStyle]}>
                        {item.id} • {Math.round(item.maxCtx / 1024)}k ctx
                      </Text>
                    </View>
                    {selected ? <MattePill label="Selected" crimson /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const [geminiDraft, setGeminiDraft] = useState('');
  const [groqDraft, setGroqDraft] = useState('');
  const {
    activeProvider,
    activeModelId,
    localFirst,
    activeMaxCtx,
    maxOutputTokens,
    selectedGeminiModelId,
    selectedGroqModelId,
    hasGeminiKey,
    hasGroqKey,
    mcpServers,
    offlineTools,
    setEngineTarget,
    toggleLocalFirst,
    setMaxOutputTokens,
    setSelectedCloudModel,
    saveProviderApiKey,
    verifyProviderApiKey,
    clearProviderApiKey,
    toggleMcpServer,
    toggleOfflineTool,
    openMcpSheet,
    showToast,
  } = useRavenStore();

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <WorkspaceTopBar
        title="Settings & MCP"
        subtitle="Local-first • Cloud BYOK live"
        rightAccessibilityLabel="Device profile summary"
        onRightPress={() => showToast('Offline local core + live Gemini & Groq BYOK active')}
        rightIcon={<Text style={styles.gearIcon}>⚙</Text>}
      />

      <KeyboardAvoidingView style={styles.flex1} behavior="padding">
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {/* Local Output Limit */}
          <View>
            <Text style={styles.sectionHeading}>Inference Output Limit</Text>
            <View style={styles.group}>
              <View style={[styles.groupRow, styles.lastRow]}>
                <View style={styles.flex1}>
                  <Text style={styles.rowTitle}>Max response tokens</Text>
                  <Text style={styles.rowSub}>
                    Current: {maxOutputTokens} tokens (within {activeMaxCtx} ctx)
                  </Text>
                  <View style={styles.chipWrap}>
                    {TOKEN_PRESETS.map((cap) => (
                      <MattePill
                        key={cap}
                        label={`${cap}`}
                        crimson={maxOutputTokens === cap}
                        mono
                        onPress={() => {
                          setMaxOutputTokens(cap);
                          showToast(`Max output tokens set to ${cap}`);
                        }}
                      />
                    ))}
                  </View>
                </View>
              </View>
            </View>
          </View>

          {/* Hybrid & Online Mode */}
          <View>
            <Text style={styles.sectionHeading}>Hybrid & Online Mode (M6 Cloud Engine)</Text>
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

              <View style={styles.cloudBlock}>
                <View style={styles.rowBetween}>
                  <View style={styles.flex1}>
                    <Text style={styles.rowTitle}>Gemini API (Free Tier BYOK)</Text>
                    <Text style={styles.rowSub}>
                      {hasGeminiKey ? 'Key saved in Keystore' : 'No API key saved'} •{' '}
                      {selectedGeminiModelId}
                    </Text>
                  </View>
                  <MattePill
                    label={activeProvider === 'gemini' ? (hasGeminiKey ? 'Active' : 'Active (No Key)') : 'Use'}
                    crimson={activeProvider === 'gemini'}
                    onPress={() => {
                      setEngineTarget('gemini', selectedGeminiModelId);
                      showToast(
                        hasGeminiKey
                          ? `Switched to ${selectedGeminiModelId}`
                          : `Selected ${selectedGeminiModelId} — save your Gemini API key below`
                      );
                    }}
                  />
                </View>
                <CloudModelDropdown
                  label="Select Gemini Model"
                  models={GEMINI_FREE_TIER_MODELS}
                  selectedId={selectedGeminiModelId}
                  onSelect={(modelId) => setSelectedCloudModel('gemini', modelId)}
                />
                <View style={styles.keyRow}>
                  <TextInput
                    value={geminiDraft}
                    onChangeText={setGeminiDraft}
                    placeholder={hasGeminiKey ? 'Update Gemini API key...' : 'Paste Gemini API key (AIza...)'}
                    placeholderTextColor={RavenColors.textMuted}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.keyInput, RavenMonoStyle]}
                  />
                  <Pressable
                    onPress={() => {
                      void saveProviderApiKey('gemini', geminiDraft);
                      setGeminiDraft('');
                    }}
                    style={styles.keyBtn}>
                    <Text style={styles.keyBtnText}>Save</Text>
                  </Pressable>
                  {hasGeminiKey ? (
                    <>
                      <Pressable
                        onPress={() => void verifyProviderApiKey('gemini')}
                        style={styles.keyBtn}>
                        <Text style={styles.keyBtnText}>Verify</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void clearProviderApiKey('gemini')}
                        style={styles.keyBtnClear}>
                        <Text style={styles.keyBtnClearText}>Clear</Text>
                      </Pressable>
                    </>
                  ) : null}
                </View>
              </View>

              <View style={[styles.cloudBlock, styles.lastRow]}>
                <View style={styles.rowBetween}>
                  <View style={styles.flex1}>
                    <Text style={styles.rowTitle}>Groq API (Free Tier BYOK)</Text>
                    <Text style={styles.rowSub}>
                      {hasGroqKey ? 'Key saved in Keystore' : 'No API key saved'} •{' '}
                      {selectedGroqModelId}
                    </Text>
                  </View>
                  <MattePill
                    label={activeProvider === 'groq' ? (hasGroqKey ? 'Active' : 'Active (No Key)') : 'Use'}
                    crimson={activeProvider === 'groq'}
                    onPress={() => {
                      setEngineTarget('groq', selectedGroqModelId);
                      showToast(
                        hasGroqKey
                          ? `Switched to ${selectedGroqModelId}`
                          : `Selected ${selectedGroqModelId} — save your Groq API key below`
                      );
                    }}
                  />
                </View>
                <CloudModelDropdown
                  label="Select Groq Model"
                  models={GROQ_FREE_TIER_DEFAULT_MODELS}
                  selectedId={selectedGroqModelId}
                  onSelect={(modelId) => setSelectedCloudModel('groq', modelId)}
                />
                <View style={styles.keyRow}>
                  <TextInput
                    value={groqDraft}
                    onChangeText={setGroqDraft}
                    placeholder={hasGroqKey ? 'Update Groq API key...' : 'Paste Groq API key (gsk_...)'}
                    placeholderTextColor={RavenColors.textMuted}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.keyInput, RavenMonoStyle]}
                  />
                  <Pressable
                    onPress={() => {
                      void saveProviderApiKey('groq', groqDraft);
                      setGroqDraft('');
                    }}
                    style={styles.keyBtn}>
                    <Text style={styles.keyBtnText}>Save</Text>
                  </Pressable>
                  {hasGroqKey ? (
                    <>
                      <Pressable
                        onPress={() => void verifyProviderApiKey('groq')}
                        style={styles.keyBtn}>
                        <Text style={styles.keyBtnText}>Verify</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void clearProviderApiKey('groq')}
                        style={styles.keyBtnClear}>
                        <Text style={styles.keyBtnClearText}>Clear</Text>
                      </Pressable>
                    </>
                  ) : null}
                </View>
              </View>
            </View>
            <Text style={styles.privacyFootnote}>
              Active engine: {activeProvider} ({activeModelId}). Keys are stored locally in Android
              Keystore via expo-secure-store; live remote HTTP calls activate in M6 (@raven/engine-remote).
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

        <Text style={[styles.betaWatermark, RavenMonoStyle]}>
          Raven v0.1.0-beta • Offline-first AI • Made by Pranay
        </Text>
      </ScrollView>
      </KeyboardAvoidingView>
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
  betaWatermark: {
    fontSize: 11,
    color: RavenColors.textMuted,
    textAlign: 'center',
    marginTop: 4,
    opacity: 0.8,
  },
  cloudBlock: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: 'rgba(9, 9, 12, 0.65)',
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dropdownLabel: {
    fontSize: 10.5,
    color: RavenColors.textMuted,
    marginBottom: 2,
  },
  dropdownValue: {
    fontSize: 12,
    color: RavenColors.textPrimary,
  },
  dropdownCaret: {
    fontSize: 14,
    color: RavenColors.textSecondary,
  },
  dropdownBackdrop: {
    flex: 1,
    backgroundColor: RavenColors.scrim,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  dropdownBackdropTap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  dropdownMenu: {
    backgroundColor: '#111116',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
    overflow: 'hidden',
    maxHeight: '68%',
  },
  dropdownMenuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
  },
  dropdownMenuTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: RavenColors.textPrimary,
  },
  dropdownClose: {
    fontSize: 13,
    fontWeight: '600',
    color: RavenColors.crimsonText,
  },
  dropdownScroll: {
    maxHeight: 340,
  },
  dropdownOption: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
  },
  dropdownOptionSelected: {
    backgroundColor: RavenColors.crimsonTint,
  },
  keyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  keyInput: {
    flex: 1,
    backgroundColor: RavenColors.bgSurface,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
    color: RavenColors.textPrimary,
  },
  keyBtn: {
    backgroundColor: RavenColors.glassCrimsonFill,
    borderWidth: 1,
    borderColor: RavenColors.crimsonBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  keyBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: RavenColors.crimsonText,
  },
  keyBtnClear: {
    backgroundColor: RavenColors.bgSurface,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  keyBtnClearText: {
    fontSize: 12,
    color: RavenColors.textSecondary,
  },
});
