import { StyleSheet, TextInput } from 'react-native';

import type { SelectableTextProps } from '@/platform/selectable-text.types';

/**
 * iOS read-only text in which any part can be selected and copied.
 *
 * A selectable `Text` on iOS offers Copy for the whole string only. A
 * non-editable multiline `TextInput` is a `UITextView`, which keeps the
 * system's own range selection, handles, loupe and edit menu while refusing
 * input. It does not scroll on its own, so a surrounding scroll view moves it.
 */
export function SelectableText({ text, style, testID }: SelectableTextProps) {
  return (
    <TextInput
      value={text}
      editable={false}
      multiline
      scrollEnabled={false}
      style={[styles.reset, style]}
      testID={testID}
    />
  );
}

const styles = StyleSheet.create({
  // UITextView brings its own insets; the text should sit where a Text would.
  reset: {
    padding: 0,
    margin: 0,
  },
});
