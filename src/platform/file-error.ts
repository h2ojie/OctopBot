import type { Dict } from '@/i18n/strings';
import { FileOpenError } from '@/platform/file-opener';
import { ExportError } from '@/platform/local-file';

/** Maps file-open and PDF-export failures to localized user copy without leaking raw errors. */
export function fileErrorMessage(
  cause: unknown,
  strings: Dict,
  context: 'file' | 'pdf' = 'file',
): string {
  if (cause instanceof ExportError) {
    switch (cause.reason) {
      case 'unavailable':
        return context === 'pdf' ? strings.chat.pdfExportUnavailable : strings.chat.fileUnavailable;
      case 'empty':
        return strings.chat.pdfExportEmpty;
      case 'too-large':
        return context === 'pdf' ? strings.chat.pdfExportTooLarge : strings.chat.fileTooLarge;
      case 'render':
        return strings.chat.pdfExportFailed;
      case 'timeout':
        return strings.chat.pdfExportTimeout;
      case 'storage':
        return strings.chat.fileSaveFailed;
      case 'share':
        return strings.chat.fileShareFailed;
      case 'no-app':
        return strings.chat.fileNoApp;
      case 'download':
        return strings.chat.fileDownloadFailed;
    }
  }
  if (cause instanceof FileOpenError) {
    switch (cause.reason) {
      case 'unavailable':
        return strings.chat.fileUnavailable;
      case 'too-large':
        return strings.chat.fileTooLarge;
      case 'no-app':
        return strings.chat.fileNoApp;
      case 'download':
        return strings.chat.fileDownloadFailed;
    }
  }
  return strings.chat.fileDownloadFailed;
}
