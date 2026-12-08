import { StyleSheet, View } from 'react-native';

import { BottomSheet } from '@/components/BottomSheet';
import { ListGroup, ListRow } from '@/components/List';
import type { ConversationMode } from '@/core/api/types';
import { CONVERSATION_MODES } from '@/core/composer/conversation-mode';
import { ConversationModeIcon } from '@/features/conversation-mode-icon';
import { useI18n } from '@/i18n/I18nProvider';
import { haptics } from '@/platform/haptics';
import { layout, useTokens } from '@/theme';

/** Ask / Plan / Craft chooser; a pick applies and closes the sheet. */
export function ConversationModeSheet({
  visible,
  onClose,
  mode,
  onSelect,
}: {
  visible: boolean;
  onClose: () => void;
  mode: ConversationMode | null;
  onSelect: (mode: ConversationMode) => void;
}) {
  const t = useTokens();
  const { t: strings } = useI18n();
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissLabel={strings.a11y.closeSheet}
      title={strings.composer.modeTitle}
      subtitle={strings.composer.modeHint}
      scroll
      testID="mode-sheet"
    >
      <View style={styles.body}>
        <ListGroup>
          {CONVERSATION_MODES.map((option, index) => (
            <ListRow
              key={option}
              title={strings.composer.modes[option]}
              subtitle={strings.composer.modeHints[option]}
              leading={<ConversationModeIcon mode={option} size={20} color={t.textSecondary} />}
              selected={mode === option}
              last={index === CONVERSATION_MODES.length - 1}
              testID={`mode-option-${option}`}
              onPress={() => {
                haptics.selection();
                if (option !== mode) {
                  onSelect(option);
                }
                onClose();
              }}
            />
          ))}
        </ListGroup>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: 4,
    paddingBottom: 8,
  },
});
