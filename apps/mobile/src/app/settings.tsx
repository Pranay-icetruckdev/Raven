import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  GEMINI_FREE_TIER_MODELS,
  GROQ_FREE_TIER_DEFAULT_MODELS,
} from '@raven/contracts';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { useRavenStore } from '@/store/useRavenStore';

export default function SettingsScreen() {
  const isGuest = useRavenStore((s) => s.isGuest);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="subtitle">Settings & Online BYOK (M0)</ThemedText>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">Account Mode</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {isGuest
                ? 'Guest mode (local chat, downloads, files, and memory work without login).'
                : 'Signed in with Supabase'}
            </ThemedText>
          </ThemedView>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">Gemini API (Free Tier BYOK)</ThemedText>
            {GEMINI_FREE_TIER_MODELS.map((m) => (
              <ThemedText key={m.id} type="small" themeColor="textSecondary">
                • {m.displayName} (`{m.id}`)
              </ThemedText>
            ))}
            <ThemedText type="small" themeColor="textSecondary">
              Privacy note: Gemini API Free Tier prompts may be used by Google to improve
              products. Keys are stored on-device via expo-secure-store (M6).
            </ThemedText>
          </ThemedView>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">Groq API (Free Tier BYOK)</ThemedText>
            {GROQ_FREE_TIER_DEFAULT_MODELS.map((m) => (
              <ThemedText key={m.id} type="small" themeColor="textSecondary">
                • {m.displayName} (`{m.id}`)
              </ThemedText>
            ))}
            <ThemedText type="small" themeColor="textSecondary">
              Live model list refreshes via GET /openai/v1/models in M6.
            </ThemedText>
          </ThemedView>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, paddingBottom: BottomTabInset + Spacing.two },
  scroll: { padding: Spacing.three, gap: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
});
