import type { StyleProp, TextStyle } from 'react-native';

/** Props shared by the default and iOS read-only selectable text. */
export interface SelectableTextProps {
  text: string;
  style?: StyleProp<TextStyle>;
  testID?: string;
}
