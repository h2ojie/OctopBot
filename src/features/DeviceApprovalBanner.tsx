import { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInUp, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { PressableScale } from '@/components/PressableScale';
import { useAppShell } from '@/features/app-shell-context';
import { useDeviceTools } from '@/features/device-tools-context';
import { useI18n } from '@/i18n/I18nProvider';
import { haptics } from '@/platform/haptics';
import { continuousCorners, layout, motion, radius, typeScale, useTokens } from '@/theme';

const ENTER = FadeInUp.duration(motion.state);
const ENTER_REDUCED = FadeIn.duration(motion.press);
const EXIT = FadeOut.duration(motion.press);

/**
 * App-level surface for device-tool calls that no focused thread is
 * showing (the call came from the web or desktop client, or from a thread
 * that is not on screen). "Review" opens the owning thread, where the inline
 * card asks; when the thread cannot be opened, the banner itself offers
 * Allow and Deny.
 */
export function DeviceApprovalBanner() {
  const tokens = useTokens();
  const { t: strings } = useI18n();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const router = useRouter();
  const { unpresented, approve, cancel } = useDeviceTools();
  const { drawerGroups, getActiveChat } = useAppShell();

  const request = unpresented[0] ?? null;
  const callId = request?.callId ?? null;
  const summary = request?.summary ?? '';
  const title = strings.deviceTools.bannerTitle;

  // Screen readers hear a new request without having to find the banner.
  useEffect(() => {
    if (callId) {
      AccessibilityInfo.announceForAccessibility(`${title}. ${summary}`);
    }
  }, [callId, title, summary]);

  if (!request) {
    return null;
  }

  const threadId = request.threadId;
  const agentId =
    request.agentId ??
    (threadId
      ? (drawerGroups.find(group => group.items.some(item => item.threadId === threadId))
          ?.agentId ?? null)
      : null);
  // A thread already on screen is not opened a second time.
  const canOpen = threadId !== null && agentId !== null && getActiveChat()?.threadId !== threadId;
  const more = unpresented.length - 1;

  const deny = () => {
    haptics.selection();
    cancel(request.callId);
  };
  const primary = () => {
    if (canOpen) {
      haptics.selection();
      router.push({
        pathname: '/chat/[threadId]',
        params: { threadId: 'open', agent: agentId, thread: threadId },
      });
    } else {
      approve(request.callId);
    }
  };

  return (
    <Animated.View
      entering={reduceMotion ? ENTER_REDUCED : ENTER}
      exiting={EXIT}
      pointerEvents="box-none"
      style={[styles.wrap, { top: insets.top + 8 }]}
    >
      <View
        style={[
          styles.card,
          {
            backgroundColor: tokens.surface,
            borderColor: tokens.borderSubtle,
            shadowColor: tokens.shadow,
          },
        ]}
        testID="device-approval-banner"
      >
        <View accessible style={styles.text}>
          <Text style={[styles.title, { color: tokens.textSecondary }]}>{title}</Text>
          <Text style={[styles.summary, { color: tokens.textPrimary }]}>{request.summary}</Text>
          {more > 0 ? (
            <Text style={[styles.more, { color: tokens.textTertiary }]}>
              {strings.deviceTools.bannerMore(more)}
            </Text>
          ) : null}
        </View>
        <View style={styles.actions}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={strings.deviceTools.cancel}
            style={[styles.button, { backgroundColor: tokens.fill }]}
            onPress={deny}
            testID="device-approval-banner-deny"
          >
            <Text style={[styles.buttonLabel, { color: tokens.textPrimary }]}>
              {strings.deviceTools.cancel}
            </Text>
          </PressableScale>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={
              canOpen ? strings.deviceTools.bannerOpen : strings.deviceTools.approve
            }
            style={[styles.button, { backgroundColor: tokens.accent }]}
            onPress={primary}
            testID="device-approval-banner-primary"
          >
            <Text style={[styles.buttonLabel, { color: tokens.textInverse }]}>
              {canOpen ? strings.deviceTools.bannerOpen : strings.deviceTools.approve}
            </Text>
          </PressableScale>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: layout.screenMargin,
    right: layout.screenMargin,
  },
  card: {
    borderRadius: radius.actionCard,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
    shadowOpacity: 1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  text: {
    gap: 2,
  },
  title: {
    ...typeScale.footnote,
  },
  summary: {
    ...typeScale.body,
    fontWeight: '600',
  },
  more: {
    ...typeScale.footnote,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  button: {
    flexGrow: 1,
    flexBasis: 120,
    minHeight: layout.hitTarget,
    borderRadius: radius.field,
    ...continuousCorners,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: {
    ...typeScale.body,
    fontWeight: '600',
    textAlign: 'center',
  },
});
