import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';

import { RavenColors } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';
import { GlassIconButton } from './LiquidGlass';

interface WorkspaceTopBarProps {
  title: string;
  subtitle: string;
  subtitleTone?: 'default' | 'crimson' | 'pill';
  onSubtitlePress?: () => void;
  rightIcon: ReactNode;
  onRightPress: () => void;
  rightAccessibilityLabel: string;
}

export function WorkspaceTopBar({
  title,
  subtitle,
  subtitleTone = 'default',
  onSubtitlePress,
  rightIcon,
  onRightPress,
  rightAccessibilityLabel,
}: WorkspaceTopBarProps) {
  const openDrawer = useRavenStore((s) => s.openDrawer);

  return (
    <View style={styles.bar}>
      <GlassIconButton
        onPress={openDrawer}
        accessibilityLabel="Open navigation drawer">
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          <Line
            x1={4}
            y1={7}
            x2={20}
            y2={7}
            stroke={RavenColors.textPrimary}
            strokeWidth={2}
            strokeLinecap="round"
          />
          <Line
            x1={4}
            y1={12}
            x2={15}
            y2={12}
            stroke={RavenColors.textPrimary}
            strokeWidth={2}
            strokeLinecap="round"
          />
          <Line
            x1={4}
            y1={17}
            x2={18}
            y2={17}
            stroke={RavenColors.textPrimary}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </Svg>
      </GlassIconButton>

      <View style={styles.titleBlock}>
        <Text numberOfLines={1} style={styles.title}>
          {title}
        </Text>
        {onSubtitlePress ? (
          <Pressable
            onPress={onSubtitlePress}
            hitSlop={6}
            accessibilityLabel="Switch or load model"
            style={({ pressed }) => [
              styles.subtitlePill,
              subtitleTone === 'crimson' && styles.subtitlePillCrimson,
              pressed && { opacity: 0.78 },
            ]}>
            <Text
              numberOfLines={1}
              style={[
                styles.subtitlePillText,
                subtitleTone === 'crimson' && styles.subtitlePillTextCrimson,
              ]}>
              {subtitle} ▾
            </Text>
          </Pressable>
        ) : subtitleTone === 'pill' ? (
          <View style={styles.subtitlePill}>
            <Text numberOfLines={1} style={styles.subtitlePillText}>
              {subtitle}
            </Text>
          </View>
        ) : (
          <Text numberOfLines={1} style={styles.subtitle}>
            {subtitle}
          </Text>
        )}
      </View>

      <GlassIconButton
        onPress={onRightPress}
        accessibilityLabel={rightAccessibilityLabel}>
        {rightIcon}
      </GlassIconButton>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: 60,
    paddingVertical: 6,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
  },
  titleBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  title: {
    fontSize: 14.5,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: RavenColors.textPrimary,
  },
  subtitle: {
    fontSize: 11.5,
    color: RavenColors.textSecondary,
    marginTop: 1,
  },
  subtitlePill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: RavenColors.bgSurface,
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
    maxWidth: '94%',
  },
  subtitlePillCrimson: {
    backgroundColor: RavenColors.crimsonTint,
    borderColor: RavenColors.crimsonBorder,
  },
  subtitlePillText: {
    fontSize: 11,
    fontWeight: '500',
    color: RavenColors.textSecondary,
  },
  subtitlePillTextCrimson: {
    color: RavenColors.crimsonPillText,
  },
});
