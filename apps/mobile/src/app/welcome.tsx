import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { GlassButton } from '@/components/raven/LiquidGlass';
import { RavenCrest } from '@/components/raven/RavenCrest';
import { RavenColors } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';

export default function WelcomeScreen() {
  const router = useRouter();
  const showToast = useRavenStore((s) => s.showToast);
  const completeOnboarding = useRavenStore((s) => s.completeOnboarding);

  return (
    <SafeAreaView style={styles.safeArea}>
      <Animated.View
        entering={FadeInDown.duration(360)}
        style={styles.heroWrap}>
        <View style={styles.crestBox}>
          <RavenCrest size={46} />
        </View>
        <Text style={styles.title}>Raven</Text>
        <Text style={styles.subtitle}>
          Private AI that fits your phone. Local by default, cloud only when you choose.
        </Text>
      </Animated.View>

      <Animated.View
        entering={FadeInDown.delay(100).duration(360)}
        style={styles.ctaWrap}>
        <GlassButton
          label="Continue as guest"
          variant="crimson"
          onPress={() => router.push('/goals')}
        />
        <GlassButton
          label="Sign in / Create account"
          onPress={() => {
            showToast('Supabase Auth lands in M6 • Continuing as guest');
            router.push('/goals');
          }}
        />
        <Text style={styles.footnote}>Offline core requires no account • Made by Pranay</Text>
        <Pressable
          onPress={() => {
            void completeOnboarding().then(() => router.replace('/'));
          }}
          hitSlop={8}>
          <Text style={styles.skipLink}>Skip to chat</Text>
        </Pressable>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    paddingHorizontal: 24,
    paddingBottom: 28,
    justifyContent: 'space-between',
  },
  heroWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  crestBox: {
    width: 84,
    height: 84,
    borderRadius: 24,
    backgroundColor: RavenColors.bgCard,
    borderWidth: 1,
    borderColor: RavenColors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  title: {
    fontSize: 30,
    fontWeight: '600',
    letterSpacing: -0.75,
    color: RavenColors.textPrimary,
    marginBottom: 10,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 23,
    color: RavenColors.textSecondary,
    textAlign: 'center',
    maxWidth: 270,
  },
  ctaWrap: {
    gap: 12,
  },
  footnote: {
    fontSize: 12,
    color: RavenColors.textMuted,
    textAlign: 'center',
    marginTop: 2,
  },
  skipLink: {
    fontSize: 12.5,
    color: RavenColors.crimsonText,
    textAlign: 'center',
    marginTop: 2,
  },
});
