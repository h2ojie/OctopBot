import { Text } from 'react-native';
import type { SelectableTextProps } from '@/platform/selectable-text.types';

// Android's selectable TextView handles link taps and range selection together.
export const ISOLATE_LINKED_PARAGRAPHS = false;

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
