import { Text } from 'react-native';

import type { SelectableTextProps } from '@/platform/selectable-text.types';

/**
 * Read-only text in which any part can be selected and copied.
 *
 * Android's selectable `Text` already gives selection handles over a range,
 * so the default target needs nothing more. iOS does not — a selectable
 * `Text` there only copies the whole string — see `selectable-text.ios.tsx`.
 */
export function SelectableText({ text, style, testID }: SelectableTextProps) {
  return (
    <Text selectable style={style} testID={testID}>
      {text}
    </Text>
  );
}
