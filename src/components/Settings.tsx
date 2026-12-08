import { StyleSheet, Switch, Text, View } from 'react-native';
import { Check, ChevronRight } from 'lucide-react-native';
import type { ReactNode } from 'react';

import { PressableHighlight } from '@/components/PressableHighlight';
import {
  continuousCorners,
  layout,
  radius,
  typeScale,
  useAccessibilityTextSize,
  useTokens,
} from '@/theme';

/**
 * iOS inset-grouped settings anatomy (HIG "Lists and tables"):
 *
 * - `SettingsSection` — footnote label above a rounded card on `surface`
 * - `SettingsRow`     — 44pt+ row: title, optional trailing value, and a
 *                       checkmark (selection) or chevron (navigation);
 *                       separators inset to the text edge
 *
 * All colors arrive via tokens — nothing is hardcoded here.
 */
export function SettingsSection({
  title,
  footer,
  footerTone = 'plain',
  children,
}: {
  title?: string;
  footer?: string;
  /** `danger` for a footer that reports a failed action. */
  footerTone?: 'plain' | 'danger';
  children: ReactNode;
}) {
  const t = useTokens();
  return (
    <View style={styles.section}>
      {title ? (
        <Text accessibilityRole="header" style={[styles.sectionLabel, { color: t.textTertiary }]}>
          {title}
        </Text>
      ) : null}
      <View style={[styles.group, { backgroundColor: t.surface, borderColor: t.borderSubtle }]}>
        {children}
      </View>
      {footer ? (
        <Text
          accessibilityLiveRegion={footerTone === 'danger' ? 'polite' : undefined}
          style={[
            styles.sectionFooter,
            { color: footerTone === 'danger' ? t.danger : t.textTertiary },
          ]}
        >
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

interface SettingsRowProps {
  title: string;
  /** Trailing secondary text (current value). */
  value?: string;
  /** Selection lists: shows a trailing checkmark and reports `selected`. */
  selected?: boolean;
  /** Navigation rows: shows a trailing chevron. */
  disclosure?: boolean;
  /** Destructive action: centered title in the danger color. */
  destructive?: boolean;
  /**
   * Action row (e.g. Run now): accent, semibold title so it reads as a
   * command rather than a value, also under the monochrome ink palette.
   */
  action?: boolean;
  /** Pending or unavailable: not tappable, title receded. */
  disabled?: boolean;
  /** The last row of a group draws no separator. */
  last?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function SettingsRow({
  title,
  value,
  selected,
  disclosure,
  destructive,
  action,
  disabled,
  last,
  onPress,
  testID,
}: SettingsRowProps) {
  const t = useTokens();
  const isChoice = selected !== undefined;
  // At accessibility sizes the value moves under the title (iOS Settings).
  const stacked = useAccessibilityTextSize() && !!value;
  const titleColor = disabled
    ? t.textTertiary
    : destructive
      ? t.danger
      : action
        ? t.accent
        : t.textBody;
  const a11y = {
    accessibilityRole: isChoice
      ? ('radio' as const)
      : onPress
        ? ('button' as const)
        : ('text' as const),
    accessibilityState: isChoice ? { selected, disabled } : disabled ? { disabled } : undefined,
    accessibilityLabel: value ? `${title}, ${value}` : title,
    testID,
  };

  const body = (
    <View
      style={[styles.rowBody, { borderBottomColor: t.separator }, last ? styles.rowBodyLast : null]}
    >
      <View style={stacked ? styles.rowTextStacked : styles.rowText}>
        <Text
          style={[
            styles.rowTitle,
            { color: titleColor },
            destructive ? styles.rowTitleCentered : null,
            action ? styles.rowTitleAction : null,
          ]}
        >
          {title}
        </Text>
        {value ? (
          <Text
            style={[
              styles.rowValue,
              stacked ? styles.rowValueStacked : null,
              { color: t.textSecondary },
            ]}
            numberOfLines={stacked ? undefined : 1}
            ellipsizeMode="middle"
          >
            {value}
          </Text>
        ) : null}
      </View>
      {selected ? <Check size={20} strokeWidth={2.5} color={t.accent} /> : null}
      {disclosure ? <ChevronRight size={18} color={t.textPlaceholder} /> : null}
    </View>
  );

  // An info-only row is a plain element: a disabled Pressable would make
  // screen readers announce it as dimmed.
  if (!onPress) {
    return (
      <View accessible {...a11y} style={styles.row}>
        {body}
      </View>
    );
  }
  return (
    <PressableHighlight
      {...a11y}
      disabled={disabled === true}
      highlightInset="inset"
      highlightRadius={radius.field}
      onPress={onPress}
      style={styles.row}
    >
      {body}
    </PressableHighlight>
  );
}

/**
 * Toggle row: same anatomy as `SettingsRow`, trailing `Switch` instead of
 * a value/chevron. Switch colors follow the Automation job-row idiom.
 */
export function SettingsSwitchRow({
  title,
  value,
  onValueChange,
  last = false,
  testID,
}: {
  title: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  /** The last row of a group draws no separator (mirrors `SettingsRow`). */
  last?: boolean;
  testID?: string;
}) {
  const t = useTokens();
  return (
    <View style={styles.row} testID={testID}>
      <View
        style={[
          styles.rowBody,
          { borderBottomColor: t.separator },
          last ? styles.rowBodyLast : null,
        ]}
      >
        <Text style={[styles.rowTitle, { color: t.textBody }]}>{title}</Text>
        <Switch
          accessibilityRole="switch"
          accessibilityLabel={title}
          value={value}
          onValueChange={onValueChange}
          trackColor={{ true: t.accent, false: t.overlayPressed }}
          thumbColor={t.surfaceRaised}
          ios_backgroundColor={t.overlayPressed}
          testID={testID ? `${testID}-switch` : undefined}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 6,
  },
  sectionLabel: {
    ...typeScale.footnote,
    paddingHorizontal: layout.screenMargin,
  },
  sectionFooter: {
    ...typeScale.footnote,
    paddingHorizontal: layout.screenMargin,
  },
  group: {
    borderRadius: radius.card,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  row: {
    paddingLeft: layout.screenMargin,
  },
  rowBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: layout.rowMinHeight,
    paddingRight: layout.screenMargin,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowBodyLast: {
    borderBottomWidth: 0,
  },
  rowText: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowTextStacked: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    ...typeScale.body,
    flexShrink: 1,
    flexGrow: 1,
  },
  rowTitleCentered: {
    textAlign: 'center',
    fontWeight: '500',
  },
  rowTitleAction: {
    fontWeight: '600',
  },
  rowValue: {
    ...typeScale.body,
    flexShrink: 1,
    textAlign: 'right',
  },
  rowValueStacked: {
    textAlign: 'auto',
  },
});
