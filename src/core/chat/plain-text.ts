/**
 * Plain text of a markdown reply, for reading and selecting it as prose.
 *
 * Unlike a preview, the line structure stays: paragraphs, list items and code
 * lines keep their breaks. Fence lines, horizontal and table rules go;
 * headings, quotes and emphasis lose their markers; links and images keep
 * their text; list bullets become "•"; table cells are tab-separated so a
 * pasted row lands in columns.
 */

const FENCE = /^[ \t]*(?:```|~~~)/;
const RULE = /^[ \t]*\|?[ \t:|-]*-[ \t:|-]*\|?[ \t]*$|^[ \t]*(?:[*_=][ \t]*){3,}$/;
const HEADING = /^[ \t]*#{1,6}[ \t]+/;
const TRAILING_HASHES = /[ \t]+#+[ \t]*$/;
const QUOTE = /^[ \t]*(?:>[ \t]?)+/;
const BULLET = /^([ \t]*)[-*+][ \t]+/;
const IMAGE = /!\[([^\]]*)\]\([^)]*\)/g;
const LINK = /\[([^\]]*)\]\([^)]*\)/g;
const STRONG = /(\*\*|__)(?=\S)([\s\S]*?\S)\1/g;
const EMPHASIS = /\*(?=\S)([^*]*?\S)\*/g;
const STRIKE = /~~(?=\S)([\s\S]*?\S)~~/g;
const CODE = /`([^`]+)`/g;
const ESCAPE = /\\([\\`*_{}[\]()#+\-.!>~|])/g;

function plainLine(line: string): string {
  let text = line;
  if (HEADING.test(text)) {
    text = text.replace(HEADING, '').replace(TRAILING_HASHES, '');
  }
  text = text.replace(QUOTE, '').replace(BULLET, '$1• ');
  const trimmed = text.trim();
  if (trimmed.startsWith('|')) {
    text = trimmed
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map(cell => cell.trim())
      .join('\t');
  }
  return text
    .replace(IMAGE, '$1')
    .replace(LINK, '$1')
    .replace(STRONG, '$2')
    .replace(EMPHASIS, '$1')
    .replace(STRIKE, '$1')
    .replace(CODE, '$1')
    .replace(ESCAPE, '$1');
}

export function markdownPlainText(markdown: string): string {
  const lines: string[] = [];
  let inFence = false;
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      // Code is quoted as written.
      lines.push(line);
      continue;
    }
    if (RULE.test(line) && line.trim().length > 0) {
      continue;
    }
    lines.push(plainLine(line));
  }
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
