import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import type { ReactNode } from 'react';

import { PressableScale } from '@/components/PressableScale';
import { continuousCorners, layout, typeScale, useTokens } from '@/theme';

/** Visual chip height; vertical hitSlop brings the target to 44pt. */
const CHIP_HEIGHT = 30;
const CHIP_SLOP = (layout.hitTarget - CHIP_HEIGHT) / 2;

/**
 * The composer's settings strip: one row of compact chips below the field,
 * each showing its current value and opening a sheet. Scrolls sideways on
 * narrow screens instead of wrapping into a second row.
 */
export function ComposerOptionsRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      style={styles.row}
      contentContainerStyle={styles.rowContent}
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      testID="composer-options"
    >
      {children}
    </ScrollView>
  );
}

interface ComposerOptionChipProps {
  icon: ReactNode;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  /** A non-default value is drawn in the accent tint. */
  highlighted?: boolean;
  disabled?: boolean;
  testID?: string;
}

export function ComposerOptionChip({
  icon,
  label,
  accessibilityLabel,
  onPress,
  highlighted = false,
  disabled = false,
  testID,
}: ComposerOptionChipProps) {
  const t = useTokens();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={{ top: CHIP_SLOP, bottom: CHIP_SLOP }}
      onPress={onPress}
      testID={testID}
      style={[
        styles.chip,
        {
          backgroundColor: highlighted ? t.accentSoft : t.fill,
          opacity: disabled ? 0.4 : 1,
        },
      ]}
    >
      <View style={styles.icon}>{icon}</View>
      <Text
        style={[styles.label, { color: highlighted ? t.accent : t.textBody }]}
        numberOfLines={1}
      >
        {label}
      </Text>
      <ChevronDown size={12} color={t.textTertiary} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flex: 1,
  },
  rowContent: {
    gap: 8,
    alignItems: 'center',
    paddingHorizontal: 2,
    paddingVertical: CHIP_SLOP,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: CHIP_HEIGHT,
    flexShrink: 0,
    paddingHorizontal: 10,
    borderRadius: CHIP_HEIGHT / 2,
    ...continuousCorners,
  },
  icon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...typeScale.footnote,
    fontWeight: '500',
  },
});
