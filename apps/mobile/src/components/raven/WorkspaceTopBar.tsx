import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';

import { RavenColors } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';
import { GlassIconButton } from './LiquidGlass';

interface WorkspaceTopBarProps {
  title: string;
  subtitle: string;
  rightIcon: ReactNode;
  onRightPress: () => void;
  rightAccessibilityLabel: string;
}

export function WorkspaceTopBar({
  title,
  subtitle,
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
        <Text numberOfLines={1} style={styles.subtitle}>
          {subtitle}
        </Text>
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
    height: 56,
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
});
