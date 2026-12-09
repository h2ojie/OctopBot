import { useState } from 'react';
import { Pressable, useWindowDimensions, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronDown, ChevronUp, CornerDownLeft, Pencil, X } from 'lucide-react-native';

import { IconButton } from '@/components/IconButton';
import type { QueuedMessage } from '@/core/chat/message-queue';
import { continuousCorners, layout, radius, typeScale, useTheme } from '@/theme';

/**
 * Drafts waiting above the composer, matching the web console: steer the
 * draft into the running reply, edit it back into the field, or drop it.
 */
export function QueuedDrafts({
  items,
  title,
  steerLabel,
  editLabel,
  cancelLabel,
  canSteer,
  onSteer,
  onEdit,
  onCancel,
}: {
  items: QueuedMessage[];
  title: string;
  steerLabel: string;
  editLabel: string;
  cancelLabel: string;
  canSteer: boolean;
  onSteer: (id: string) => void;
  onEdit: (id: string) => void;
  onCancel: (id: string) => void;
}) {
  const { tokens: t } = useTheme();
  const [expanded, setExpanded] = useState(true);
  const { height } = useWindowDimensions();
  const Chevron = expanded ? ChevronUp : ChevronDown;
  if (items.length === 0) {
    return null;
  }
  return (
    <View style={styles.wrap}>
      <Pressable
        testID="queue-toggle"
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(value => !value)}
        style={styles.toggle}
      >
        <Text style={[styles.title, { color: t.textSecondary }]}>
          {title} · {items.length}
        </Text>
        <Chevron size={16} color={t.textSecondary} />
      </Pressable>
      {expanded ? (
        <ScrollView
          style={[styles.list, { maxHeight: height * 0.19 }]}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        >
          {items.map((item, index) => {
            const testID = `chat-queued-${index}`;
            const names = (item.attachments ?? [])
              .map(attachment => attachment.filename ?? attachment.workspace_path)
              .filter(name => name.length > 0);
            const label = [item.text, ...names].filter(part => part.length > 0).join('\n');
            return (
              <View key={item.id} testID={testID} style={[styles.row, { backgroundColor: t.fill }]}>
                <Text style={[styles.body, { color: t.textSecondary }]} numberOfLines={2}>
                  {label}
                </Text>
                <IconButton
                  disabled={!canSteer}
                  label={steerLabel}
                  testID={`${testID}-steer`}
                  size={layout.hitTarget}
                  onPress={() => onSteer(item.id)}
                >
                  <CornerDownLeft size={18} color={t.accent} />
                </IconButton>
                <IconButton
                  label={editLabel}
                  testID={`${testID}-edit`}
                  size={layout.hitTarget}
                  onPress={() => onEdit(item.id)}
                >
                  <Pencil size={18} color={t.textSecondary} />
                </IconButton>
                <IconButton
                  label={cancelLabel}
                  testID={`${testID}-cancel`}
                  size={layout.hitTarget}
                  onPress={() => onCancel(item.id)}
                >
                  <X size={18} color={t.textTertiary} />
                </IconButton>
              </View>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: 'row', alignItems: 'center', minHeight: layout.hitTarget },
  wrap: {
    paddingHorizontal: 12,
    paddingTop: 8,
    gap: 4,
  },
  title: {
    ...typeScale.caption1,
    paddingHorizontal: 4,
  },
  list: {
    flexGrow: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: layout.hitTarget,
    borderRadius: radius.card,
    ...continuousCorners,
    marginBottom: 6,
    paddingLeft: 12,
  },
  body: {
    ...typeScale.footnote,
    flex: 1,
  },
});
