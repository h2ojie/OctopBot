import type { SyntaxSpan } from '@/utils/syntax-highlight';

/** Space Mono's advance width (612/1000 em), rounded up so digits never clip. */
const MONO_ADVANCE_EM = 0.62;

/**
 * Split highlighted spans into one span list per source line, so each line
 * can sit in its own row next to its number. A span that crosses a newline
 * (block comment, multi-line string) keeps its role on every line it covers.
 */
export function splitSpanLines(spans: readonly SyntaxSpan[]): SyntaxSpan[][] {
  let current: SyntaxSpan[] = [];
  const lines: SyntaxSpan[][] = [current];
  for (const span of spans) {
    span.text.split('\n').forEach((part, index) => {
      if (index > 0) {
        current = [];
        lines.push(current);
      }
      if (part) {
        current.push({ text: part, role: span.role });
      }
    });
  }
  return lines;
}

/**
 * Line-number gutter width: room for the widest number (at least two digits)
 * at the current text scale, plus the gutter's own padding.
 */
export function codeGutterWidth(
  lineCount: number,
  fontSize: number,
  fontScale: number,
  padding: number,
): number {
  const digits = Math.max(2, String(Math.max(1, Math.floor(lineCount))).length);
  return Math.ceil(digits * fontSize * MONO_ADVANCE_EM * fontScale) + padding;
}

/**
 * Height that shows `lines` lines of code at the current text scale. Text
 * leading grows with Dynamic Type, so a fixed point height would show fewer
 * lines at large sizes.
 */
export function codeClipHeight(
  lines: number,
  lineHeight: number,
  fontScale: number,
  padding: number,
): number {
  return Math.ceil(lines * lineHeight * fontScale) + padding;
}
