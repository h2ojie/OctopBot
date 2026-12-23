import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import {
  ExportContentError,
  PDF_MAX_MARKDOWN_BYTES,
  getExportableReplyText,
  utf8ByteLength,
} from '@/core/chat/export-content';
import {
  buildReplyPdfFileName,
  inferReportTitleFromMarkdown,
  sanitizeExportTitle,
} from '@/core/chat/export-filename';
import { renderReplyPdfHtml } from '@/core/chat/markdown-html';
import { useI18n } from '@/i18n/I18nProvider';
import type { ActionSheetItem } from '@/platform/action-sheet';
import { announce } from '@/platform/announce';
import {
  canSaveFileToDirectory,
  canShareFile,
  saveLocalFileToDirectory,
  shareLocalFile,
} from '@/platform/file-actions';
import { fileErrorMessage } from '@/platform/file-error';
import { haptics } from '@/platform/haptics';
import { ExportError, withSystemFileModalLock } from '@/platform/local-file';
import { canExportPdf, deletePdfFile, renderHtmlToPdf } from '@/platform/pdf-export';
import { shareText } from '@/platform/share';

const SLOW_EXPORT_NOTICE_MS = 10_000;

export interface ReplyExportTarget {
  id: string;
  text: string;
}

/**
 * Coordinates sharing an assistant reply as cleaned plain text or as a
 * locally rendered PDF (share sheet or save to a chosen folder), with
 * single-flight concurrency, unmount + session isolation, and ActionSheet handoff.
 */
export function useReplyExport(options: {
  threadTitle?: string;
  sessionGeneration: number;
  flashNotice: (text: string) => void;
}) {
  const { threadTitle, sessionGeneration, flashNotice } = options;
  const { t: strings, locale } = useI18n();

  const [menuTarget, setMenuTarget] = useState<ReplyExportTarget | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const exportingRef = useRef(false);
  const afterMenuRef = useRef<(() => void) | null>(null);
  const sessionGenRef = useRef(sessionGeneration);
  const taskTokenRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      // Unmount (back navigation, thread switch, or logout): invalidate active
      // tasks so late native completions never pop sheets or alerts.
      mountedRef.current = false;
      taskTokenRef.current += 1;
      afterMenuRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (sessionGenRef.current !== sessionGeneration) {
      sessionGenRef.current = sessionGeneration;
      taskTokenRef.current += 1;
      afterMenuRef.current = null;
    }
  }, [sessionGeneration]);

  const pdfCapable = canExportPdf() && (canShareFile() || canSaveFileToDirectory());
  const shareSupported = canShareFile();
  const saveSupported = canSaveFileToDirectory();

  const exportAsPdf = useCallback(
    async (target: ReplyExportTarget, mode: 'share' | 'save') => {
      if (exportingRef.current) {
        return;
      }
      const cleanText = getExportableReplyText(target.text);
      if (!cleanText.trim()) {
        haptics.notify('error');
        Alert.alert(strings.chat.pdfExportFailedTitle, strings.chat.pdfExportEmpty);
        return;
      }
      if (utf8ByteLength(cleanText) > PDF_MAX_MARKDOWN_BYTES) {
        haptics.notify('error');
        Alert.alert(strings.chat.pdfExportFailedTitle, strings.chat.pdfExportTooLarge);
        return;
      }

      const startGen = sessionGenRef.current;
      const token = ++taskTokenRef.current;
      const isAlive = () =>
        mountedRef.current && taskTokenRef.current === token && sessionGenRef.current === startGen;

      exportingRef.current = true;
      setExportingId(target.id);

      let slowTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
        if (isAlive()) {
          flashNotice(strings.chat.pdfExportWorking);
        }
      }, SLOW_EXPORT_NOTICE_MS);

      let generatedUri: string | null = null;
      let handedToShare = false;
      try {
        const now = new Date();
        const explicitTitle = threadTitle ? sanitizeExportTitle(threadTitle) : '';
        const inferredTitle = explicitTitle ? '' : inferReportTitleFromMarkdown(cleanText);
        const headerTitle = explicitTitle || inferredTitle || undefined;
        const fileName = buildReplyPdfFileName({
          threadTitle: explicitTitle || undefined,
          inferredTitle: inferredTitle || undefined,
          date: now,
        });
        const generatedAtLabel = now.toLocaleString(locale.startsWith('zh') ? 'zh-CN' : 'en-US', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        });

        const html = renderReplyPdfHtml({
          markdown: cleanText,
          title: headerTitle,
          generatedAtLabel,
          imagePlaceholder: strings.chat.imageBlocked,
          footerNote: strings.chat.aiGenerated,
          locale,
        });

        const pdf = await renderHtmlToPdf({
          html,
          fileName,
          shouldKeep: isAlive,
        });
        generatedUri = pdf.uri;

        if (slowTimer !== undefined) {
          clearTimeout(slowTimer);
          slowTimer = undefined;
        }

        if (!isAlive()) {
          deletePdfFile(pdf.uri);
          return;
        }

        if (mode === 'save') {
          const outcome = await saveLocalFileToDirectory(pdf, { shouldContinue: isAlive });
          deletePdfFile(pdf.uri);
          generatedUri = null;
          if (outcome === 'saved' && isAlive()) {
            haptics.notify('success');
            flashNotice(strings.chat.pdfSaved);
          }
          return;
        }

        const outcome = await shareLocalFile(pdf, {
          dialogTitle: strings.chat.shareReplyPdf,
          shouldContinue: isAlive,
        });
        if (outcome === 'done') {
          handedToShare = true;
        } else {
          deletePdfFile(pdf.uri);
          generatedUri = null;
        }
      } catch (cause) {
        if (generatedUri && !handedToShare) {
          deletePdfFile(generatedUri);
        }
        if (!isAlive()) {
          return;
        }
        haptics.notify('error');
        const message =
          cause instanceof ExportError
            ? fileErrorMessage(cause, strings, 'pdf')
            : cause instanceof ExportContentError
              ? fileErrorMessage(new ExportError(cause.code), strings, 'pdf')
              : strings.chat.pdfExportFailed;
        announce(message);
        Alert.alert(strings.chat.pdfExportFailedTitle, message);
      } finally {
        if (slowTimer !== undefined) {
          clearTimeout(slowTimer);
        }
        exportingRef.current = false;
        if (mountedRef.current) {
          setExportingId(null);
        }
      }
    },
    [flashNotice, locale, strings, threadTitle],
  );

  const runTextShare = useCallback(
    async (text: string) => {
      const startGen = sessionGenRef.current;
      const token = ++taskTokenRef.current;
      const isAlive = () =>
        mountedRef.current && taskTokenRef.current === token && sessionGenRef.current === startGen;
      const cleanText = getExportableReplyText(text);
      if (!cleanText.trim()) {
        return;
      }
      const ok = await withSystemFileModalLock(async () => {
        if (!isAlive()) {
          return true;
        }
        return shareText(cleanText);
      });
      if (!ok && isAlive()) {
        haptics.notify('error');
        announce(strings.chat.fileShareFailed);
        Alert.alert(strings.chat.shareReply, strings.chat.fileShareFailed);
      }
    },
    [strings.chat.fileShareFailed, strings.chat.shareReply],
  );

  const openShare = useCallback(
    (target: ReplyExportTarget) => {
      if (exportingRef.current) {
        return;
      }
      const cleanText = getExportableReplyText(target.text);
      if (!cleanText.trim()) {
        return;
      }
      if (!pdfCapable) {
        haptics.selection();
        void runTextShare(target.text);
        return;
      }
      haptics.selection();
      setMenuTarget(target);
    },
    [pdfCapable, runTextShare],
  );

  const closeMenu = useCallback(() => {
    setMenuTarget(null);
  }, []);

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

  const menuItems: ActionSheetItem[] = menuTarget
    ? [
        {
          label: strings.chat.shareReplyText,
          testID: 'reply-share-text',
          onPress: () => {
            const snapshot = menuTarget.text;
            scheduleAfterMenu(() => {
              void runTextShare(snapshot);
            });
          },
        },
        ...(shareSupported
          ? [
              {
                label: strings.chat.shareReplyPdf,
                testID: 'reply-share-pdf',
                onPress: () => {
                  const snapshot = menuTarget;
                  scheduleAfterMenu(() => {
                    void exportAsPdf(snapshot, 'share');
                  });
                },
              },
            ]
          : []),
        ...(saveSupported
          ? [
              {
                label: strings.chat.saveReplyPdf,
                testID: 'reply-save-pdf',
                onPress: () => {
                  const snapshot = menuTarget;
                  scheduleAfterMenu(() => {
                    void exportAsPdf(snapshot, 'save');
                  });
                },
              },
            ]
          : []),
      ]
    : [];

  return {
    exportingId,
    menuVisible: menuTarget !== null,
    menuItems,
    openShare,
    closeMenu,
    onMenuDismissed,
  };
}
