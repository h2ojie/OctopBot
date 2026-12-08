import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { Svg, Path, Rect } from 'react-native-svg';
import { File, X } from 'lucide-react-native';

import { IconButton } from '@/components/IconButton';
import { IconMic } from '@/components/icons';
import { AttachButton } from '@/platform/attach-button';
import type { AttachSource, PendingAttachment } from '@/core/api/attachments';
import type { TurnAttachment } from '@/core/api/types';
import { useVoiceInput } from '@/features/useVoiceInput';
import { useI18n } from '@/i18n/I18nProvider';
import { INPUT_TEXT_METRICS } from '@/platform/font-metrics';
import { haptics } from '@/platform/haptics';
import { RemoteImage } from '@/platform/remote-image';
import { EASE_OUT, continuousCorners, layout, motion, radius, typeScale, useTokens } from '@/theme';
import { SYSTEM_CHROME } from '@/platform/system-chrome';

interface ChatInputProps {
  /**
   * Composing state swaps the stop/send button (per design). Attachments
   * are the already-uploaded chips; omitted for a text-only send.
   */
  /**
   * Return false to keep the draft in the field (the queue is full).
   * Anything else clears the field.
   */
  onSend?: (text: string, attachments?: TurnAttachment[]) => void | boolean;
  /** Leading + opens a source chooser, then calls this. Omit to hide the button. */
  onPickImages?: (source: AttachSource) => void;
  /** Chips above the field; the screen owns upload state. */
  pendingAttachments?: PendingAttachment[];
  onRemovePending?: (id: string) => void;
  /** Shown while a turn is streaming — cancels the active turn. */
  onStop?: () => void;
  /**
   * A reply is running. The field stays editable and send still sends (the
   * screen queues the draft). Stop takes the trailing slot while the field
   * is empty and sits beside send once something is typed.
   */
  streaming?: boolean;
  /** When false the send glyph is dimmed; the field still accepts text. */
  canSend?: boolean;
  /** Seeds the field as an editable draft (suggestion-pill templates) and
   * focuses it so the user can complete the prompt before sending. */
  initialText?: string;
  /**
   * Puts text back into the field. `token` changes on every restore so the
   * same words can return twice.
   */
  restoreToken?: number;
  restoreText?: string;
}

// Module scope: layout-animation builders are not rebuilt per render. Only
// an entrance — an exiting glyph would hold its slot and shove the field.
const SWAP_IN = FadeIn.duration(motion.press).easing(EASE_OUT);

/** Visual frame of the trailing glyph button; hitSlop makes it 44pt. */
const GLYPH_FRAME = 28;

/** Body line height from the type scale — the field's only growth unit. */
const LINE_HEIGHT = typeScale.body.lineHeight ?? 22;
/** Vertical breathing room inside the text box, above and below the line. */
const INPUT_PAD_V = 3;

// Android's EditText font padding is opted out behind the platform wrapper
// (src/platform/font-metrics.ts) — inside the fixed-height pill it is what
// clips the placeholder.

/**
 * Chat composer: field + mic / send / stop. Voice uses hybrid STT
 * (system dictation by default; cloud upload when `active.stt` is set).
 * Attach opens the platform chooser (system menu on iOS, action sheet elsewhere).
 */
export function ChatInput({
  onSend,
  onStop,
  streaming = false,
  canSend = true,
  onPickImages,
  pendingAttachments,
  onRemovePending,
  initialText,
  restoreToken = 0,
  restoreText = '',
}: ChatInputProps) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const reduceMotion = useReducedMotion();
  const [text, setText] = useState(initialText ?? '');
  const [appliedRestore, setAppliedRestore] = useState(0);
  const baseBeforeVoice = useRef('');
  // A withdrawn or edited draft comes back through a new token. Adjusting
  // state during render is how a prop change resets the field without an effect.
  if (restoreToken !== appliedRestore) {
    setAppliedRestore(restoreToken);
    if (restoreToken !== 0) {
      setText(restoreText);
    }
  }
  useEffect(() => {
    if (restoreToken === 0) {
      return;
    }
    baseBeforeVoice.current = restoreText;
  }, [restoreToken, restoreText]);
  const pending = pendingAttachments ?? [];
  const hasPending = pending.length > 0;
  const uploading = pending.some(item => item.status === 'uploading');
  const failed = pending.some(item => item.status === 'failed');
  // Chips make the message sendable without text; a text-only send is only
  // allowed when there are no chips, and nothing sends while one is in flight.
  const composing = text.trim().length > 0 || hasPending;
  const attachmentsReady = !uploading && !failed;

  const mergeVoice = (spoken: string, interim: boolean) => {
    const base = baseBeforeVoice.current;
    const joined = base ? `${base}${base.endsWith(' ') || !spoken ? '' : ' '}${spoken}` : spoken;
    setText(joined);
    if (!interim) {
      baseBeforeVoice.current = joined;
    }
  };

  const voice = useVoiceInput({
    onStart: () => {
      baseBeforeVoice.current = text;
    },
    onInterim: spoken => {
      mergeVoice(spoken, true);
    },
    onText: spoken => {
      mergeVoice(spoken, false);
    },
  });

  const submit = () => {
    if (!composing || !canSend || !attachmentsReady || voice.busy) {
      return;
    }
    haptics.impact('light');
    const ready = pending.flatMap(item => (item.attachment ? [item.attachment] : []));
    const accepted = onSend?.(text.trim(), ready.length > 0 ? ready : undefined);
    if (accepted === false) {
      return;
    }
    setText('');
    baseBeforeVoice.current = '';
  };

  const stop = () => {
    haptics.impact('medium');
    onStop?.();
  };

  const onMic = () => {
    haptics.impact('light');
    voice.toggle();
  };

  const swapEntering = reduceMotion ? undefined : SWAP_IN;

  const trailing = (() => {
    // While a reply runs, typed text still gets a send button; stop moves
    // beside it so cancelling stays one tap away.
    if (streaming && (!composing || voice.busy)) {
      return (
        <Animated.View key="stop" entering={swapEntering}>
          <IconButton
            label={strings.a11y.stop}
            testID="composer-stop"
            size={GLYPH_FRAME}
            onPress={stop}
          >
            <View style={[styles.sendDisc, { backgroundColor: t.textPrimary }]}>
              <StopGlyph color={t.textInverse} />
            </View>
          </IconButton>
        </Animated.View>
      );
    }
    if (voice.busy) {
      return (
        <Animated.View key="mic-active" entering={swapEntering}>
          <IconButton
            label={strings.a11y.voice}
            testID="composer-voice"
            size={GLYPH_FRAME}
            onPress={onMic}
          >
            <View style={[styles.sendDisc, { backgroundColor: t.danger }]}>
              <IconMic width={16} height={16} color={t.textInverse} />
            </View>
          </IconButton>
        </Animated.View>
      );
    }
    if (composing) {
      return (
        <Animated.View key="send" entering={swapEntering} style={styles.trailingPair}>
          {streaming ? (
            <IconButton
              label={strings.a11y.stop}
              testID="composer-stop"
              size={GLYPH_FRAME}
              onPress={stop}
            >
              <View style={[styles.sendDisc, { backgroundColor: t.fill }]}>
                <StopGlyph color={t.textPrimary} />
              </View>
            </IconButton>
          ) : null}
          <IconButton
            label={strings.a11y.send}
            testID="composer-send"
            size={GLYPH_FRAME}
            disabled={!canSend || !attachmentsReady}
            onPress={submit}
          >
            <View
              style={[
                styles.sendDisc,
                { backgroundColor: t.accent, opacity: canSend && attachmentsReady ? 1 : 0.4 },
              ]}
            >
              <SendGlyph color={t.textInverse} />
            </View>
          </IconButton>
        </Animated.View>
      );
    }
    if (!voice.supported) {
      return null;
    }
    return (
      <Animated.View key="mic" entering={swapEntering}>
        <IconButton
          label={strings.a11y.voice}
          testID="composer-voice"
          size={GLYPH_FRAME}
          onPress={onMic}
        >
          <IconMic width={22} height={22} color={t.textSecondary} />
        </IconButton>
      </Animated.View>
    );
  })();

  return (
    <View
      style={[
        styles.card,
        SYSTEM_CHROME
          ? null
          : { backgroundColor: t.surface, shadowColor: t.shadow, shadowOpacity: 1 },
        SYSTEM_CHROME ? styles.cardSystem : null,
      ]}
    >
      {hasPending ? (
        <ScrollView
          horizontal
          style={styles.chips}
          contentContainerStyle={styles.chipsContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        >
          {pending.map(item => (
            <PendingChip
              key={item.id}
              item={item}
              removeLabel={strings.attachments.remove}
              statusLabel={
                item.status === 'uploading'
                  ? strings.attachments.uploading
                  : item.status === 'failed'
                    ? strings.attachments.failed
                    : undefined
              }
              onRemove={onRemovePending}
            />
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.bar}>
        {onPickImages ? <AttachButton onPick={onPickImages} disabled={voice.busy} /> : null}
        <View
          style={[
            styles.inputWrap,
            SYSTEM_CHROME ? styles.inputWrapSystem : null,
            SYSTEM_CHROME ? { backgroundColor: t.fill } : null,
          ]}
        >
          <TextInput
            style={[styles.input, { color: t.textBody }]}
            // Android reserves extra font padding above and below the line, so
            // the box measured for one line is taller than the line itself and
            // the placeholder gets clipped. The prop is native-only and missing
            // from RN's TS types.
            {...INPUT_TEXT_METRICS}
            placeholder={
              voice.recording
                ? strings.voice.listening
                : voice.transcribing
                  ? strings.voice.transcribing
                  : streaming
                    ? strings.chat.queuePlaceholder
                    : strings.chatHome.inputPlaceholder
            }
            placeholderTextColor={t.textPlaceholder}
            selectionColor={t.accent}
            value={text}
            onChangeText={setText}
            multiline
            returnKeyType="send"
            submitBehavior="submit"
            autoFocus={!!initialText}
            editable={!voice.busy}
            onSubmitEditing={submit}
            testID="composer-input"
          />
        </View>
        {trailing ? <View style={styles.trailingSlot}>{trailing}</View> : null}
      </View>
    </View>
  );
}
/** Thumbnail chip with upload state overlay and a remove control. */
function PendingChip({
  item,
  removeLabel,
  statusLabel,
  onRemove,
}: {
  item: PendingAttachment;
  removeLabel: string;
  statusLabel?: string;
  onRemove?: (id: string) => void;
}) {
  const t = useTokens();
  return (
    <View
      testID={`composer-pending-${item.status}-${item.id}`}
      style={[
        styles.chip,
        {
          backgroundColor: t.overlaySubtle,
          borderColor: item.status === 'failed' ? t.danger : t.borderSubtle,
        },
      ]}
    >
      {item.kind === 'image' ? (
        <RemoteImage
          uri={item.uri}
          style={styles.thumb}
          contentFit="cover"
          testID={`composer-pending-image-${item.id}`}
          accessibilityLabel={statusLabel ? `${item.filename}, ${statusLabel}` : item.filename}
        />
      ) : (
        <View
          style={[styles.fileThumb, { backgroundColor: t.overlaySubtle }]}
          accessibilityLabel={statusLabel ? `${item.filename}, ${statusLabel}` : item.filename}
        >
          <File size={22} color={t.textSecondary} />
          <Text style={[styles.fileName, { color: t.textTertiary }]} numberOfLines={1}>
            {item.filename}
          </Text>
        </View>
      )}
      {item.status === 'uploading' ? (
        <View style={[styles.thumbOverlay, { backgroundColor: t.scrim }]}>
          <ActivityIndicator color={t.textInverse} />
        </View>
      ) : null}
      {item.status === 'failed' ? (
        <View style={[styles.thumbOverlay, { backgroundColor: t.dangerSoft }]}>
          <Text style={[styles.failedMark, { color: t.danger }]}>!</Text>
        </View>
      ) : null}
      <View style={styles.chipRemove}>
        <IconButton
          label={removeLabel}
          testID={`composer-pending-remove-${item.id}`}
          size={20}
          onPress={() => onRemove?.(item.id)}
        >
          <View style={[styles.removeDisc, { backgroundColor: t.textPrimary }]}>
            <X size={12} color={t.textInverse} />
          </View>
        </IconButton>
      </View>
    </View>
  );
}

/** Paper-plane glyph matching the design's send icon. */
function SendGlyph({ color }: { color: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 16 16">
      <Path
        fill={color}
        d="M14.2 1.8 1.9 6.6c-.6.24-.57 1.1.05 1.3l4.9 1.63 1.64 4.9c.2.62 1.06.65 1.3.05l4.8-12.3a.7.7 0 0 0-.9-.9Z"
      />
    </Svg>
  );
}

/** Stop square inside the trailing disc while a turn streams. */
function StopGlyph({ color }: { color: string }) {
  return (
    <Svg width={12} height={12} viewBox="0 0 12 12">
      <Rect x={2} y={2} width={8} height={8} rx={1.5} fill={color} />
    </Svg>
  );
}

/** Square thumbnail edge. */
const THUMB = 56;

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.input,
    ...continuousCorners,
    // Design: soft 32-radius ambient shadow.
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 32,
    elevation: 2,
  },
  cardSystem: {
    // No card: the composer is a strip on the system background, and the
    // field itself carries the fill, the way a native message composer does.
    backgroundColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  inputWrap: {
    flex: 1,
    justifyContent: 'center',
    borderRadius: 18,
    ...continuousCorners,
    paddingHorizontal: SYSTEM_CHROME ? 12 : 0,
  },
  inputWrapSystem: {
    // The pill keeps its 44pt frame whatever the field's line count; the text
    // box inside stays exactly as tall as its content and is centred in it.
    alignSelf: 'stretch',
    minHeight: 44,
  },
  bar: {
    flexDirection: 'row',
    // Buttons stay on the last line while the field grows upward.
    alignItems: 'flex-end',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  trailingPair: {
    flexDirection: 'row',
    alignItems: 'center',
    // Each 28pt glyph is padded to a 44pt target with hitSlop; this gap keeps
    // the two targets from overlapping.
    gap: layout.hitTarget - GLYPH_FRAME,
  },
  trailingSlot: {
    // On the system composer the field is a filled 44pt pill with a 28pt glyph
    // in front of it; aligned to the row's bottom edge the glyph sits 8pt below
    // the pill's centre. The inset is half that difference, and it keeps the
    // glyph on the last line as the field grows.
    alignSelf: 'stretch',
    justifyContent: 'flex-end',
    paddingBottom: SYSTEM_CHROME ? 8 : 0,
  },
  chips: {
    flexGrow: 0,
  },
  chipsContent: {
    gap: 8,
    paddingHorizontal: 10,
    paddingTop: 10,
    // Room for the remove control that overhangs the thumbnail corner.
    paddingRight: 18,
  },
  chip: {
    width: THUMB,
    height: THUMB,
    borderRadius: radius.pill,
    ...continuousCorners,
    borderWidth: StyleSheet.hairlineWidth,
    // Visible so the remove control can overhang; the image clips itself.
    overflow: 'visible',
  },
  thumb: {
    width: '100%',
    height: '100%',
    borderRadius: radius.pill,
  },
  fileThumb: {
    flex: 1,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    gap: 2,
  },
  fileName: {
    ...typeScale.caption2,
    textAlign: 'center',
  },
  thumbOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  failedMark: {
    ...typeScale.headline,
  },
  chipRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
  },
  removeDisc: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    // Height follows the text exactly: a field taller than its lines leaves
    // the platform a scroll range, and dragging the placeholder moves it.
    flexGrow: 0,
    flexShrink: 0,
    ...typeScale.body,
    // Five lines of body text, then the field scrolls.
    maxHeight: LINE_HEIGHT * 5 + 2 * INPUT_PAD_V,
    minHeight: GLYPH_FRAME,
    paddingTop: INPUT_PAD_V,
    paddingBottom: INPUT_PAD_V,
    paddingHorizontal: 0,
    textAlignVertical: 'center',
  },
  sendDisc: {
    width: GLYPH_FRAME,
    height: GLYPH_FRAME,
    borderRadius: GLYPH_FRAME / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
