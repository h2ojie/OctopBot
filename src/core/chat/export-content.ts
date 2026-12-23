import { stripCitationMarkers } from './knowledge-citations';

/** Initial byte budgets for local Markdown -> HTML -> PDF export. */
export const PDF_MAX_MARKDOWN_BYTES = 200 * 1024;
export const PDF_MAX_HTML_BYTES = 1024 * 1024;

export type ExportContentErrorCode = 'empty' | 'too-large';

export class ExportContentError extends Error {
  constructor(readonly code: ExportContentErrorCode) {
    super(code);
    this.name = 'ExportContentError';
  }
}

/**
 * Normalizes reply markdown before copying, text sharing, or PDF export so
 * internal knowledge-base citation markers never leak outside the thread.
 * Preserves leading horizontal indentation on the first content line so
 * indented code blocks do not collapse into paragraphs.
 */
export function getExportableReplyText(text: string): string {
  return stripCitationMarkers(text).replace(/^(?:[ \t]*\r?\n)+|\s+$/g, '');
}

/** Strips citation markers from single-line metadata such as titles and names. */
export function sanitizeExportHeaderText(text: string): string {
  return stripCitationMarkers(text).replace(/\s+/g, ' ').trim();
}

/** Whether an assistant reply has finished streaming and has visible prose. */
export function canExportReply(text: string, streaming: boolean): boolean {
  return !streaming && getExportableReplyText(text).trim().length > 0;
}

/** UTF-8 byte length in pure TypeScript without Node or DOM assumptions. */
export function utf8ByteLength(value: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).length;
  }
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}
