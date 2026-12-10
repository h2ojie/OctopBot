import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';

import { LogoHeader } from '@/components/icons';
import { PressableScale } from '@/components/PressableScale';
import { useI18n } from '@/i18n/I18nProvider';
import { layout, typeScale, useTokens } from '@/theme';

export interface HeaderTitleProps {
  title?: string;
  titleIcon?: ReactNode;
  subtitle?: string;
  statusColor?: string;
  onTitlePress?: () => void;
}

/** The gesture belongs to the title alone; the menu and transcript retain their own touches. */
export function HeaderTitle({
  title,
  titleIcon,
  subtitle,
  statusColor,
  onTitlePress,
}: HeaderTitleProps) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const pull = usePanGesture({
    enabled: !!onTitlePress,
    activeOffsetY: 24,
    failOffsetX: [-20, 20],
    // The native recognizer enforces both bounds before activation. Android
    // resets translation to zero as it enters the active state.
    onActivate: () => {
      'worklet';
      if (onTitlePress) scheduleOnRN(onTitlePress);
    },
  });
  const content = (
    <View style={styles.row}>
      {titleIcon}
      <View style={styles.stack}>
        <View style={styles.line}>
          {title ? (
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={[typeScale.headline, styles.shrink, { color: t.textPrimary }]}
            >
              {title}
            </Text>
          ) : (
            <View accessible accessibilityLabel={strings.appName}>
              <LogoHeader width={60} height={20} color={t.textBody} />
            </View>
          )}
          {onTitlePress ? <ChevronDown size={14} color={t.textTertiary} /> : null}
        </View>
        {subtitle ? (
          <View style={styles.line}>
            {statusColor ? <View style={[styles.dot, { backgroundColor: statusColor }]} /> : null}
            <Text
              numberOfLines={1}
              style={[typeScale.footnote, styles.shrink, { color: t.textSecondary }]}
            >
              {subtitle}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
  if (!onTitlePress) return content;
  return (
    <GestureDetector gesture={pull}>
      <PressableScale
        testID="header-recent-sessions"
        accessibilityRole="button"
        accessibilityLabel={[title || strings.appName, subtitle, strings.chat.recentSessions]
          .filter(Boolean)
          .join(', ')}
        style={styles.button}
        onPress={onTitlePress}
      >
        {content}
      </PressableScale>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
    gap: 6,
  },
  stack: { flexShrink: 1, alignItems: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  shrink: { flexShrink: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  button: {
    flexShrink: 1,
    minHeight: layout.hitTarget,
    minWidth: layout.hitTarget,
    justifyContent: 'center',
  },
});
