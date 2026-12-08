/**
 * Streaming markdown softening: while a turn is mid-stream, fences and
 * emphasis markers are often unclosed, which markdown renderers draw as
 * literal asterisks/backticks. This appends the missing closers so the
 * partial text still renders as intended.
 *
 * Only the text the stream is still writing can be unclosed, so inline
 * balancing looks at the last block alone (the trailing paragraph, list item,
 * heading or quote line). Asterisks that are not emphasis delimiters — list
 * bullets, thematic breaks, escaped `\*`, code spans, fenced code and
 * free-standing ones such as `2 * 3` — never ask for a closer.
 */

export function balanceStreamingMarkdown(source: string): string {
  const lines = source.split('\n');
  const fence = scanFences(lines);
  if (fence.open) {
    return closeFence(source, lines, fence.open);
  }
  return balanceTail(source, lines.slice(fence.tailStart));
}

interface OpenFence {
  char: '`' | '~';
  length: number;
  /** Line index of the opening fence. */
  line: number;
}

const FENCE_LINE = /^\s*(?:>\s?)*(`{3,}|~{3,})(.*)$/;
const QUOTE_PREFIX = /^\s*(?:>\s?)+/;
const HEADING = /^\s*#{1,6}(?:\s|$)/;
const THEMATIC_BREAK = /^ {0,3}([*\-_])(?:[ \t]*\1){2,}[ \t]*$/;
const LIST_ITEM = /^\s*(?:[*+-]|\d{1,9}[.)])(?:[ \t]+|$)/;

/**
 * Walks the lines tracking fenced code blocks. Returns the still-open fence,
 * if any, and the index of the first line after the last closed fence.
 */
function scanFences(lines: string[]): { open: OpenFence | null; tailStart: number } {
  let open: OpenFence | null = null;
  let tailStart = 0;
  lines.forEach((line, index) => {
    const match = FENCE_LINE.exec(line);
    if (!match) return;
    const run = match[1];
    const rest = match[2];
    const char = run[0] as '`' | '~';
    if (open) {
      if (char === open.char && run.length >= open.length && rest.trim() === '') {
        open = null;
        tailStart = index + 1;
      }
      return;
    }
    // A backtick fence's info string may not contain backticks; such a line
    // is an inline code span instead.
    if (char === '`' && rest.includes('`')) return;
    open = { char, length: run.length, line: index };
  });
  return { open, tailStart };
}

function closeFence(source: string, lines: string[], open: OpenFence): string {
  const lastIndex = lines.length - 1;
  const last = lines[lastIndex].replace(QUOTE_PREFIX, '').trim();
  // The closing fence itself is arriving (a short run of the fence
  // character): complete it rather than add a second fence under it.
  if (
    lastIndex > open.line &&
    last !== '' &&
    last.length < open.length &&
    [...last].every(ch => ch === open.char)
  ) {
    return source + open.char.repeat(open.length - last.length);
  }
  const closer = open.char.repeat(open.length);
  return source.endsWith('\n') ? source + closer : `${source}\n${closer}`;
}

/**
 * Lines of the block the stream is still writing, with block markers
 * (quote `>`, heading `#`, list bullet) removed so only inline content is
 * inspected.
 */
function lastBlock(lines: string[]): string[] {
  const block: string[] = [];
  // A single trailing newline still belongs to the line before it.
  const end =
    lines.length > 1 && lines[lines.length - 1] === '' ? lines.length - 2 : lines.length - 1;
  for (let i = end; i >= 0; i--) {
    const line = lines[i].replace(QUOTE_PREFIX, '');
    if (line.trim() === '' || THEMATIC_BREAK.test(line)) break;
    if (HEADING.test(line)) {
      // A heading is a block of its own: it is the tail only when it is the
      // line being written.
      if (block.length === 0) block.unshift(line.replace(HEADING, ''));
      break;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      block.unshift(line.slice(item[0].length));
      break;
    }
    block.unshift(line);
  }
  return block;
}

function balanceTail(source: string, tailLines: string[]): string {
  const closers = inlineClosers(lastBlock(tailLines).join('\n'));
  if (closers.code === '' && closers.emphasis === '') return source;
  if (closers.code !== '') {
    // Inside an open code span trailing whitespace is content; close it in
    // place, padding when the span already ends in a backtick.
    const code = source.endsWith('`') ? ` ${closers.code}` : closers.code;
    return source + code + closers.emphasis;
  }
  // An emphasis closer only closes when it touches the text before it, and
  // a lone trailing backslash (the next chunk's escape) would swallow it.
  let trimmed = source.trimEnd();
  if ((/\\+$/.exec(trimmed)?.[0].length ?? 0) % 2 === 1) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed + closers.emphasis + source.slice(source.trimEnd().length);
}

interface InlineClosers {
  /** Backticks that close a code span still open at the end. */
  code: string;
  /** Asterisks that close emphasis still open at the end, innermost first. */
  emphasis: string;
}

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
const PUNCTUATION = /[\p{P}\p{S}]/u;
const WHITESPACE = /\s/u;

function inlineClosers(text: string): InlineClosers {
  // Open emphasis delimiters, outermost first: 1 = `*`, 2 = `**`.
  const stack: number[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += i + 1 < text.length && ASCII_PUNCTUATION.test(text[i + 1]) ? 2 : 1;
      continue;
    }
    if (ch === '`') {
      const run = runLength(text, i, '`');
      const close = findBacktickRun(text, i + run, run);
      if (close === -1) {
        // A run at the very end has no content yet; it may still grow.
        if (i + run === text.length) break;
        return {
          code: '`'.repeat(run),
          emphasis: emphasisClosers(stack),
        };
      }
      i = close + run;
      continue;
    }
    if (ch === '*') {
      const run = runLength(text, i, '*');
      applyDelimiterRun(stack, run, text[i - 1], text[i + run]);
      i += run;
      continue;
    }
    i++;
  }
  return { code: '', emphasis: emphasisClosers(stack) };
}

/** CommonMark flanking rules decide whether a `*` run can open or close. */
function applyDelimiterRun(
  stack: number[],
  length: number,
  before: string | undefined,
  after: string | undefined,
): void {
  const beforeSpace = before === undefined || WHITESPACE.test(before);
  const afterSpace = after === undefined || WHITESPACE.test(after);
  const beforePunct = before !== undefined && PUNCTUATION.test(before);
  const afterPunct = after !== undefined && PUNCTUATION.test(after);
  const canOpen = !afterSpace && (!afterPunct || beforeSpace || beforePunct);
  const canClose = !beforeSpace && (!beforePunct || afterSpace || afterPunct);

  let remaining = length;
  if (canClose) {
    while (remaining > 0 && stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top <= remaining) {
        stack.pop();
        remaining -= top;
      } else {
        stack[stack.length - 1] = top - remaining;
        remaining = 0;
      }
    }
  }
  if (remaining > 0 && canOpen) {
    if (remaining === 1) {
      stack.push(1);
    } else if (remaining === 2) {
      stack.push(2);
    } else {
      stack.push(1, 2);
    }
  }
}

function emphasisClosers(stack: number[]): string {
  return stack
    .slice()
    .reverse()
    .map(size => '*'.repeat(size))
    .join('');
}

function runLength(text: string, start: number, ch: string): number {
  let end = start;
  while (text[end] === ch) end++;
  return end - start;
}

/** Index of the next backtick run of exactly `length`, or -1. */
function findBacktickRun(text: string, from: number, length: number): number {
  let i = text.indexOf('`', from);
  while (i !== -1) {
    const run = runLength(text, i, '`');
    if (run === length) return i;
    i = text.indexOf('`', i + run);
  }
  return -1;
}
