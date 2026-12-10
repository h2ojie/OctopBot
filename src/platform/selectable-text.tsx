import { Text } from 'react-native';
import type { SelectableTextProps } from '@/platform/selectable-text.types';

/** Native selection stays on the formatted paragraph, including its inline links. */
export function SelectableText({
  text,
  children,
  selectable = true,
  style,
  testID,
}: SelectableTextProps) {
  return (
    <Text selectable={selectable} style={style} testID={testID}>
      {text ?? children}
    </Text>
  );
}
