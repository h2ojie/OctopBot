import { StyleSheet } from 'react-native';
import type { ReactNode } from 'react';

import { PressableScale } from '@/components/PressableScale';
import { continuousCorners, layout, useTokens } from '@/theme';

interface IconButtonProps {
  /** Localized label — icon-only buttons are invisible to VoiceOver without one. */
  label: string;
  onPress?: () => void;
  children: ReactNode;
  /**
   * Visual frame in points. The touch target is always at least 44pt: a
   * smaller frame is padded out with hitSlop instead of growing the glyph.
   */
  size?: number;
  testID?: string;
  disabled?: boolean;
  /** Work is in flight (a stop being confirmed, speech being transcribed). */
  busy?: boolean;
  /**
   * On/off state for toggle buttons, announced by VoiceOver / TalkBack.
   * Leave undefined for plain actions.
   */
  selected?: boolean;
}

/** Icon-only button with a guaranteed 44pt touch target and circular highlight on press. */
export function IconButton({
  label,
  onPress,
  children,
  size = layout.hitTarget,
  testID,
  disabled,
  busy,
  selected,
}: IconButtonProps) {
  const t = useTokens();
  const slop = Math.max(0, (layout.hitTarget - size) / 2);
  const corner = size / 2;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={
        busy || selected !== undefined
          ? { ...(busy ? { busy: true } : {}), ...(selected !== undefined ? { selected } : {}) }
          : undefined
      }
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      hitSlop={slop}
      scaleTo={0.9}
      dimTo={0.65}
      highlightColor={t.overlayPressed}
      highlightRadius={corner}
      style={[styles.frame, continuousCorners, { width: size, height: size, borderRadius: corner }]}
    >
      {children}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
