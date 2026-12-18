import { useEffect } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { RavenColors, RavenMonoStyle, RavenShadows } from '@/constants/ravenTheme';
import { useRavenStore } from '@/store/useRavenStore';
import { GlassButton } from './LiquidGlass';
import { RavenCrest } from './RavenCrest';

const DRAWER_WIDTH = 304;
const SPRING_EASING = Easing.bezier(0.22, 1, 0.36, 1);

function formatGb(bytes: number): string {
  if (!bytes) return '4.0 GB';
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function SlideOutDrawer() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  const {
    drawerOpen,
    drawerSearch,
    chats,
    activeChatId,
    activeContextStats,
    activeMaxCtx,
    localModelLabel,
    deviceProfile,
    closeDrawer,
    setDrawerSearch,
    createNewChat,
    selectChat,
    deleteChat,
  } = useRavenStore();

  const progress = useSharedValue(drawerOpen ? 1 : 0);

  useEffect(() => {
    progress.value = withTiming(drawerOpen ? 1 : 0, {
      duration: 340,
      easing: SPRING_EASING,
    });
  }, [drawerOpen, progress]);

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));

  const drawerStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(progress.value, [0, 1], [-DRAWER_WIDTH, 0]) },
    ],
  }));

  const query = drawerSearch.trim().toLowerCase();
  const filteredChats = chats.filter((c) => c.title.toLowerCase().includes(query));
  const todayChats = filteredChats.filter((c) => c.group === 'Today');
  const yesterdayChats = filteredChats.filter((c) => c.group === 'Yesterday');

  const isOnChat = pathname === '/' || pathname === '/index';

  const navigateTo = (route: '/' | '/models' | '/context' | '/settings' | '/welcome') => {
    closeDrawer();
    if ((route === '/' && isOnChat) || pathname === route) {
      return;
    }
    if (route === '/welcome') {
      router.push(route);
    } else {
      router.replace(route);
    }
  };

  const openChatRoute = () => {
    if (!isOnChat) {
      router.replace('/');
    }
  };

  const budgetBytes = deviceProfile
    ? Math.min(0.45 * deviceProfile.totalRamBytes, 0.8 * deviceProfile.availRamBytes)
    : 1.8 * 1024 * 1024 * 1024;

  return (
    <View
      pointerEvents={drawerOpen ? 'auto' : 'none'}
      style={[StyleSheet.absoluteFill, styles.container]}>
      <Animated.View style={[styles.scrim, scrimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeDrawer} />
      </Animated.View>

      <Animated.View
        style={[
          styles.drawer,
          RavenShadows.drawer,
          {
            paddingTop: Math.max(insets.top, 18) + 8,
            paddingBottom: Math.max(insets.bottom, 16),
          },
          drawerStyle,
        ]}>
        <BlurView
          intensity={36}
          tint="dark"
          experimentalBlurMethod="dimezisBlurView"
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={styles.drawerTint} />

        {/* Header */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.brandLeft}>
              <RavenCrest size={26} />
              <Text style={styles.brandTitle}>Raven</Text>
            </View>
            <Pressable
              onPress={closeDrawer}
              accessibilityLabel="Close drawer"
              style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.7 }]}>
              <Text style={styles.closeChevron}>‹</Text>
            </Pressable>
          </View>

          <GlassButton
            label="+ New Chat"
            variant="crimsonTint"
            onPress={() => {
              createNewChat();
              openChatRoute();
            }}
            style={styles.newChatBtn}
          />
        </View>

        {/* Primary Workspace Links */}
        <View style={styles.navSection}>
          <DrawerNavItem
            label="Chat"
            active={pathname === '/' || pathname === '/index'}
            onPress={() => navigateTo('/')}
          />
          <DrawerNavItem
            label="Models"
            badge={localModelLabel ? localModelLabel.slice(0, 14) : 'M1 GGUF'}
            active={pathname === '/models' || pathname === '/models-fit'}
            onPress={() => navigateTo('/models')}
          />
          <DrawerNavItem
            label="Context"
            badge={
              activeContextStats
                ? `${activeContextStats.usedTokens}/${activeContextStats.budgetTokens}`
                : `${activeMaxCtx} ctx`
            }
            active={pathname === '/context'}
            onPress={() => navigateTo('/context')}
          />
          <DrawerNavItem
            label="Settings"
            badge="Hybrid"
            active={pathname === '/settings'}
            onPress={() => navigateTo('/settings')}
          />
        </View>

        {/* Recent Chats */}
        <ScrollView
          style={styles.recentsScroll}
          contentContainerStyle={styles.recentsContent}
          showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionLabel}>RECENT CHATS</Text>
          <TextInput
            value={drawerSearch}
            onChangeText={setDrawerSearch}
            placeholder="Filter chats..."
            placeholderTextColor={RavenColors.textMuted}
            style={styles.searchInput}
          />

          {todayChats.length > 0 ? (
            <View style={styles.groupBlock}>
              <Text style={styles.groupTitle}>Today</Text>
              {todayChats.map((chat) => (
                <RecentChatRow
                  key={chat.id}
                  chat={chat}
                  active={activeChatId === chat.id && pathname === '/'}
                  onPress={() => {
                    selectChat(chat.id);
                    openChatRoute();
                  }}
                  onDelete={() => void deleteChat(chat.id)}
                />
              ))}
            </View>
          ) : null}

          {yesterdayChats.length > 0 ? (
            <View style={styles.groupBlock}>
              <Text style={styles.groupTitle}>Yesterday</Text>
              {yesterdayChats.map((chat) => (
                <RecentChatRow
                  key={chat.id}
                  chat={chat}
                  active={activeChatId === chat.id && pathname === '/'}
                  onPress={() => {
                    selectChat(chat.id);
                    openChatRoute();
                  }}
                  onDelete={() => void deleteChat(chat.id)}
                />
              ))}
            </View>
          ) : null}
        </ScrollView>

        {/* Footer */}
        <View style={styles.footer}>
          <View>
            <Text style={styles.footerTitle}>Guest Mode (Offline Core)</Text>
            <Text style={[styles.footerSub, RavenMonoStyle]}>
              {deviceProfile ? formatGb(deviceProfile.totalRamBytes) : '4.0 GB'} RAM •{' '}
              {formatGb(budgetBytes)} budget
            </Text>
            <Text style={styles.watermarkSub}>Raven Beta • Made by Pranay</Text>
          </View>
          <Pressable onPress={() => navigateTo('/welcome')}>
            <Text style={styles.signInLink}>Welcome</Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

function DrawerNavItem({
  label,
  badge,
  active,
  onPress,
}: {
  label: string;
  badge?: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.navItem,
        active && styles.navItemActive,
        pressed && !active && { backgroundColor: 'rgba(255,255,255,0.05)' },
      ]}>
      {active ? <View style={styles.navAccentBar} /> : null}
      <Text style={[styles.navItemText, active && styles.navItemTextActive]}>{label}</Text>
      {badge ? (
        <View style={styles.navBadge}>
          <Text style={[styles.navBadgeText, RavenMonoStyle]}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function RecentChatRow({
  chat,
  active,
  onPress,
  onDelete,
}: {
  chat: {
    id: string;
    title: string;
    badge: string;
    time: string;
    isCloud: boolean;
  };
  active: boolean;
  onPress: () => void;
  onDelete: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.recentItem,
        active && styles.recentItemActive,
        pressed && { opacity: 0.8 },
      ]}>
      <View style={styles.recentMain}>
        <Text numberOfLines={1} style={styles.recentTitle}>
          {chat.title}
        </Text>
        <View style={styles.recentMetaRow}>
          <Text
            style={[
              styles.recentMeta,
              { color: chat.isCloud ? RavenColors.crimsonText : RavenColors.textSecondary },
            ]}>
            {chat.badge}
          </Text>
          <Text style={styles.recentMeta}>•</Text>
          <Text style={styles.recentMeta}>{chat.time}</Text>
        </View>
      </View>
      <Pressable
        onPress={onDelete}
        hitSlop={8}
        accessibilityLabel={`Delete ${chat.title}`}
        style={({ pressed }) => [styles.recentDeleteBtn, pressed && { opacity: 0.65 }]}>
        <Text style={styles.recentDeleteText}>✕</Text>
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    zIndex: 50,
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: RavenColors.scrim,
  },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: DRAWER_WIDTH,
    borderRightWidth: 1,
    borderRightColor: 'rgba(255, 255, 255, 0.12)',
    overflow: 'hidden',
  },
  drawerTint: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: RavenColors.glassDrawerFill,
  },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 14,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandTitle: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.3,
    color: RavenColors.textPrimary,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeChevron: {
    fontSize: 18,
    color: RavenColors.textSecondary,
    lineHeight: 20,
  },
  newChatBtn: {
    width: '100%',
  },
  navSection: {
    paddingHorizontal: 12,
    paddingBottom: 14,
    gap: 4,
    borderBottomWidth: 1,
    borderBottomColor: RavenColors.borderHairline,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
    position: 'relative',
  },
  navItemActive: {
    backgroundColor: RavenColors.crimsonTint,
    borderColor: RavenColors.crimsonBorder,
  },
  navAccentBar: {
    position: 'absolute',
    left: 0,
    top: 9,
    bottom: 9,
    width: 3,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
    backgroundColor: RavenColors.crimsonHighlight,
  },
  navItemText: {
    fontSize: 14,
    fontWeight: '500',
    color: RavenColors.textSecondary,
  },
  navItemTextActive: {
    color: RavenColors.textPrimary,
  },
  navBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
  },
  navBadgeText: {
    fontSize: 11,
    color: RavenColors.textSecondary,
  },
  recentsScroll: {
    flex: 1,
  },
  recentsContent: {
    paddingHorizontal: 12,
    paddingVertical: 14,
    gap: 12,
  },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    letterSpacing: 0.7,
    color: RavenColors.textMuted,
    paddingHorizontal: 6,
  },
  searchInput: {
    backgroundColor: 'rgba(9, 9, 12, 0.65)',
    borderWidth: 1,
    borderColor: RavenColors.borderHairline,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: RavenColors.textPrimary,
  },
  groupBlock: {
    gap: 2,
  },
  groupTitle: {
    fontSize: 11.5,
    fontWeight: '500',
    color: RavenColors.textMuted,
    paddingHorizontal: 6,
    paddingBottom: 4,
  },
  recentItem: {
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  recentMain: {
    flex: 1,
    gap: 3,
  },
  recentDeleteBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  recentDeleteText: {
    fontSize: 12,
    color: RavenColors.textMuted,
  },
  recentItemActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderColor: RavenColors.borderHairline,
  },
  recentTitle: {
    fontSize: 13.5,
    fontWeight: '500',
    color: RavenColors.textPrimary,
  },
  recentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  recentMeta: {
    fontSize: 11.5,
    color: RavenColors.textMuted,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: RavenColors.borderHairline,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  footerTitle: {
    fontSize: 12.5,
    fontWeight: '600',
    color: RavenColors.textPrimary,
  },
  footerSub: {
    fontSize: 11.5,
    color: RavenColors.textMuted,
    marginTop: 2,
  },
  watermarkSub: {
    fontSize: 10,
    color: RavenColors.textMuted,
    marginTop: 3,
    letterSpacing: 0.2,
  },
  signInLink: {
    fontSize: 12.5,
    fontWeight: '600',
    color: RavenColors.crimsonText,
  },
});
