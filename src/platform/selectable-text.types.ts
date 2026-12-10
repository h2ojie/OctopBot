import type { ReactNode } from 'react';
import type { StyleProp, TextStyle } from 'react-native';

export interface SelectableTextProps {
  text?: string;
  children?: ReactNode;
  selectable?: boolean;
  style?: StyleProp<TextStyle>;
  testID?: string;
  containsLink?: boolean;
}
