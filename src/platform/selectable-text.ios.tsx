import { StyleSheet, Text, TextInput } from 'react-native';
import type { SelectableTextProps } from '@/platform/selectable-text.types';

// UITextView supports range selection but does not dispatch presses to nested
// RN Text links. Keep only the linked paragraph in RN's copy-enabled Text.
export const ISOLATE_LINKED_PARAGRAPHS = true;

export function SelectableText({
  text,
  children,
  style,
  testID,
  selectable = true,
  containsLink,
}: SelectableTextProps) {
  if (!selectable || containsLink) {
    return (
      <Text selectable={selectable} style={style} testID={testID}>
        {text ?? children}
      </Text>
    );
  }
  return (
    <TextInput
      editable={false}
      multiline
      scrollEnabled={false}
      dataDetectorTypes="none"
      accessibilityRole="text"
      value={text}
      style={[styles.reset, style]}
      testID={testID}
    >
      {children}
    </TextInput>
  );
}
const styles = StyleSheet.create({ reset: { padding: 0, margin: 0 } });
