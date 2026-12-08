import { StyleSheet, View } from 'react-native';

import { BottomSheet } from '@/components/BottomSheet';
import { useI18n } from '@/i18n/I18nProvider';
import { SelectableText } from '@/platform/selectable-text';
import { layout, typeScale, useTokens } from '@/theme';

/**
 * A message's text in a sheet, read-only, where any part of it can be
 * selected and copied. The transcript gives the long press to the message
 * menu, so this is where partial selection lives (Select Text, as in Messages).
 */
export function SelectTextSheet({
  visible,
  text,
  onClose,
  onDismissed,
}: {
  visible: boolean;
  text: string;
  onClose: () => void;
  /** Fired once the sheet has left the screen; the owner can drop the text. */
  onDismissed?: () => void;
}) {
  const t = useTokens();
  const { t: strings } = useI18n();
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      onDismissed={onDismissed}
      dismissLabel={strings.a11y.closeSheet}
      title={strings.chat.selectText}
      scroll
      testID="select-text-sheet"
    >
      <View style={styles.body}>
        <SelectableText
          text={text}
          style={[styles.text, { color: t.textBody }]}
          testID="select-text-body"
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingHorizontal: 20,
    paddingBottom: layout.screenMargin,
  },
  text: {
    ...typeScale.reading,
  },
});
