import MarkdownIt from 'markdown-it';

import { getExportableReplyText, sanitizeExportHeaderText, utf8ByteLength } from './export-content';

const REPORT_PREFIX = 'Octop-Report';
const MAX_TITLE_CODEPOINTS = 48;
const MAX_FILENAME_BYTES = 180;
const MAX_EXTENSION_BYTES = 24;

const UNSAFE_FILENAME_CHARS_RE =
  /[/\\:*?"<>|\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

const GENERIC_TITLES = new Set(['新对话', 'new chat', 'untitled']);

const headingParser = new MarkdownIt({
  html: false,
  linkify: false,
  typographer: false,
});

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local timestamp formatted as `YYYYMMDD-HHmm`. */
export function formatExportTimestamp(date: Date = new Date()): string {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `-${pad2(date.getHours())}${pad2(date.getMinutes())}`
  );
}

/** Truncates a string to fit within `maxBytes` UTF-8 bytes without splitting surrogate pairs. */
export function truncateUtf8(value: string, maxBytes: number): string {
  if (maxBytes <= 0 || !value) {
    return '';
  }
  if (utf8ByteLength(value) <= maxBytes) {
    return value;
  }
  let out = '';
  let used = 0;
  for (const ch of value) {
    const chBytes = utf8ByteLength(ch);
    if (used + chBytes > maxBytes) {
      break;
    }
    out += ch;
    used += chBytes;
  }
  return out;
}

/**
 * Truncates a filename by UTF-8 bytes while preserving its extension intact
 * (when the extension is a normal short file suffix).
 */
export function truncateFilenameUtf8(name: string, maxBytes = MAX_FILENAME_BYTES): string {
  if (utf8ByteLength(name) <= maxBytes) {
    return name;
  }
  const dot = name.lastIndexOf('.');
  const hasExt = dot > 0 && dot < name.length - 1;
  const ext = hasExt ? name.slice(dot) : '';
  if (ext && utf8ByteLength(ext) <= MAX_EXTENSION_BYTES && !/\s/.test(ext)) {
    const stemBudget = Math.max(1, maxBytes - utf8ByteLength(ext));
    const stem = truncateUtf8(name.slice(0, dot), stemBudget).replace(/[.\s_-]+$/g, '');
    return `${stem || 'file'}${ext}`;
  }
  return truncateUtf8(name, maxBytes) || 'file';
}

/** Strips citation markers and unsafe path/control/BiDi characters, bounding codepoints. */
export function sanitizeExportTitle(raw: string, maxCodepoints = MAX_TITLE_CODEPOINTS): string {
  const withoutCitations = sanitizeExportHeaderText(raw);
  const cleaned = withoutCitations
    .replace(UNSAFE_FILENAME_CHARS_RE, ' ')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\-_\s]+|[.\-_\s]+$/g, '');
  if (!cleaned) {
    return '';
  }
  if (GENERIC_TITLES.has(cleaned.toLowerCase())) {
    return '';
  }
  const chars = Array.from(cleaned);
  return chars.slice(0, maxCodepoints).join('').trim();
}

/**
 * Sanitizes an attachment filename for export/save while preserving the
 * server-provided filename and extension as faithfully as possible.
 */
export function safeAttachmentExportName(rawName: string, fallback = 'file'): string {
  const withoutCitations = sanitizeExportHeaderText(rawName);
  const cleaned = withoutCitations
    .replace(UNSAFE_FILENAME_CHARS_RE, '_')
    .replace(/^\.+/, '')
    .trim();
  const base = cleaned || fallback;
  return truncateFilenameUtf8(base, MAX_FILENAME_BYTES);
}

/**
 * Extracts a title ONLY from actual Markdown headings (`# ...` through `###### ...`),
 * never from code fences, indented code blocks, lists, or ordinary prose paragraphs.
 */
export function inferReportTitleFromMarkdown(markdown: string): string {
  const clean = getExportableReplyText(markdown);
  if (!clean.trim()) {
    return '';
  }
  const tokens = headingParser.parse(clean, {});
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i].type !== 'heading_open') {
      continue;
    }
    const parts: string[] = [];
    for (let j = i + 1; j < tokens.length; j += 1) {
      const token = tokens[j];
      if (token.type === 'heading_close') {
        break;
      }
      if (token.type === 'inline' && token.children) {
        for (const child of token.children) {
          if (child.type === 'text' || child.type === 'code_inline') {
            parts.push(child.content);
          } else if (child.type === 'softbreak' || child.type === 'hardbreak') {
            parts.push(' ');
          }
        }
      }
    }
    const candidate = sanitizeExportTitle(parts.join(''));
    if (candidate) {
      return candidate;
    }
  }
  return '';
}

/**
 * Builds the exported PDF file name.
 * Preserves a readable title (verified thread title or Markdown heading) alongside
 * `Octop-Report-YYYYMMDD-HHmm.pdf`, falling back cleanly when no title exists.
 */
export function buildReplyPdfFileName(options: {
  threadTitle?: string;
  markdown?: string;
  inferredTitle?: string;
  date?: Date;
}): string {
  const stamp = formatExportTimestamp(options.date);
  const tail = `${REPORT_PREFIX}-${stamp}.pdf`;
  const rawTitle = options.threadTitle ? sanitizeExportTitle(options.threadTitle) : '';
  const fallbackTitle = options.inferredTitle
    ? sanitizeExportTitle(options.inferredTitle)
    : options.markdown
      ? inferReportTitleFromMarkdown(options.markdown)
      : '';
  const title = rawTitle || fallbackTitle;
  if (!title) {
    return tail;
  }
  const suffix = `-${tail}`;
  const maxTitleBytes = Math.max(16, MAX_FILENAME_BYTES - utf8ByteLength(suffix));
  const boundedTitle = truncateUtf8(title, maxTitleBytes)
    .replace(/[.\-_\s]+$/g, '')
    .trim();
  if (!boundedTitle) {
    return tail;
  }
  return `${boundedTitle}${suffix}`;
}

/** Picks a non-colliding file name (`name (1).ext`, `name (2).ext`, ...) without overwriting. */
export function pickUniqueFileName(
  desiredName: string,
  exists: (candidate: string) => boolean,
): string {
  const safeDesired = truncateFilenameUtf8(desiredName, MAX_FILENAME_BYTES);
  if (!exists(safeDesired)) {
    return safeDesired;
  }
  const dot = safeDesired.lastIndexOf('.');
  const rawExt = dot > 0 && dot < safeDesired.length - 1 ? safeDesired.slice(dot) : '';
  const hasNormalExt =
    Boolean(rawExt) && utf8ByteLength(rawExt) <= MAX_EXTENSION_BYTES && !/\s/.test(rawExt);
  const stem = hasNormalExt ? safeDesired.slice(0, dot) : safeDesired;
  const ext = hasNormalExt ? rawExt : '';

  for (let i = 1; i <= 999; i += 1) {
    const numSuffix = ` (${i})${ext}`;
    const boundedStem = truncateUtf8(
      stem,
      Math.max(1, MAX_FILENAME_BYTES - utf8ByteLength(numSuffix)),
    );
    const candidate = `${boundedStem}${numSuffix}`;
    if (utf8ByteLength(candidate) <= MAX_FILENAME_BYTES && !exists(candidate)) {
      return candidate;
    }
  }
  const tsSuffix = `-${Date.now()}${ext}`;
  const boundedStem = truncateUtf8(
    stem,
    Math.max(1, MAX_FILENAME_BYTES - utf8ByteLength(tsSuffix)),
  );
  return truncateFilenameUtf8(`${boundedStem}${tsSuffix}`, MAX_FILENAME_BYTES);
}
