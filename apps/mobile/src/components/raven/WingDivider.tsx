import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { RavenColors } from '@/constants/ravenTheme';

export function WingDivider({ marginVertical = 16 }: { marginVertical?: number }) {
  return (
    <View style={[styles.wrap, { marginVertical }]}>
      <LinearGradient
        colors={[RavenColors.crimson, 'rgba(255, 255, 255, 0.08)', 'transparent']}
        locations={[0, 0.32, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={styles.line}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: 1,
    width: '100%',
    overflow: 'hidden',
  },
  line: {
    flex: 1,
  },
});
