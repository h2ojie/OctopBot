import { useState } from 'react';
import { Alert, StyleSheet, Text } from 'react-native';
import { Pin } from 'lucide-react-native';

import { ActionSheet } from '@/platform/action-sheet';
import type { DrawerThread } from '@/components/AppDrawer';
import { PressableHighlight } from '@/components/PressableHighlight';
import { UnreadBadge } from '@/components/UnreadBadge';
import { useI18n } from '@/i18n/I18nProvider';
import { haptics } from '@/platform/haptics';
import { continuousCorners, layout, radius, typeScale, useTokens } from '@/theme';

interface DrawerThreadRowProps {
  thread: DrawerThread;
  title: string;
  onOpen: () => void;
  onPin: () => void;
  /**
   * Asks for the rename prompt. The drawer owns it, so a list that refilters
   * underneath cannot take it away mid-edit.
   */
  onRename: () => void;
  onDelete: () => void;
  /** The long-press menu is about to open (the drawer drops the search keyboard). */
  onActionsOpen: () => void;
}

/**
 * Drawer task-tree child. Actions live behind a long-press menu — no swipe
 * buttons: a row this narrow cannot carry two 88pt action panels without the
 * title disappearing behind them, and a menu is one consistent gesture on every
 * platform.
 */
export function DrawerThreadRow({
  thread,
  title,
  onOpen,
  onPin,
  onRename,
  onDelete,
  onActionsOpen,
}: DrawerThreadRowProps) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const [actionsOpen, setActionsOpen] = useState(false);

  const confirmDelete = () => {
    haptics.notify('warning');
    Alert.alert(strings.drawer.deleteThreadTitle, strings.drawer.deleteThreadMessage, [
      { text: strings.common.cancel, style: 'cancel' },
      {
        text: strings.drawer.deleteThread,
        style: 'destructive',
        onPress: () => {
          haptics.impact('medium');
          onDelete();
        },
      },
    ]);
  };

  return (
    <>
      <PressableHighlight
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={strings.a11y.threadActions}
        testID={`drawer-thread-${thread.threadId}`}
        highlightInset="flush"
        highlightRadius={radius.card}
        style={[styles.childRow, { backgroundColor: t.bg }]}
        onPress={onOpen}
        onLongPress={() => {
          haptics.selection();
          onActionsOpen();
          setActionsOpen(true);
        }}
        delayLongPress={350}
      >
        {thread.pinned ? <Pin size={14} color={t.textTertiary} /> : null}
        <Text
          style={[styles.childName, { color: t.textBody }]}
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {title}
        </Text>
        {thread.unreadCount > 0 ? <UnreadBadge count={thread.unreadCount} /> : null}
      </PressableHighlight>

      <ActionSheet
        visible={actionsOpen}
        title={title}
        items={[
          {
            label: thread.pinned ? strings.drawer.unpin : strings.drawer.pin,
            onPress: () => {
              haptics.selection();
              onPin();
            },
          },
          {
            label: strings.drawer.rename,
            // Deferred like delete: the prompt must not race the sheet out.
            onPress: () => {
              setTimeout(onRename, 0);
            },
          },
          {
            label: strings.drawer.deleteThread,
            destructive: true,
            // Defer past the sheet dismissal so the confirmation is not dropped.
            onPress: () => {
              setTimeout(confirmDelete, 0);
            },
          },
        ]}
        cancelLabel={strings.common.cancel}
        dismissLabel={strings.a11y.closeSheet}
        onClose={() => setActionsOpen(false)}
        testID="thread-actions"
      />
    </>
  );
}

const styles = StyleSheet.create({
  childRow: {
    // Align with AppDrawer group label (12 pad + 20 avatar + 8 gap = 40).
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: layout.hitTarget,
    paddingLeft: 40,
    paddingRight: 12,
    justifyContent: 'flex-start',
    // The long press highlights the whole row; rounded like the group rows
    // above it, otherwise the fill reads as a hard-cut band.
    borderRadius: radius.card,
    ...continuousCorners,
  },
  childName: {
    ...typeScale.subheadline,
    flexShrink: 1,
  },
});
