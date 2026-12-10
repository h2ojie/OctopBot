import { StyleSheet, Text, TextInput } from 'react-native';
import type { SelectableTextProps } from '@/platform/selectable-text.types';

/** UITextView supports range selection. Linked paragraphs stay in RN Text
 * so tapping an inline link still runs the app's URL confirmation. */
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
