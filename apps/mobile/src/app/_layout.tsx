import { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { DarkTheme, Stack, ThemeProvider, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { McpConfirmationSheet } from '@/components/raven/McpConfirmationSheet';
import { RavenAmbientBackground } from '@/components/raven/RavenAmbientBackground';
import { SlideOutDrawer } from '@/components/raven/SlideOutDrawer';
import { ToastPill } from '@/components/raven/ToastPill';
import { RavenColors } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';

SplashScreen.preventAutoHideAsync();

const RavenNavTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: RavenColors.bgCanvas,
    card: RavenColors.bgCard,
    text: RavenColors.textPrimary,
    border: RavenColors.borderHairline,
    primary: RavenColors.crimson,
  },
};

export default function RootLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const checkedBootRoute = useRef(false);
  const initM0 = useRavenStore((s) => s.initM0);
  const m0Ready = useRavenStore((s) => s.m0Ready);
  const onboardingCompleted = useRavenStore((s) => s.onboardingCompleted);
  const drawerOpen = useRavenStore((s) => s.drawerOpen);
  const openDrawer = useRavenStore((s) => s.openDrawer);
  const closeDrawer = useRavenStore((s) => s.closeDrawer);

  useEffect(() => {
    void initM0();
  }, [initM0]);

  useEffect(() => {
    if (!m0Ready || checkedBootRoute.current) return;
    checkedBootRoute.current = true;
    if (!onboardingCompleted && pathname !== '/welcome') {
      router.replace('/welcome');
    }
  }, [m0Ready, onboardingCompleted, pathname, router]);

  const isWorkspaceScreen =
    pathname === '/' ||
    pathname === '/index' ||
    pathname === '/models' ||
    pathname === '/context' ||
    pathname === '/settings';

  const edgeSwipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .activeOffsetX([-20, 20])
        .failOffsetY([-24, 24])
        .onEnd((e) => {
          if (!isWorkspaceScreen) return;
          if (!drawerOpen && e.translationX > 48 && e.x - e.translationX <= 56) {
            openDrawer();
          } else if (drawerOpen && e.translationX < -48) {
            closeDrawer();
          }
        }),
    [closeDrawer, drawerOpen, isWorkspaceScreen, openDrawer]
  );

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ThemeProvider value={RavenNavTheme}>
          <StatusBar style="light" />
          <GestureDetector gesture={edgeSwipeGesture}>
            <View style={styles.root}>
              <Stack
                screenLayout={({ children }) => (
                  <View style={styles.screenShell}>
                    <RavenAmbientBackground />
                    {children}
                  </View>
                )}
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: RavenColors.bgCanvas },
                  animation: 'fade',
                  animationDuration: 190,
                }}>
                <Stack.Screen name="index" />
                <Stack.Screen name="welcome" />
                <Stack.Screen
                  name="goals"
                  options={{ animation: 'ios_from_right', animationDuration: 220 }}
                />
                <Stack.Screen
                  name="models-fit"
                  options={{ animation: 'ios_from_right', animationDuration: 220 }}
                />
                <Stack.Screen name="models" />
                <Stack.Screen name="context" />
                <Stack.Screen name="settings" />
              </Stack>

              {isWorkspaceScreen ? <SlideOutDrawer /> : null}
              <McpConfirmationSheet />
              <ToastPill />
              <AnimatedSplashOverlay />
            </View>
          </GestureDetector>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: RavenColors.bgCanvas,
  },
  screenShell: {
    flex: 1,
    backgroundColor: RavenColors.bgCanvas,
  },
});
