import { type ComponentRef, useCallback, useEffect, useRef } from 'react';
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { ArrowDown, ArrowUp, ListTree } from 'lucide-react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { PressableHighlight } from '@/components/PressableHighlight';
import { drawerWidth } from '@/core/adaptive-layout';
import type { OutlineEntry } from '@/core/chat/outline-turns';
import { useI18n } from '@/i18n/I18nProvider';
import { haptics } from '@/platform/haptics';
import {
  EASE_SHEET,
  continuousCorners,
  layout,
  motion,
  radius,
  typeScale,
  useTokens,
} from '@/theme';
import { messageTimeLabel } from '@/utils/time-separators';

export interface ThreadOutlineDrawerProps {
  /** Requested visibility; the panel animates in/out from the right edge. */
  visible: boolean;
  onClose: () => void;
  /** Fired once the exit animation completes so the parent can unmount it. */
  onDismissed: () => void;
  entries: readonly OutlineEntry[];
  /** Currently active user turn ID, highlighted along the timeline. */
  activeId: string | null;
  /** Reference epoch ms for deciding whether to include the year. */
  now?: number;
  olderState?: 'none' | 'more' | 'loading';
  onLoadOlder?: () => void;
  onSelect: (entry: OutlineEntry) => void;
  onJumpToLatest: () => void;
}

/** Rightward drag (pt) past which releasing closes the outline panel. */
const CLOSE_DISTANCE = 84;
/** Rightward flick velocity (pt/s) that closes regardless of distance. */
const CLOSE_VELOCITY = 650;

/**
 * Right-side session outline ("本篇目录"): lists every user turn on a vertical
 * timeline so the reader can jump directly to any prompt in the conversation.
 * Dismisses on tapping the blank scrim, swiping right, Android back, or escape.
 */
export function ThreadOutlineDrawer({
  visible,
  onClose,
  onDismissed,
  entries,
  activeId,
  now,
  olderState = 'none',
  onLoadOlder,
  onSelect,
  onJumpToLatest,
}: ThreadOutlineDrawerProps) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const panelWidth = drawerWidth(windowWidth, insets.right);
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const dragStart = useSharedValue(1);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const itemOffsetsRef = useRef<Record<string, number>>({});
  const listHeightRef = useRef(0);
  const alignedActiveRef = useRef(false);

  const alignToActive = useCallback(() => {
    if (alignedActiveRef.current || !activeId) {
      return;
    }
    const y = itemOffsetsRef.current[activeId];
    const height = listHeightRef.current;
    if (y === undefined || height <= 0) {
      return;
    }
    alignedActiveRef.current = true;
    scrollRef.current?.scrollTo({
      y: Math.max(0, y - height * 0.4),
      animated: false,
    });
  }, [activeId]);

  useEffect(() => {
    if (visible) {
      alignedActiveRef.current = false;
      progress.set(
        withTiming(1, { duration: reduceMotion ? 0 : motion.sheet, easing: EASE_SHEET }),
      );
      return;
    }
    progress.set(
      withTiming(0, { duration: reduceMotion ? 0 : 220, easing: EASE_SHEET }, finished => {
        if (finished) {
          scheduleOnRN(onDismissed);
        }
      }),
    );
  }, [visible, progress, reduceMotion, onDismissed]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [visible, onClose]);

  const pan = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-12, 12],
    enabled: visible,
    onActivate: () => {
      'worklet';
      dragStart.set(progress.get());
    },
    onUpdate: event => {
      'worklet';
      // Rightward drag pulls the right-edge drawer shut; leftward cannot over-pull.
      const next = dragStart.get() - event.translationX / Math.max(1, panelWidth);
      progress.set(Math.min(1, Math.max(0, next)));
    },
    onDeactivate: event => {
      'worklet';
      const dragged = (dragStart.get() - progress.get()) * panelWidth;
      if (dragged > CLOSE_DISTANCE || event.velocityX > CLOSE_VELOCITY) {
        scheduleOnRN(onClose);
        return;
      }
      progress.set(
        withTiming(1, { duration: reduceMotion ? 0 : motion.state, easing: EASE_SHEET }),
      );
    },
  });

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
  }));
  const panelStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? progress.get() : 1,
    transform: [{ translateX: reduceMotion ? 0 : panelWidth * (1 - progress.get()) }],
  }));

  return (
    <View
      style={StyleSheet.absoluteFill}
      accessibilityViewIsModal={visible}
      onAccessibilityEscape={onClose}
    >
      <Animated.View style={[StyleSheet.absoluteFill, scrimStyle, { backgroundColor: t.scrim }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={strings.chat.outlineClose}
          testID="outline-scrim"
        />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          testID="thread-outline-drawer"
          accessibilityViewIsModal
          pointerEvents={visible ? 'auto' : 'none'}
          accessibilityElementsHidden={!visible}
          importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
          style={[
            styles.panel,
            {
              backgroundColor: t.surface,
              borderLeftColor: t.borderSubtle,
              width: panelWidth,
              paddingRight: insets.right,
              paddingTop: Math.max(16, insets.top + 8),
              paddingBottom: Math.max(12, insets.bottom + 8),
            },
            panelStyle,
          ]}
        >
          <View style={[styles.header, { borderBottomColor: t.borderSubtle }]}>
            <ListTree size={18} color={t.textPrimary} />
            <Text
              accessibilityRole="header"
              style={[styles.title, { color: t.textPrimary }]}
              numberOfLines={1}
            >
              {strings.chat.outlineTitle}
            </Text>
            <Text
              testID="outline-count"
              style={[typeScale.footnote, { color: t.textTertiary }]}
              numberOfLines={1}
            >
              {strings.chat.outlineCount(entries.length)}
            </Text>
          </View>

          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            alwaysBounceHorizontal={false}
            directionalLockEnabled
            overScrollMode="never"
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator
            keyboardShouldPersistTaps="handled"
            onLayout={event => {
              listHeightRef.current = event.nativeEvent.layout.height;
              alignToActive();
            }}
          >
            {olderState !== 'none' && onLoadOlder ? (
              <PressableHighlight
                testID="outline-load-older"
                accessibilityRole="button"
                accessibilityLabel={
                  olderState === 'loading'
                    ? strings.chat.loadingEarlier
                    : strings.chat.outlineLoadEarlier
                }
                disabled={olderState === 'loading'}
                highlightInset="flush"
                highlightRadius={radius.card}
                onPress={() => {
                  haptics.selection();
                  onLoadOlder();
                }}
                style={styles.olderRow}
              >
                <ArrowUp size={15} color={t.textSecondary} />
                <Text style={[typeScale.footnote, { color: t.textSecondary }]}>
                  {olderState === 'loading'
                    ? strings.chat.loadingEarlier
                    : strings.chat.outlineLoadEarlier}
                </Text>
              </PressableHighlight>
            ) : null}

            {entries.length === 0 ? (
              <Text testID="outline-empty" style={[styles.empty, { color: t.textTertiary }]}>
                {strings.chat.outlineEmpty}
              </Text>
            ) : (
              entries.map((entry, index) => {
                const active = entry.id === activeId;
                const time = messageTimeLabel(entry.at, now);
                const meta = time ? `${entry.orderLabel} · ${time}` : entry.orderLabel;
                const isFirst = index === 0;
                const isLast = index === entries.length - 1;
                return (
                  <View
                    key={entry.id}
                    onLayout={event => {
                      itemOffsetsRef.current[entry.id] = event.nativeEvent.layout.y;
                      if (active) {
                        alignToActive();
                      }
                    }}
                  >
                    <PressableHighlight
                      testID={`outline-item-${entry.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`${entry.preview}, ${meta}`}
                      accessibilityState={{ selected: active }}
                      highlightInset="flush"
                      highlightRadius={radius.card}
                      onPress={() => {
                        haptics.selection();
                        onSelect(entry);
                      }}
                      style={styles.row}
                    >
                      <View style={styles.railColumn} pointerEvents="none">
                        <View
                          style={[
                            styles.railTop,
                            { backgroundColor: isFirst ? 'transparent' : t.borderSubtle },
                          ]}
                        />
                        {active ? (
                          <View style={[styles.activeHalo, { backgroundColor: t.successSoft }]}>
                            <View style={[styles.dot, { backgroundColor: t.success }]} />
                          </View>
                        ) : (
                          <View style={styles.dotSlot}>
                            <View
                              style={[
                                styles.dot,
                                styles.inactiveDot,
                                { backgroundColor: t.textTertiary },
                              ]}
                            />
                          </View>
                        )}
                        <View
                          style={[
                            styles.railBottom,
                            { backgroundColor: isLast ? 'transparent' : t.borderSubtle },
                          ]}
                        />
                      </View>
                      <View style={styles.rowBody}>
                        <Text
                          numberOfLines={2}
                          ellipsizeMode="tail"
                          style={[
                            typeScale.subheadline,
                            styles.preview,
                            active ? styles.activePreview : null,
                            { color: active ? t.success : t.textPrimary },
                          ]}
                        >
                          {entry.preview}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[typeScale.caption1, styles.meta, { color: t.textTertiary }]}
                        >
                          {meta}
                        </Text>
                      </View>
                    </PressableHighlight>
                  </View>
                );
              })
            )}
          </ScrollView>

          {entries.length > 0 ? (
            <View style={[styles.footer, { borderTopColor: t.borderSubtle }]}>
              <PressableHighlight
                testID="outline-jump-latest"
                accessibilityRole="button"
                accessibilityLabel={strings.chat.outlineJumpLatest}
                highlightInset="flush"
                highlightRadius={radius.card}
                onPress={() => {
                  haptics.selection();
                  onJumpToLatest();
                }}
                style={styles.jumpLatestRow}
              >
                <ArrowDown size={16} color={t.success} />
                <Text style={[typeScale.subheadline, styles.jumpLatestLabel, { color: t.success }]}>
                  {strings.chat.outlineJumpLatest}
                </Text>
              </PressableHighlight>
            </View>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const DOT_CENTER_Y = 18;

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    borderLeftWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    flex: 1,
    ...typeScale.headline,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  olderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 12,
    marginBottom: 4,
    borderRadius: radius.card,
    ...continuousCorners,
  },
  empty: {
    ...typeScale.subheadline,
    paddingHorizontal: 12,
    paddingVertical: 20,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: layout.hitTarget,
    paddingRight: 10,
    paddingLeft: 4,
    borderRadius: radius.card,
    ...continuousCorners,
  },
  railColumn: {
    width: 28,
    alignItems: 'center',
  },
  railTop: {
    width: 1,
    height: DOT_CENTER_Y - 8,
  },
  railBottom: {
    width: 1,
    flex: 1,
    minHeight: 12,
  },
  dotSlot: {
    width: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeHalo: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  inactiveDot: {
    opacity: 0.65,
  },
  rowBody: {
    flex: 1,
    gap: 3,
    paddingVertical: 10,
    paddingLeft: 6,
  },
  preview: {
    flexShrink: 1,
  },
  activePreview: {
    fontWeight: '600',
  },
  meta: {
    fontVariant: ['tabular-nums'],
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingTop: 6,
  },
  jumpLatestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: layout.hitTarget,
    paddingHorizontal: 12,
    borderRadius: radius.card,
    ...continuousCorners,
  },
  jumpLatestLabel: {
    fontWeight: '500',
  },
});
