import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { MoreHorizontal } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';

import { ArtifactImage, type BubbleImage } from '@/components/ChatPieces';
import { IconButton } from '@/components/IconButton';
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
import { safeAttachmentExportName } from '@/core/chat/export-filename';
import { useI18n } from '@/i18n/I18nProvider';
import { ActionSheet, type ActionSheetItem } from '@/platform/action-sheet';
import { announce } from '@/platform/announce';
import {
  canSaveFileToDirectory,
  canShareFile,
  saveLocalFileToDirectory,
} from '@/platform/file-actions';
import { fileErrorMessage } from '@/platform/file-error';
import {
  FileOpenError,
  cachedFileSize,
  ensureCachedLocalFile,
  openLocalFile,
  shareCachedFile,
  type FileSource,
} from '@/platform/file-opener';
import { haptics } from '@/platform/haptics';
import { continuousCorners, layout, radius, typeScale, useTokens, type ThemeTokens } from '@/theme';

export { fileErrorMessage };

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
  const exportName = file.name.trim() ? safeAttachmentExportName(file.name) : undefined;
  return {
    ...(file.url ? { url: serverUrl(access.baseUrl, file.url), headers: access.headers } : {}),
    ...(file.data ? { data: file.data } : {}),
    cacheKey: cacheKeyFor(access.scope, file),
    fileName: cacheFileName(file),
    ...(exportName ? { exportName } : {}),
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

/** A file card: type glyph, name with its extension kept, type, size, and action menu. */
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
  const [busyMode, setBusyMode] = useState<'open' | 'work' | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [noAppOpen, setNoAppOpen] = useState(false);
  const afterMenuRef = useRef<(() => void) | null>(null);
  const afterNoAppRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  const scopeRef = useRef(access.scope);
  const taskTokenRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      taskTokenRef.current += 1;
      afterMenuRef.current = null;
      afterNoAppRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (scopeRef.current !== access.scope) {
      scopeRef.current = access.scope;
      taskTokenRef.current += 1;
      afterMenuRef.current = null;
      afterNoAppRef.current = null;
    }
  }, [access.scope]);

  const busy = busyMode !== null;
  const shareSupported = canShareFile();
  const saveSupported = canSaveFileToDirectory();
  const hasSecondaryActions = shareSupported || saveSupported;

  const name = file.name || strings.chat.fileGeneric;
  const typeLabel = fileTypeLabel(file.name);
  const detail = [typeLabel ?? strings.chat.fileGeneric, size ? formatFileSize(size) : null]
    .filter(Boolean)
    .join(' · ');

  useEffect(() => {
    if (!savedNotice) {
      return undefined;
    }
    const timer = setTimeout(() => setSavedNotice(false), 2400);
    return () => clearTimeout(timer);
  }, [savedNotice]);

  const scheduleAfterMenu = useCallback((run: () => void) => {
    afterMenuRef.current = run;
  }, []);

  const onMenuDismissed = useCallback(() => {
    const next = afterMenuRef.current;
    afterMenuRef.current = null;
    if (mountedRef.current) {
      next?.();
    }
  }, []);

  const scheduleAfterNoApp = useCallback((run: () => void) => {
    afterNoAppRef.current = run;
  }, []);

  const onNoAppDismissed = useCallback(() => {
    const next = afterNoAppRef.current;
    afterNoAppRef.current = null;
    if (mountedRef.current) {
      next?.();
    }
  }, []);

  const reportError = useCallback(
    (cause: unknown, isAlive: () => boolean) => {
      if (!isAlive()) return;
      haptics.notify('error');
      const message = fileErrorMessage(cause, strings, 'file');
      announce(message);
      Alert.alert(strings.chat.fileOpenFailed, message);
    },
    [strings],
  );

  const open = useCallback(() => {
    if (busy) {
      return;
    }
    const startScope = scopeRef.current;
    const token = ++taskTokenRef.current;
    const isAlive = () =>
      mountedRef.current && scopeRef.current === startScope && taskTokenRef.current === token;

    setBusyMode('open');
    void ensureCachedLocalFile(source)
      .then(local => {
        if (!isAlive()) return;
        if (local.size !== undefined) {
          setSize(local.size);
        }
        return openLocalFile(local, { shouldContinue: isAlive });
      })
      .catch((cause: unknown) => {
        if (!isAlive()) return;
        if (cause instanceof FileOpenError && cause.reason === 'no-app' && hasSecondaryActions) {
          haptics.notify('warning');
          setNoAppOpen(true);
          return;
        }
        reportError(cause, isAlive);
      })
      .finally(() => {
        if (mountedRef.current) {
          setBusyMode(null);
        }
      });
  }, [busy, hasSecondaryActions, reportError, source]);

  const share = useCallback(() => {
    if (busy) {
      return;
    }
    const startScope = scopeRef.current;
    const token = ++taskTokenRef.current;
    const isAlive = () =>
      mountedRef.current && scopeRef.current === startScope && taskTokenRef.current === token;

    setBusyMode('work');
    void ensureCachedLocalFile(source)
      .then(local => {
        if (!isAlive()) return;
        if (local.size !== undefined) {
          setSize(local.size);
        }
        return shareCachedFile(local, { shouldContinue: isAlive });
      })
      .catch((cause: unknown) => reportError(cause, isAlive))
      .finally(() => {
        if (mountedRef.current) {
          setBusyMode(null);
        }
      });
  }, [busy, reportError, source]);

  const save = useCallback(() => {
    if (busy) {
      return;
    }
    const startScope = scopeRef.current;
    const token = ++taskTokenRef.current;
    const isAlive = () =>
      mountedRef.current && scopeRef.current === startScope && taskTokenRef.current === token;

    setBusyMode('work');
    void ensureCachedLocalFile(source)
      .then(async local => {
        if (!isAlive()) return;
        if (local.size !== undefined) {
          setSize(local.size);
        }
        const outcome = await saveLocalFileToDirectory(local, { shouldContinue: isAlive });
        if (outcome === 'saved' && isAlive()) {
          haptics.notify('success');
          setSavedNotice(true);
          announce(strings.chat.fileSaved);
        }
      })
      .catch((cause: unknown) => reportError(cause, isAlive))
      .finally(() => {
        if (mountedRef.current) {
          setBusyMode(null);
        }
      });
  }, [busy, reportError, source, strings.chat.fileSaved]);

  const menuItems: ActionSheetItem[] = [
    {
      label: strings.chat.fileOpen,
      testID: 'file-action-open',
      onPress: () => scheduleAfterMenu(open),
    },
    ...(shareSupported
      ? [
          {
            label: strings.chat.fileShare,
            testID: 'file-action-share',
            onPress: () => scheduleAfterMenu(share),
          },
        ]
      : []),
    ...(saveSupported
      ? [
          {
            label: strings.chat.fileSaveToFolder,
            testID: 'file-action-save',
            onPress: () => scheduleAfterMenu(save),
          },
        ]
      : []),
  ];

  const noAppItems: ActionSheetItem[] = [
    ...(shareSupported
      ? [
          {
            label: strings.chat.fileShare,
            testID: 'file-action-share',
            onPress: () => scheduleAfterNoApp(share),
          },
        ]
      : []),
    ...(saveSupported
      ? [
          {
            label: strings.chat.fileSaveToFolder,
            testID: 'file-action-save',
            onPress: () => scheduleAfterNoApp(save),
          },
        ]
      : []),
  ];

  const detailText =
    busyMode === 'open'
      ? strings.chat.fileOpening
      : busyMode === 'work'
        ? strings.chat.fileWorking
        : savedNotice
          ? strings.chat.fileSaved
          : detail;

  return (
    <View
      style={[
        styles.card,
        align === 'end' ? styles.cardEnd : null,
        continuousCorners,
        { backgroundColor: t.surface, borderColor: t.borderSubtle },
      ]}
    >
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${detailText}`}
        accessibilityHint={strings.chat.fileOpenHint}
        accessibilityState={{ busy }}
        testID="chat-file-card"
        onPress={() => {
          if (busy) return;
          haptics.selection();
          open();
        }}
        onLongPress={() => {
          if (busy || !hasSecondaryActions) {
            return;
          }
          haptics.selection();
          setMenuOpen(true);
        }}
        style={styles.cardMain}
      >
        <FileGlyph kind={file.kind} label={typeLabel ?? ''} />
        <View style={styles.cardText}>
          <Text numberOfLines={1} style={[styles.cardName, { color: t.textPrimary }]}>
            {middleTruncate(name)}
          </Text>
          <Text numberOfLines={1} style={[styles.cardDetail, { color: t.textSecondary }]}>
            {detailText}
          </Text>
        </View>
      </PressableScale>

      {busy ? (
        <View style={styles.cardTrailing}>
          <ActivityIndicator size="small" color={t.textSecondary} />
        </View>
      ) : hasSecondaryActions ? (
        <IconButton
          label={strings.chat.fileActionsLabel(name)}
          testID="chat-file-actions"
          size={layout.hitTarget}
          onPress={() => {
            haptics.selection();
            setMenuOpen(true);
          }}
        >
          <MoreHorizontal size={18} color={t.textSecondary} />
        </IconButton>
      ) : null}

      <ActionSheet
        visible={menuOpen}
        title={strings.chat.fileActionsTitle}
        message={middleTruncate(name, 36)}
        items={menuItems}
        cancelLabel={strings.common.cancel}
        dismissLabel={strings.a11y.closeSheet}
        onClose={() => setMenuOpen(false)}
        onDismissed={onMenuDismissed}
        testID="file-actions"
      />
      <ActionSheet
        visible={noAppOpen}
        title={strings.chat.fileNoAppTitle}
        message={strings.chat.fileNoApp}
        items={noAppItems}
        cancelLabel={strings.common.cancel}
        dismissLabel={strings.a11y.closeSheet}
        onClose={() => setNoAppOpen(false)}
        onDismissed={onNoAppDismissed}
        testID="file-no-app-actions"
      />
    </View>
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
    alignSelf: 'flex-start',
    width: '100%',
    maxWidth: 320,
    minHeight: layout.hitTarget + 16,
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 8,
    borderRadius: radius.actionCard,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardMain: {
    flex: 1,
    minHeight: layout.hitTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cardTrailing: {
    width: layout.hitTarget,
    height: layout.hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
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
