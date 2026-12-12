import { StyleSheet, Text } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RavenColors, RavenShadows } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';

export function ToastPill() {
  const toastMessage = useRavenStore((s) => s.toastMessage);
  const insets = useSafeAreaInsets();

  if (!toastMessage) return null;

  return (
    <Animated.View
      entering={FadeInDown.springify().damping(18).stiffness(240)}
      exiting={FadeOutDown.duration(180)}
      pointerEvents="none"
      style={[
        styles.toast,
        RavenShadows.float,
        { bottom: Math.max(insets.bottom, 16) + 74 },
      ]}>
      <Text style={styles.text}>{toastMessage}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 90,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 9999,
    backgroundColor: RavenColors.bgSurface,
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
    maxWidth: '88%',
  },
  text: {
    color: RavenColors.textPrimary,
    fontSize: 13,
    fontWeight: '500',
  },
});
