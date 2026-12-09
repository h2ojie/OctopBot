import { useEffect, useLayoutEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Edge } from 'react-native-safe-area-context';
import { useNavigation } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { ChevronLeft } from 'lucide-react-native';

import { LogoHeader } from '@/components/icons';
import { useI18n } from '@/i18n/I18nProvider';
import { typeScale, useTokens } from '@/theme';

import type { ComposeSymbol, ScreenHeaderProps } from './screen-header';

/** iOS renders the system navigation bar instead of a drawn one. */
export const NATIVE_HEADERS = true;

/** The navigation bar already clears the status bar. */
export const TOP_EDGES: Edge[] = [];

const HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

const COMPOSE_SYMBOLS: Record<ComposeSymbol, SFSymbol> = {
  newChat: 'plus.bubble',
  newRoutine: 'calendar.badge.plus',
};

/** Bar buttons dim while held, like the system's own. */
function pressedFeedback({ pressed }: { pressed: boolean }) {
  return pressed ? styles.pressed : null;
}

/**
 * iOS screen chrome: nothing is drawn here — the information is handed to the
 * `UINavigationBar` of the enclosing stack, which brings the system blur, the
 * large title that collapses on scroll, the standard back button and the
 * correct metrics for the device.
 *
 * The screens keep passing the same props they pass on Android, so no screen
 * decides what platform it is on.
 */
export function ScreenHeader({
  title,
  titleIcon,
  subtitle,
  largeTitle,
  brand,
  onMenu,
  onBack,
  onCompose,
  composeLabel,
  composeSymbol = 'newChat',
  onMore,
}: ScreenHeaderProps) {
  const navigation = useNavigation();
  const { t: strings } = useI18n();
  const t = useTokens();
  // Callbacks are read through a ref so the options effect does not re-run on
  // every parent render (inline arrows change identity each time).
  const handlers = useRef({ onMenu, onBack, onCompose, onMore });
  useEffect(() => {
    handlers.current = { onMenu, onBack, onCompose, onMore };
  }, [onMenu, onBack, onCompose, onMore]);
  const hasMenu = Boolean(onMenu);
  const hasCompose = Boolean(onCompose);
  const hasBack = Boolean(onBack);
  const hasMore = Boolean(onMore);

  useLayoutEffect(() => {
    // A pushed screen gets the system back button; only a deep link with no
    // history behind it needs one drawn by hand.
    const needsFallbackBack = hasBack && !navigation.canGoBack();
    navigation.setOptions({
      headerShown: true,
      headerTransparent: false,
      headerShadowVisible: false,
      headerTitleAlign: 'center',
      headerBackVisible: !hasMenu,
      headerBackButtonDisplayMode: 'minimal',
      headerLargeTitleEnabled: Boolean(largeTitle),
      title: largeTitle ?? title ?? '',
      headerTitle: brand
        ? () => (
            <View accessible accessibilityLabel={strings.appName}>
              <LogoHeader width={60} height={20} color={t.textBody} />
            </View>
          )
        : subtitle
          ? () => (
              <View style={styles.titleRow}>
                {titleIcon}
                <View style={styles.titleStack}>
                  <Text style={[styles.title, { color: t.textPrimary }]} numberOfLines={1}>
                    {title}
                  </Text>
                  <Text style={[styles.subtitle, { color: t.textSecondary }]} numberOfLines={1}>
                    {subtitle}
                  </Text>
                </View>
              </View>
            )
          : undefined,
      headerLeft: hasMenu
        ? () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={strings.a11y.menu}
              testID="header-menu"
              hitSlop={HIT_SLOP}
              style={pressedFeedback}
              onPress={() => handlers.current.onMenu?.()}
            >
              <SymbolView
                name="line.3.horizontal"
                size={20}
                weight="semibold"
                tintColor={t.textBody}
              />
            </Pressable>
          )
        : needsFallbackBack
          ? () => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={strings.a11y.back}
                testID="header-back"
                hitSlop={HIT_SLOP}
                style={pressedFeedback}
                onPress={() => handlers.current.onBack?.()}
              >
                <ChevronLeft size={24} color={t.textBody} />
              </Pressable>
            )
          : undefined,
      headerRight:
        hasCompose || hasMore
          ? () => (
              <View style={styles.trailing}>
                {hasMore ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={strings.a11y.more}
                    testID="header-more"
                    hitSlop={HIT_SLOP}
                    style={pressedFeedback}
                    onPress={() => handlers.current.onMore?.()}
                  >
                    <SymbolView
                      name="ellipsis.circle"
                      size={22}
                      weight="regular"
                      tintColor={t.textBody}
                    />
                  </Pressable>
                ) : null}
                {hasCompose ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={composeLabel ?? strings.a11y.compose}
                    testID="header-compose"
                    hitSlop={HIT_SLOP}
                    style={pressedFeedback}
                    onPress={() => handlers.current.onCompose?.()}
                  >
                    <SymbolView
                      name={
                        ((composeSymbol in COMPOSE_SYMBOLS
                          ? COMPOSE_SYMBOLS[composeSymbol as ComposeSymbol]
                          : composeSymbol) ?? 'plus.bubble') as SFSymbol
                      }
                      size={22}
                      weight="regular"
                      tintColor={t.textBody}
                    />
                  </Pressable>
                ) : null}
              </View>
            )
          : undefined,
    });
  }, [
    navigation,
    brand,
    titleIcon,
    title,
    subtitle,
    largeTitle,
    hasMenu,
    hasMore,
    hasBack,
    hasCompose,
    composeLabel,
    composeSymbol,
    strings.appName,
    strings.a11y.compose,
    strings.a11y.back,
    strings.a11y.menu,
    strings.a11y.more,
    t.textBody,
    t.textPrimary,
    t.textSecondary,
  ]);

  return null;
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.35,
  },
  // Each glyph reaches 44pt through 12pt of slop; 24pt apart keeps the two
  // targets from overlapping.
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 24,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
    gap: 8,
  },
  titleStack: {
    alignItems: 'center',
    gap: 1,
  },
  title: {
    ...typeScale.headline,
  },
  subtitle: {
    ...typeScale.caption2,
  },
});
