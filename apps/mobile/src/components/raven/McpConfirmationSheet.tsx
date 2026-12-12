import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';

import { RavenColors, RavenMonoStyle, RavenShadows } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';
import { GlassButton } from './LiquidGlass';

const SAMPLE_ARGS = `{
  "repo": "raven-mobile",
  "title": "Verify Q8 KV cache on Snapdragon 8s Gen 3",
  "labels": ["inference", "benchmark"]
}`;

export function McpConfirmationSheet() {
  const showMcpSheet = useRavenStore((s) => s.showMcpSheet);
  const closeMcpSheet = useRavenStore((s) => s.closeMcpSheet);
  const approveMcpDemo = useRavenStore((s) => s.approveMcpDemo);

  return (
    <Modal
      visible={showMcpSheet}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={closeMcpSheet}>
      <Animated.View entering={FadeIn.duration(180)} style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeMcpSheet} />

        <Animated.View
          entering={SlideInDown.springify().damping(20).stiffness(240)}
          style={[styles.sheet, RavenShadows.sheet]}>
          <BlurView
            intensity={36}
            tint="dark"
            experimentalBlurMethod="dimezisBlurView"
            style={StyleSheet.absoluteFill}
          />
          <View pointerEvents="none" style={styles.sheetTint} />

          <Text style={styles.eyebrow}>MCP SAFETY CONFIRMATION</Text>
          <Text style={styles.heading}>Approve write action?</Text>
          <Text style={[styles.meta, RavenMonoStyle]}>
            Server: github-mcp • Tool: create_issue
          </Text>

          <View style={styles.codeBox}>
            <Text style={[styles.codeText, RavenMonoStyle]}>{SAMPLE_ARGS}</Text>
          </View>

          <View style={styles.actions}>
            <GlassButton
              label="Deny"
              onPress={closeMcpSheet}
              style={styles.actionBtn}
            />
            <GlassButton
              label="Approve Action"
              variant="crimson"
              onPress={approveMcpDemo}
              style={styles.actionBtn}
            />
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: RavenColors.scrim,
    justifyContent: 'flex-end',
    paddingHorizontal: 12,
    paddingBottom: 24,
  },
  sheet: {
    borderRadius: 26,
    borderWidth: 1,
    borderColor: RavenColors.glassBorder,
    overflow: 'hidden',
    padding: 20,
  },
  sheetTint: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(22, 22, 28, 0.86)',
  },
  eyebrow: {
    fontSize: 11.5,
    fontWeight: '600',
    color: RavenColors.crimsonText,
    letterSpacing: 0.7,
    marginBottom: 4,
  },
  heading: {
    fontSize: 16.5,
    fontWeight: '600',
    color: RavenColors.textPrimary,
    marginBottom: 4,
  },
  meta: {
    fontSize: 12,
    color: RavenColors.textSecondary,
    marginBottom: 12,
  },
  codeBox: {
    backgroundColor: RavenColors.codeBg,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  codeText: {
    fontSize: 12,
    lineHeight: 18,
    color: '#E4E4E7',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
  },
});
