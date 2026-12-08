import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ArtifactImage, type BubbleImage } from '@/components/ChatPieces';
import { PressableScale } from '@/components/PressableScale';
import {
  cacheFileName,
  cacheKeyFor,
  fileTypeLabel,
  formatFileSize,
  middleTruncate,
  serverUrl,
  type ChatFile,
  type FileKind,
} from '@/core/chat/chat-files';
import { useI18n } from '@/i18n/I18nProvider';
import type { Dict } from '@/i18n/strings';
import {
  FileOpenError,
  cachedFileSize,
  fetchToCache,
  openFile,
  type FileSource,
} from '@/platform/file-opener';
import { haptics } from '@/platform/haptics';
import { continuousCorners, layout, radius, typeScale, useTokens, type ThemeTokens } from '@/theme';

/** How this session reaches its server's files. */
export interface FileAccess {
  baseUrl: string;
  headers?: Record<string, string>;
  /** Server + account identity; keeps one account's cache apart from another's. */
  scope: string;
}

/** A picture the full-screen viewer can show (and share, when it has a source). */
export type ViewerImage = BubbleImage;

/** Where the file's bytes come from and where its cached copy lives. */
export function fileSourceFor(file: ChatFile, access: FileAccess): FileSource {
  return {
    ...(file.url ? { url: serverUrl(access.baseUrl, file.url), headers: access.headers } : {}),
    ...(file.data ? { data: file.data } : {}),
    cacheKey: cacheKeyFor(access.scope, file),
    fileName: cacheFileName(file),
    ...(file.mime ? { mimeType: file.mime } : {}),
  };
}

/** The picture a bot image shows inline: the server URL, or the inline bytes. */
export function viewerImageFor(file: ChatFile, access: FileAccess, label: string): ViewerImage {
  if (file.url) {
    return {
      uri: serverUrl(access.baseUrl, file.url),
      headers: access.headers,
      label,
      source: fileSourceFor(file, access),
    };
  }
  return {
    uri: `data:${file.mime ?? 'image/png'};base64,${file.data ?? ''}`,
    label,
    source: fileSourceFor(file, access),
  };
}

/** Why a file could not be opened or shared, in the user's words. */
export function fileErrorMessage(cause: unknown, strings: Dict): string {
  const reason = cause instanceof FileOpenError ? cause.reason : 'download';
  if (reason === 'unavailable') {
    return strings.chat.fileUnavailable;
  }
  return reason === 'no-app' ? strings.chat.fileNoApp : strings.chat.fileDownloadFailed;
}

/** Files under an assistant reply: pictures as themselves, then file cards. */
export function AssistantFiles({
  files,
  access,
  onOpenImage,
}: {
  files: ChatFile[];
  access: FileAccess;
  onOpenImage: (image: ViewerImage) => void;
}) {
  const { t: strings } = useI18n();
  const images = files.filter(file => file.kind === 'image');
  const others = files.filter(file => file.kind !== 'image');
  return (
    <View style={styles.files} testID="chat-assistant-files">
      {images.length > 0 ? (
        <View style={styles.imageRow}>
          {images.map(file => {
            const image = viewerImageFor(file, access, file.name || strings.chat.image);
            return (
              <PressableScale
                key={file.key}
                accessibilityRole="imagebutton"
                accessibilityLabel={image.label}
                accessibilityHint={strings.chat.imageOpenHint}
                testID="chat-file-image"
                onPress={() => onOpenImage(image)}
              >
                <ArtifactImage uri={image.uri} headers={image.headers} />
              </PressableScale>
            );
          })}
        </View>
      ) : null}
      {others.map(file => (
        <FileCard key={file.key} file={file} access={access} />
      ))}
    </View>
  );
}

/** A file card: type glyph, name with its extension kept, type and size. */
export function FileCard({
  file,
  access,
  align = 'start',
}: {
  file: ChatFile;
  access: FileAccess;
  /** User files sit on the trailing edge; assistant files lead the reply. */
  align?: 'start' | 'end';
}) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const source = fileSourceFor(file, access);
  // A copy opened before is already on disk; its size costs no request.
  const [size, setSize] = useState(() => cachedFileSize(source));
  const [busy, setBusy] = useState(false);
  const name = file.name || strings.chat.fileGeneric;
  const typeLabel = fileTypeLabel(file.name);
  const detail = [typeLabel ?? strings.chat.fileGeneric, size ? formatFileSize(size) : null]
    .filter(Boolean)
    .join(' · ');

  const open = () => {
    if (busy) {
      return;
    }
    haptics.selection();
    setBusy(true);
    void fetchToCache(source)
      .then(cached => {
        setSize(cached.size);
        return openFile(source);
      })
      .catch((cause: unknown) => {
        haptics.notify('error');
        Alert.alert(strings.chat.fileOpenFailed, fileErrorMessage(cause, strings));
      })
      .finally(() => setBusy(false));
  };

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${busy ? strings.chat.fileOpening : detail}`}
      accessibilityHint={strings.chat.fileOpenHint}
      accessibilityState={{ busy }}
      testID="chat-file-card"
      onPress={open}
      style={[
        styles.card,
        align === 'end' ? styles.cardEnd : null,
        continuousCorners,
        { backgroundColor: t.surface, borderColor: t.borderSubtle },
      ]}
    >
      <FileGlyph kind={file.kind} label={typeLabel ?? ''} />
      <View style={styles.cardText}>
        <Text numberOfLines={1} style={[styles.cardName, { color: t.textPrimary }]}>
          {middleTruncate(name)}
        </Text>
        <Text numberOfLines={1} style={[styles.cardDetail, { color: t.textSecondary }]}>
          {busy ? strings.chat.fileOpening : detail}
        </Text>
      </View>
      {busy ? <ActivityIndicator size="small" color={t.textSecondary} /> : null}
    </PressableScale>
  );
}

const GLYPH_W = 34;
const GLYPH_H = 42;
const FOLD = 10;
const BAND = 15;
const CORNER = 4;

function bandColor(kind: FileKind, t: ThemeTokens): string {
  switch (kind) {
    case 'pdf':
      return t.fileBandPdf;
    case 'word':
      return t.fileBandWord;
    case 'spreadsheet':
      return t.fileBandSheet;
    case 'presentation':
      return t.fileBandSlides;
    case 'archive':
      return t.fileBandArchive;
    default:
      return t.fileBandOther;
  }
}

const DOC_PATH = [
  `M${CORNER},0`,
  `L${GLYPH_W - FOLD},0`,
  `L${GLYPH_W},${FOLD}`,
  `L${GLYPH_W},${GLYPH_H - CORNER}`,
  `Q${GLYPH_W},${GLYPH_H} ${GLYPH_W - CORNER},${GLYPH_H}`,
  `L${CORNER},${GLYPH_H}`,
  `Q0,${GLYPH_H} 0,${GLYPH_H - CORNER}`,
  `L0,${CORNER}`,
  `Q0,0 ${CORNER},0`,
  'Z',
].join(' ');

const BAND_PATH = [
  `M0,${GLYPH_H - BAND}`,
  `L${GLYPH_W},${GLYPH_H - BAND}`,
  `L${GLYPH_W},${GLYPH_H - CORNER}`,
  `Q${GLYPH_W},${GLYPH_H} ${GLYPH_W - CORNER},${GLYPH_H}`,
  `L${CORNER},${GLYPH_H}`,
  `Q0,${GLYPH_H} 0,${GLYPH_H - CORNER}`,
  'Z',
].join(' ');

const FOLD_PATH = [
  `M${GLYPH_W - FOLD},0`,
  `L${GLYPH_W - FOLD},${FOLD - 2}`,
  `Q${GLYPH_W - FOLD},${FOLD} ${GLYPH_W - FOLD + 2},${FOLD}`,
  `L${GLYPH_W},${FOLD}`,
  'Z',
].join(' ');

/** A sheet of paper with a folded corner; its bottom band carries the type. */
export function FileGlyph({ kind, label }: { kind: FileKind; label: string }) {
  const t = useTokens();
  return (
    <View
      style={styles.glyph}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={GLYPH_W} height={GLYPH_H} viewBox={`0 0 ${GLYPH_W} ${GLYPH_H}`}>
        <Path d={DOC_PATH} fill={t.filePaper} stroke={t.borderStrong} strokeWidth={1} />
        <Path d={BAND_PATH} fill={bandColor(kind, t)} />
        <Path d={FOLD_PATH} fill={t.fileFold} />
      </Svg>
      {label ? (
        // Decoration: the type is also in the card's text, which scales.
        <Text allowFontScaling={false} style={[styles.glyphLabel, { color: t.fileBandInk }]}>
          {label}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  files: {
    gap: 8,
    marginTop: 4,
  },
  imageRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    alignSelf: 'flex-start',
    width: '100%',
    maxWidth: 320,
    minHeight: layout.hitTarget + 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.actionCard,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardEnd: {
    alignSelf: 'flex-end',
  },
  cardText: {
    flex: 1,
    gap: 2,
  },
  cardName: {
    ...typeScale.subheadline,
    fontWeight: '600',
  },
  cardDetail: {
    ...typeScale.caption1,
    fontVariant: ['tabular-nums'],
  },
  glyph: {
    width: GLYPH_W,
    height: GLYPH_H,
  },
  glyphLabel: {
    ...typeScale.caption2,
    fontWeight: '700',
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 1,
    textAlign: 'center',
  },
});
