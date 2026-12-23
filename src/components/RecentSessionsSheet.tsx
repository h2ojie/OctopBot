import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Pin, X } from 'lucide-react-native';

import { AgentAvatar } from '@/components/AgentAvatar';
import { IconButton } from '@/components/IconButton';
import { PressableHighlight } from '@/components/PressableHighlight';
import { TypingDots } from '@/components/TypingDots';
import { UnreadBadge, UnreadDot } from '@/components/UnreadBadge';
import { READABLE_MAX_WIDTH } from '@/core/adaptive-layout';
import { RECENT_SESSIONS_PAGE_SIZE, type RecentSession } from '@/core/chat/recent-sessions';
import { useI18n } from '@/i18n/I18nProvider';
import { ActionSheet, type ActionSheetItem } from '@/platform/action-sheet';
import { haptics } from '@/platform/haptics';
import { TextPrompt } from '@/platform/text-prompt';
import {
  continuousCorners,
  EASE_SHEET,
  layout,
  motion,
  radius,
  typeScale,
  useTokens,
} from '@/theme';
import { sessionTimeLabel } from '@/utils/time-separators';

interface Props {
  sessions: RecentSession[];
  agentId?: string;
  threadId?: string | null;
  onClose: () => void;
  onSelect: (item: RecentSession) => void;
  onPin?: (item: RecentSession) => void;
  onRename?: (item: RecentSession, title: string) => void;
  onDelete?: (item: RecentSession) => void;
}

/** Mounted only while presented. Only the heading pans so the list scrolls independently. */
export function RecentSessionsSheet({
  sessions,
  agentId,
  threadId,
  onClose,
  onSelect,
  onPin,
  onRename,
  onDelete,
}: Props) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const heightCap = Math.min(height * 0.84, height - insets.bottom);
  const progress = useSharedValue(reduced ? 1 : 0);
  const panelHeight = useSharedValue(heightCap);
  const dragStart = useSharedValue(1);
  useEffect(() => {
    progress.set(withTiming(1, { duration: reduced ? 0 : motion.sheet, easing: EASE_SHEET }));
  }, [progress, reduced]);
  const close = () => {
    if (reduced) {
      onClose();
      return;
    }
    progress.set(
      withTiming(0, { duration: motion.state, easing: EASE_SHEET }, finished => {
        if (finished) scheduleOnRN(onClose);
      }),
    );
  };
  const pan = usePanGesture({
    activeOffsetY: -8,
    failOffsetX: [-16, 16],
    onActivate: () => {
      'worklet';
      dragStart.set(progress.get());
    },
    onUpdate: e => {
      'worklet';
      if (!reduced)
        progress.set(
          Math.min(
            1,
            Math.max(0, dragStart.get() + e.translationY / Math.max(1, panelHeight.get())),
          ),
        );
    },
    onDeactivate: e => {
      'worklet';
      if (!e.canceled && (e.translationY < -48 || e.velocityY < -650)) {
        scheduleOnRN(close);
      } else {
        progress.set(withTiming(1, { duration: reduced ? 0 : motion.state, easing: EASE_SHEET }));
      }
    },
  });
  const scrim = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateY: reduced ? 0 : (progress.get() - 1) * panelHeight.get() }],
  }));
  const [now] = useState(Date.now);
  const [visibleCount, setVisibleCount] = useState(RECENT_SESSIONS_PAGE_SIZE);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [actionTarget, setActionTarget] = useState<RecentSession | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<RecentSession | null>(null);
  const afterActionsRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      afterActionsRef.current = null;
    };
  }, []);

  const scheduleAfterActions = useCallback((run: (() => void) | null) => {
    afterActionsRef.current = run;
  }, []);

  const handleActionsDismissed = useCallback(() => {
    const next = afterActionsRef.current;
    afterActionsRef.current = null;
    if (mountedRef.current) {
      next?.();
    }
  }, []);

  const hasActions = Boolean(onPin || onRename || onDelete);
  const liveActionTarget = actionTarget
    ? (sessions.find(
        session =>
          session.agentId === actionTarget.agentId && session.threadId === actionTarget.threadId,
      ) ?? actionTarget)
    : null;

  const confirmDelete = (item: RecentSession) => {
    haptics.notify('warning');
    Alert.alert(strings.drawer.deleteThreadTitle, strings.drawer.deleteThreadMessage, [
      { text: strings.common.cancel, style: 'cancel' },
      {
        text: strings.drawer.deleteThread,
        style: 'destructive',
        onPress: () => {
          haptics.impact('medium');
          onDelete?.(item);
        },
      },
    ]);
  };

  const actionItems: ActionSheetItem[] = liveActionTarget
    ? [
        ...(onPin
          ? [
              {
                label: liveActionTarget.pinned ? strings.drawer.unpin : strings.drawer.pin,
                testID: 'recent-action-pin',
                onPress: () => {
                  haptics.selection();
                  onPin(liveActionTarget);
                },
              },
            ]
          : []),
        ...(onRename
          ? [
              {
                label: strings.drawer.rename,
                testID: 'recent-action-rename',
                onPress: () => {
                  const snapshot = liveActionTarget;
                  scheduleAfterActions(() => {
                    setRenameTarget(snapshot);
                    setRenameOpen(true);
                  });
                },
              },
            ]
          : []),
        ...(onDelete
          ? [
              {
                label: strings.drawer.deleteThread,
                destructive: true,
                testID: 'recent-action-delete',
                onPress: () => {
                  const snapshot = liveActionTarget;
                  scheduleAfterActions(() => {
                    confirmDelete(snapshot);
                  });
                },
              },
            ]
          : []),
      ]
    : [];

  const visibleSessions = sessions.slice(0, visibleCount);
  const hasMore = visibleCount < sessions.length;
  return (
    <>
      <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={close}>
        <GestureHandlerRootView
          accessibilityViewIsModal
          onAccessibilityEscape={close}
          style={[styles.root, { paddingLeft: insets.left, paddingRight: insets.right }]}
        >
          <Animated.View style={[StyleSheet.absoluteFill, scrim]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={strings.common.close}
              testID="recent-scrim"
              style={[StyleSheet.absoluteFill, { backgroundColor: t.scrim }]}
              onPress={close}
            />
          </Animated.View>
          <Animated.View
            testID="recent-sessions-sheet"
            onLayout={e => panelHeight.set(e.nativeEvent.layout.height)}
            style={[
              styles.panel,
              slide,
              {
                paddingTop: insets.top,
                backgroundColor: t.surface,
                borderColor: t.borderSubtle,
                maxHeight: heightCap,
              },
            ]}
          >
            <GestureDetector gesture={pan}>
              <View style={[styles.header, { borderBottomColor: t.borderSubtle }]}>
                <Text accessibilityRole="header" style={[styles.heading, { color: t.textPrimary }]}>
                  {strings.chat.recentSessions}
                </Text>
                <Text
                  testID="recent-count"
                  style={[typeScale.footnote, { color: t.textSecondary }]}
                >
                  {hasMore ? `${visibleCount} / ${sessions.length}` : sessions.length}
                </Text>
                <IconButton testID="recent-close" label={strings.common.close} onPress={close}>
                  <X size={19} color={t.textSecondary} />
                </IconButton>
              </View>
            </GestureDetector>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              style={styles.scroll}
            >
              {sessions.length === 0 ? (
                <Text style={[styles.empty, { color: t.textSecondary }]}>
                  {strings.chat.recentEmpty}
                </Text>
              ) : null}
              {visibleSessions.map(item => {
                const current = item.agentId === agentId && item.threadId === threadId;
                const title = item.title.trim() || strings.chat.newThread;
                const detail = [
                  item.agentName,
                  sessionTimeLabel(item.lastActive, now, strings.time),
                ]
                  .filter(Boolean)
                  .join(' · ');
                const label = [
                  title,
                  detail,
                  item.pinned && strings.drawer.sections.pinned,
                  item.activity !== 'idle' && strings.drawer.activity[item.activity],
                  item.unreadCount > 0 && strings.chat.unreadMessages(item.unreadCount),
                ]
                  .filter(Boolean)
                  .join(', ');
                return (
                  <PressableHighlight
                    key={JSON.stringify([item.agentId, item.threadId])}
                    testID={`recent-session-${item.agentId}-${item.threadId}`}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityHint={hasActions ? strings.a11y.threadActions : undefined}
                    accessibilityState={{ selected: current }}
                    onPress={() => (current ? onClose() : onSelect(item))}
                    onLongPress={
                      hasActions
                        ? () => {
                            haptics.selection();
                            scheduleAfterActions(null);
                            setActionTarget(item);
                            setActionsOpen(true);
                          }
                        : undefined
                    }
                    delayLongPress={350}
                    style={[styles.row, current && { backgroundColor: t.accentSoft }]}
                  >
                    <AgentAvatar
                      name={item.agentName}
                      iconName={item.iconName}
                      iconUrl={item.iconUrl}
                      color={item.color}
                      size={32}
                      fallbackTextSecondary={t.textSecondary}
                    />
                    <View style={styles.text}>
                      <Text
                        numberOfLines={2}
                        style={[typeScale.subheadline, { color: t.textPrimary }]}
                      >
                        {title}
                      </Text>
                      <Text style={[typeScale.footnote, { color: t.textSecondary }]}>{detail}</Text>
                    </View>
                    {current && <Check size={16} color={t.accent} />}
                    {item.pinned && <Pin size={14} color={t.textTertiary} />}
                    {item.activity === 'replying' && <TypingDots compact color={t.accent} />}
                    {item.activity === 'needsAnswer' && <UnreadDot />}
                    {item.unreadCount > 0 && <UnreadBadge count={item.unreadCount} />}
                  </PressableHighlight>
                );
              })}
              {hasMore && (
                <PressableHighlight
                  testID="recent-load-more"
                  accessibilityRole="button"
                  accessibilityLabel={strings.chat.loadMore}
                  onPress={() => {
                    haptics.selection();
                    setVisibleCount(count => count + RECENT_SESSIONS_PAGE_SIZE);
                  }}
                  style={[styles.loadMore, { borderTopColor: t.borderSubtle }]}
                >
                  <Text style={[typeScale.subheadline, { color: t.accent }]}>
                    {strings.chat.loadMore}
                  </Text>
                </PressableHighlight>
              )}
            </ScrollView>
          </Animated.View>
        </GestureHandlerRootView>
      </Modal>
      {hasActions ? (
        <>
          <ActionSheet
            visible={actionsOpen && liveActionTarget !== null}
            title={liveActionTarget ? liveActionTarget.title.trim() || strings.chat.newThread : ''}
            items={actionItems}
            cancelLabel={strings.common.cancel}
            dismissLabel={strings.a11y.closeSheet}
            onClose={() => setActionsOpen(false)}
            onDismissed={handleActionsDismissed}
            testID="recent-actions"
          />
          <TextPrompt
            visible={renameOpen}
            title={strings.drawer.renameTitle}
            defaultValue={renameTarget?.title ?? ''}
            placeholder={renameTarget?.title.trim() || strings.chat.newThread}
            submitLabel={strings.drawer.renameSave}
            cancelLabel={strings.common.cancel}
            dismissLabel={strings.a11y.closeSheet}
            onSubmit={next => {
              if (renameTarget && next !== renameTarget.title) {
                onRename?.(renameTarget, next);
              }
            }}
            onClose={() => setRenameOpen(false)}
            testID="recent-rename"
          />
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center' },
  panel: {
    width: '100%',
    maxWidth: READABLE_MAX_WIDTH,
    borderBottomLeftRadius: radius.sheet,
    borderBottomRightRadius: radius.sheet,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    paddingBottom: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: layout.screenMargin,
    paddingRight: 4,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heading: { flex: 1, ...typeScale.headline },
  scroll: { flexGrow: 0, flexShrink: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: layout.hitTarget,
    gap: 8,
    paddingHorizontal: layout.screenMargin,
    paddingVertical: 8,
  },
  text: { flex: 1, gap: 2 },
  loadMore: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: layout.hitTarget,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  empty: { ...typeScale.body, padding: layout.screenMargin },
});
