import { ChevronDown, ChevronUp, Paperclip, Pencil } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { IconButton } from '@/components/IconButton';
import { SelectableText } from '@/platform/selectable-text';
import { CopyButton } from '@/components/CopyButton';
import type { BubbleImage } from '@/components/ChatPieces';
import { useI18n } from '@/i18n/I18nProvider';
import { RemoteImage } from '@/platform/remote-image';
import { continuousCorners, layout, radius, scaleType, typeScale, useTokens } from '@/theme';

interface PromptProps {
  text: string;
  images: BubbleImage[];
  attachmentNames: string[];
  textScale: number;
  expanded: boolean;
  onToggle: () => void;
  onEdit: (text: string) => void;
  onImage: (image: BubbleImage) => void;
}

export function UserPromptCard({
  text,
  images,
  attachmentNames,
  textScale,
  expanded,
  onToggle,
  onEdit,
  onImage,
}: PromptProps) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const { height } = useWindowDimensions();
  const names = [...images.map(image => image.label), ...attachmentNames];
  const preview = [text, ...names].filter(Boolean).join(' · ');
  const countLabel = names.length ? strings.attachments.count(names.length) : undefined;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: t.fill, borderColor: t.borderSubtle, maxHeight: height * 0.42 },
      ]}
    >
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={[strings.chat.speakerYou, preview, countLabel]
            .filter(Boolean)
            .join(', ')}
          testID="chat-user-bubble"
          onPress={onToggle}
          style={styles.summary}
        >
          <Text
            numberOfLines={expanded ? 1 : 2}
            style={[
              scaleType(typeScale.subheadline, textScale),
              styles.preview,
              { color: t.textPrimary },
            ]}
          >
            {expanded ? strings.chat.speakerYou : preview}
          </Text>
          {!expanded && countLabel ? (
            <View
              style={styles.count}
              accessibilityLabel={countLabel}
              testID="chat-prompt-attachment-count"
            >
              <Paperclip size={14} color={t.textSecondary} />
              <Text style={[typeScale.caption1, { color: t.textSecondary }]}>{names.length}</Text>
            </View>
          ) : null}
          <Chevron size={16} color={t.textSecondary} />
        </Pressable>
        {expanded && text.trim().length > 0 ? (
          <>
            <IconButton
              testID="chat-prompt-edit"
              label={strings.chat.editMessage}
              onPress={() => onEdit(text)}
            >
              <Pencil size={16} color={t.textSecondary} />
            </IconButton>
            <CopyButton
              text={text}
              label={strings.chat.copyMessage}
              copiedLabel={strings.chat.copied}
              testID="chat-prompt-copy"
              size={layout.hitTarget}
            />
          </>
        ) : null}
      </View>
      {expanded ? (
        <ScrollView
          testID="chat-prompt-expanded"
          nestedScrollEnabled
          directionalLockEnabled
          bounces={false}
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.scroll}
          contentContainerStyle={styles.body}
        >
          {text ? (
            <SelectableText
              text={text}
              style={[scaleType(typeScale.reading, textScale), { color: t.textBody }]}
            />
          ) : null}
          {images.length ? (
            <View style={styles.images} testID="chat-bubble-images">
              {images.map((image, index) => (
                <Pressable
                  key={index}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={image.label}
                  onPress={() => onImage(image)}
                  testID={`chat-bubble-image-${index}`}
                >
                  <RemoteImage
                    uri={image.uri}
                    headers={image.headers}
                    contentFit="cover"
                    style={styles.thumb}
                  />
                </Pressable>
              ))}
            </View>
          ) : null}
          {attachmentNames.map((name, index) => (
            <Text key={index} style={[typeScale.footnote, { color: t.textSecondary }]}>
              {name}
            </Text>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.card,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  header: { flexDirection: 'row', alignItems: 'center' },
  count: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 0 },
  summary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: layout.hitTarget,
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  preview: { flex: 1, fontWeight: '500' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: 12, paddingBottom: 12, gap: 8 },
  images: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  thumb: { width: 72, height: 72, borderRadius: radius.card },
});
