/**
 * Splits a long plain-text document into render-sized chunks so a screen can
 * virtualize it (a knowledge preview can be 200,000 characters, far more than
 * one native text view should lay out at once).
 *
 * Chunks are contiguous slices of the trimmed input. Short paragraphs are
 * packed together up to `maxChars`; a paragraph longer than that is cut at a
 * line break, then a sentence end, then whitespace, and only as a last resort
 * mid-word (never inside a surrogate pair). The text between two chunks is
 * either a paragraph break (blank lines), the line break or whitespace that
 * was cut at, or nothing.
 */

export interface TextChunk {
  /** Stable key: the chunk's offset in the original string. */
  key: string;
  text: string;
  /** Offset of `text` in the original string. */
  start: number;
  /** A blank line separated this chunk from the previous one. */
  paragraphBreak: boolean;
}

export const DEFAULT_CHUNK_CHARS = 2000;

/** One or more blank lines (trailing spaces of the line before included). */
const PARAGRAPH_BREAK = /(?:[ \t]*\r?\n){2,}/g;
/** Full-width sentence ends need no following space. */
const WIDE_SENTENCE_END = /[。！？；…]/;
/** ASCII ones count only before whitespace, so `3.14` or `a.b` stay whole. */
const SENTENCE_END = /[.!?;]/;
const WHITESPACE = /\s/;

export function chunkText(text: string, maxChars = DEFAULT_CHUNK_CHARS): TextChunk[] {
  const limit = Math.max(1, Math.floor(maxChars));
  const begin = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  if (begin >= end) return [];

  const chunks: TextChunk[] = [];
  let open: { start: number; end: number; paragraphBreak: boolean } | null = null;
  const flush = () => {
    if (open) {
      chunks.push(makeChunk(text, open.start, open.end, open.paragraphBreak));
      open = null;
    }
  };

  for (const paragraph of paragraphs(text, begin, end)) {
    const length = paragraph.end - paragraph.start;
    if (open && paragraph.end - open.start <= limit) {
      open.end = paragraph.end;
      continue;
    }
    flush();
    if (length <= limit) {
      open = { start: paragraph.start, end: paragraph.end, paragraphBreak: chunks.length > 0 };
      continue;
    }
    splitLong(text, paragraph.start, paragraph.end, limit).forEach((piece, index) => {
      chunks.push(makeChunk(text, piece.start, piece.end, index === 0 && chunks.length > 0));
    });
  }
  flush();
  return chunks;
}

function makeChunk(text: string, start: number, end: number, paragraphBreak: boolean): TextChunk {
  return { key: String(start), text: text.slice(start, end), start, paragraphBreak };
}

function paragraphs(text: string, begin: number, end: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const body = text.slice(begin, end);
  let start = 0;
  for (const match of body.matchAll(PARAGRAPH_BREAK)) {
    out.push({ start: begin + start, end: begin + match.index });
    start = match.index + match[0].length;
  }
  out.push({ start: begin + start, end });
  return out;
}

/** Cuts one over-long paragraph into pieces of at most `limit` characters. */
function splitLong(
  text: string,
  start: number,
  end: number,
  limit: number,
): { start: number; end: number }[] {
  const pieces: { start: number; end: number }[] = [];
  let from = start;
  while (end - from > limit) {
    const cut = findCut(text, from, from + limit);
    // Trim the separator out of both sides so no chunk starts or ends with
    // the line break or space it was cut at.
    let pieceEnd = cut;
    while (pieceEnd > from && WHITESPACE.test(text[pieceEnd - 1])) pieceEnd--;
    pieces.push({ start: from, end: pieceEnd > from ? pieceEnd : cut });
    from = cut;
    while (from < end && WHITESPACE.test(text[from])) from++;
  }
  if (from < end) pieces.push({ start: from, end });
  return pieces;
}

/**
 * Best place to end a piece that starts at `from` and may run to `max`
 * (exclusive). Searches only the back half so pieces stay reasonably full.
 */
function findCut(text: string, from: number, max: number): number {
  const floor = from + Math.ceil((max - from) / 2);
  const lineBreak = text.lastIndexOf('\n', max - 1);
  if (lineBreak >= floor) return lineBreak + 1;
  for (let i = max - 1; i >= floor; i--) {
    const ch = text[i];
    if (WIDE_SENTENCE_END.test(ch)) return i + 1;
    if (SENTENCE_END.test(ch) && WHITESPACE.test(text[i + 1] ?? '')) return i + 1;
  }
  for (let i = max - 1; i >= floor; i--) {
    if (WHITESPACE.test(text[i])) return i + 1;
  }
  // Hard cut; never between the halves of a surrogate pair.
  const code = text.charCodeAt(max - 1);
  if (code < 0xd800 || code > 0xdbff) return max;
  return max - 1 > from ? max - 1 : max + 1;
}
