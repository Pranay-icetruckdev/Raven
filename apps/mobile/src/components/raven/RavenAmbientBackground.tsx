import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { RavenColors } from '@/constants/ravenTheme';

export function RavenAmbientBackground() {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.base]}>
      <LinearGradient
        colors={['rgba(86, 15, 24, 0.30)', 'rgba(86, 15, 24, 0.06)', 'transparent']}
        start={{ x: 0.92, y: 0.04 }}
        end={{ x: 0.25, y: 0.45 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['transparent', 'rgba(62, 12, 20, 0.08)', 'rgba(62, 12, 20, 0.24)']}
        start={{ x: 0.75, y: 0.52 }}
        end={{ x: 0.1, y: 0.96 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    backgroundColor: RavenColors.bgCanvas,
  },
});
