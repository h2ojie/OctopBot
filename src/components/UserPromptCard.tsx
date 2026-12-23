import { Paperclip, Pencil } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SpeakerLabel, type BubbleImage } from '@/components/ChatPieces';
import { CopyButton } from '@/components/CopyButton';
import { IconButton } from '@/components/IconButton';
import { useI18n } from '@/i18n/I18nProvider';
import { RemoteImage } from '@/platform/remote-image';
import { SelectableText } from '@/platform/selectable-text';
import { continuousCorners, radius, scaleType, typeScale, useTokens } from '@/theme';
import { messageTimeLabel } from '@/utils/time-separators';

interface PromptProps {
  text: string;
  images: BubbleImage[];
  attachmentNames: string[];
  textScale: number;
  at?: number;
  now?: number;
  onEdit: (text: string) => void;
  onImage: (image: BubbleImage) => void;
}

export function UserPromptCard({
  text,
  images,
  attachmentNames,
  textScale,
  at,
  now,
  onEdit,
  onImage,
}: PromptProps) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const hasText = text.trim().length > 0;
  const timeLabel = messageTimeLabel(at, now);
  const showMeta = Boolean(timeLabel) || hasText;

  return (
    <View style={styles.container}>
      <SpeakerLabel label={strings.chat.speakerYou} header />
      <View
        testID="chat-user-bubble"
        style={[styles.bubble, { backgroundColor: t.fill, borderColor: t.borderSubtle }]}
      >
        {images.length > 0 ? (
          <View style={styles.images} testID="chat-bubble-images">
            {images.map((image, index) => (
              <Pressable
                key={`${image.uri}-${index}`}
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
        {text ? (
          <SelectableText
            text={text}
            style={[scaleType(typeScale.reading, textScale), styles.text, { color: t.textPrimary }]}
          />
        ) : null}
        {attachmentNames.length > 0 ? (
          <View style={styles.attachments} testID="chat-bubble-attachments">
            {attachmentNames.map((name, index) => (
              <View
                key={`${name}-${index}`}
                style={[
                  styles.attachmentChip,
                  { backgroundColor: t.overlaySubtle, borderColor: t.borderSubtle },
                ]}
              >
                <Paperclip size={13} color={t.textSecondary} />
                <Text
                  numberOfLines={1}
                  ellipsizeMode="middle"
                  style={[typeScale.footnote, styles.attachmentName, { color: t.textSecondary }]}
                >
                  {name}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      {showMeta ? (
        <View
          style={[styles.metaRow, hasText ? styles.metaRowWithActions : styles.metaRowTimeOnly]}
          testID="chat-user-meta"
        >
          {timeLabel ? (
            <Text
              testID="chat-user-time"
              style={[
                typeScale.caption1,
                styles.timestamp,
                hasText ? styles.timestampWithActions : null,
                { color: t.textTertiary },
              ]}
            >
              {timeLabel}
            </Text>
          ) : null}
          {hasText ? (
            <>
              <CopyButton
                text={text}
                label={strings.chat.copyMessage}
                copiedLabel={strings.chat.copied}
                testID="chat-prompt-copy"
                size={32}
              />
              <IconButton
                testID="chat-prompt-edit"
                label={strings.chat.editMessage}
                size={32}
                onPress={() => onEdit(text)}
              >
                <Pencil size={15} color={t.textSecondary} strokeWidth={1.8} />
              </IconButton>
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'stretch',
    alignItems: 'flex-end',
  },
  bubble: {
    alignSelf: 'flex-end',
    maxWidth: '86%',
    borderRadius: radius.bubble,
    ...continuousCorners,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  text: {
    flexShrink: 1,
  },
  images: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  thumb: {
    width: 80,
    height: 80,
    borderRadius: radius.card,
  },
  attachments: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  attachmentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
  },
  attachmentName: {
    flexShrink: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
    marginTop: 2,
  },
  metaRowWithActions: {
    marginRight: -6,
  },
  metaRowTimeOnly: {
    marginRight: 4,
    marginTop: 4,
  },
  timestamp: {
    fontVariant: ['tabular-nums'],
  },
  timestampWithActions: {
    marginRight: 4,
  },
});
