import { useEffect, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { RavenColors, RavenMonoStyle, RavenShadows } from '@/constants/ravenTheme';

const SPRING_CONFIG = { damping: 18, stiffness: 280, mass: 0.7 };

interface GlassCapsuleProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  tintColor?: string;
  borderRadius?: number;
}

export function GlassCapsule({
  children,
  style,
  tintColor,
  borderRadius = 9999,
}: GlassCapsuleProps) {
  return (
    <View style={[styles.capsuleOuter, { borderRadius }, RavenShadows.float, style]}>
      <BlurView
        intensity={Platform.OS === 'android' ? 28 : 40}
        tint="dark"
        experimentalBlurMethod="dimezisBlurView"
        style={StyleSheet.absoluteFill}
      />
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: tintColor ?? RavenColors.glassFill },
        ]}
      />
      <View pointerEvents="none" style={[styles.rimHighlight, { borderRadius }]} />
      {children}
    </View>
  );
}

interface GlassButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'default' | 'crimson' | 'crimsonTint';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  leftIcon?: ReactNode;
}

export function GlassButton({
  label,
  onPress,
  variant = 'default',
  disabled = false,
  style,
  textStyle,
  leftIcon,
}: GlassButtonProps) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const bgFill =
    variant === 'crimson'
      ? RavenColors.glassCrimsonSolid
      : variant === 'crimsonTint'
        ? RavenColors.glassCrimsonFill
        : RavenColors.glassFill;

  const borderColor =
    variant === 'crimson'
      ? RavenColors.glassCrimsonBorder
      : variant === 'crimsonTint'
        ? 'rgba(212, 42, 58, 0.42)'
        : RavenColors.glassBorder;

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => {
        scale.value = withSpring(0.975, SPRING_CONFIG);
      }}
      onPressOut={() => {
        scale.value = withSpring(1, SPRING_CONFIG);
      }}
      style={[disabled && styles.disabled, style]}>
      <Animated.View style={[styles.btnBase, { borderColor }, animatedStyle]}>
        <BlurView
          intensity={26}
          tint="dark"
          experimentalBlurMethod="dimezisBlurView"
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: bgFill }]} />
        <View pointerEvents="none" style={styles.rimHighlight} />
        <View style={styles.btnContent}>
          {leftIcon}
          <Text
            style={[
              styles.btnLabel,
              variant === 'crimson' && styles.btnLabelLight,
              textStyle,
            ]}>
            {label}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

interface GlassIconButtonProps {
  onPress: () => void;
  children: ReactNode;
  size?: number;
  variant?: 'default' | 'crimson';
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
}

export function GlassIconButton({
  onPress,
  children,
  size = 38,
  variant = 'default',
  accessibilityLabel,
  style,
}: GlassIconButtonProps) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const bgFill = variant === 'crimson' ? RavenColors.crimson : RavenColors.glassFill;
  const borderColor =
    variant === 'crimson' ? 'rgba(255, 210, 214, 0.24)' : RavenColors.glassBorder;

  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      onPressIn={() => {
        scale.value = withSpring(0.93, SPRING_CONFIG);
      }}
      onPressOut={() => {
        scale.value = withSpring(1, SPRING_CONFIG);
      }}
      style={style}>
      <Animated.View
        style={[
          styles.iconBtn,
          { width: size, height: size, borderRadius: size / 2, borderColor },
          animatedStyle,
        ]}>
        <BlurView
          intensity={24}
          tint="dark"
          experimentalBlurMethod="dimezisBlurView"
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: bgFill }]} />
        <View pointerEvents="none" style={styles.rimHighlight} />
        {children}
      </Animated.View>
    </Pressable>
  );
}

export function MattePill({
  label,
  crimson = false,
  mono = false,
  onPress,
}: {
  label: string;
  crimson?: boolean;
  mono?: boolean;
  onPress?: () => void;
}) {
  const content = (
    <View style={[styles.pill, crimson && styles.pillCrimson]}>
      <Text
        style={[
          styles.pillText,
          crimson && styles.pillTextCrimson,
          mono && RavenMonoStyle,
        ]}>
        {label}
      </Text>
    </View>
  );

  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.78 }}>
        {content}
      </Pressable>
    );
  }
  return content;
}

export function AnimatedProgressBar({ progress }: { progress: number }) {
  const clamped = Math.max(0, Math.min(1, progress));
  const widthPct = useSharedValue(clamped * 100);

  useEffect(() => {
    widthPct.value = withTiming(clamped * 100, {
      duration: 240,
      easing: Easing.out(Easing.cubic),
    });
  }, [clamped, widthPct]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${widthPct.value}%`,
  }));

  return (
    <View style={styles.progressTrack}>
      <Animated.View style={[styles.progressFill, fillStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  capsuleOuter: {
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: RavenColors.glassBorder,
    overflow: 'hidden',
  },
  rimHighlight: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 9999,
  },
  btnBase: {
    borderRadius: 9999,
    borderWidth: 1,
    overflow: 'hidden',
    paddingVertical: 13,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnLabel: {
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: -0.15,
    color: RavenColors.textPrimary,
  },
  btnLabelLight: {
    color: '#FFFFFF',
  },
  disabled: {
    opacity: 0.5,
  },
  iconBtn: {
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 9999,
    backgroundColor: RavenColors.bgSurface,
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    alignSelf: 'flex-start',
  },
  pillCrimson: {
    backgroundColor: RavenColors.crimsonTint,
    borderColor: RavenColors.crimsonBorder,
  },
  pillText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: RavenColors.textSecondary,
  },
  pillTextCrimson: {
    color: RavenColors.crimsonPillText,
  },
  progressTrack: {
    height: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: RavenColors.crimson,
  },
});
