/**
 * Markdown → text a speech engine can read. Pure TypeScript.
 *
 * Replies are markdown; reading the source aloud would voice every `#`, `|`
 * and URL. Code is skipped rather than spelled out, links keep their label,
 * tables read row by row, and lines that end without punctuation (headings,
 * list items, table rows) get a stop so the voice pauses between them.
 */

const HAN = /[\u3400-\u9fff\uf900-\ufaff]/u;
const HAN_GLOBAL = /[\u3400-\u9fff\uf900-\ufaff]/gu;
const LATIN_GLOBAL = /[A-Za-z]/g;
/** Punctuation that already makes a speech engine pause. */
const TERMINAL = /[.!?;:。！？；：…,，、]$/u;

/** Speakable plain text for a markdown reply; empty when nothing is left to read. */
export function speakableText(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let fence: string | null = null;

  for (const raw of lines) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(raw);
    if (fence !== null) {
      if (fenceMatch?.[1].startsWith(fence)) {
        fence = null;
      }
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      continue;
    }

    let line = raw.trim();
    if (line === '') {
      out.push('');
      continue;
    }
    // Thematic breaks and table delimiter rows carry nothing to say.
    if (
      /^([-*_])(\s*\1){2,}$/.test(line) ||
      /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line)
    ) {
      continue;
    }

    let structural = false;
    if (/^#{1,6}\s+/.test(line)) {
      line = line.replace(/^#{1,6}\s+/, '').replace(/\s+#+\s*$/, '');
      structural = true;
    }
    while (/^>\s?/.test(line)) {
      line = line.replace(/^>\s?/, '');
    }
    if (/^([-*+]|\d{1,3}[.)])\s+/.test(line)) {
      line = line.replace(/^([-*+]|\d{1,3}[.)])\s+/, '').replace(/^\[[ xX]\]\s+/, '');
      structural = true;
    }
    if (line.startsWith('|') || (line.includes(' | ') && line.split('|').length > 2)) {
      const cells = line
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map(cell => inline(cell))
        .filter(cell => cell.length > 0);
      line = cells.join(HAN.test(cells.join('')) ? '，' : ', ');
      structural = true;
    } else {
      line = inline(line);
    }

    if (line === '') {
      continue;
    }
    if (structural && !TERMINAL.test(line)) {
      line += HAN.test(line.slice(-1)) ? '。' : '.';
    }
    out.push(line);
  }

  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Private-use stand-in for an escaped character, so no marker rule sees it. */
const ESCAPE_BASE = 0xe000;
const ESCAPED = /[\ue000-\ue07f]/gu;

/** Inline markdown → words: links keep labels, code keeps contents, markers go. */
function inline(text: string): string {
  return (
    text
      .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, (_match, char: string) =>
        String.fromCharCode(ESCAPE_BASE + char.charCodeAt(0)),
      )
      // Images say nothing useful aloud.
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
      .replace(/<(https?:\/\/|mailto:)[^>]+>/gi, '')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/<\/?[A-Za-z][^>]*>/g, ' ')
      .replace(/`+([^`]*)`+/g, '$1')
      .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
      .replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?!\w)/g, '$1$2')
      .replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1$2')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
      .replace(ESCAPED, char => String.fromCharCode(char.charCodeAt(0) - ESCAPE_BASE))
      .replace(/[ \t]{2,}/g, ' ')
      .trim()
  );
}

/** Mostly-Chinese text reads with a Chinese voice, anything else with an English one. */
export function speechLanguage(text: string): 'zh' | 'en' {
  const han = text.match(HAN_GLOBAL)?.length ?? 0;
  const latin = text.match(LATIN_GLOBAL)?.length ?? 0;
  // A Han character carries about a word; Latin letters come ~5 to a word.
  return han * 4 >= latin ? 'zh' : 'en';
}

export interface ChunkOptions {
  /** Upper bound for the first chunk, kept short so audio starts quickly. */
  firstMax?: number;
  /** Upper bound for every later chunk. */
  max?: number;
}

const DEFAULT_FIRST_MAX = 160;
const DEFAULT_MAX = 800;

/**
 * Splits speakable text into synthesis requests at sentence boundaries. The
 * first chunk is short so playback starts while the rest is synthesized;
 * a sentence longer than the limit is cut at a comma or space, then hard.
 */
export function chunkSpeech(text: string, options: ChunkOptions = {}): string[] {
  const firstMax = options.firstMax ?? DEFAULT_FIRST_MAX;
  const max = Math.max(options.max ?? DEFAULT_MAX, firstMax);
  const pieces = sentences(text);
  const chunks: string[] = [];
  let current = '';

  const limit = () => (chunks.length === 0 ? firstMax : max);
  const flush = () => {
    const trimmed = current.trim();
    if (trimmed) {
      chunks.push(trimmed);
    }
    current = '';
  };

  for (const piece of pieces) {
    if (!piece.trim()) {
      continue;
    }
    if (current && (current + piece).trim().length > limit()) {
      flush();
    }
    let rest = piece;
    while (rest.trim().length > limit()) {
      const cut = cutPoint(rest, limit());
      current += rest.slice(0, cut);
      rest = rest.slice(cut);
      flush();
    }
    current += rest;
  }
  flush();
  return chunks;
}

/** Sentence-ending marks; a Latin "." only counts before whitespace (not "3.14"). */
const STOPS = new Set(['。', '！', '？', '!', '?', '；', ';', '\n']);
/** Closing marks that belong to the sentence they follow. */
const CLOSERS = /["'”’)\]）」』\s]/u;

/** Text → sentences, each keeping its punctuation and trailing space. */
function sentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    const next = text[i + 1] as string | undefined;
    const ends = STOPS.has(char) || (char === '.' && (next === undefined || /\s/.test(next)));
    i += 1;
    if (ends) {
      while (i < text.length && (STOPS.has(text[i]) || CLOSERS.test(text[i]))) {
        i += 1;
      }
      out.push(text.slice(start, i));
      start = i;
    }
  }
  if (start < text.length) {
    out.push(text.slice(start));
  }
  return out;
}

/** Where to cut an over-long sentence: last comma, then last space, else hard. */
function cutPoint(text: string, limit: number): number {
  const window = text.slice(0, limit);
  const comma = Math.max(
    window.lastIndexOf('，'),
    window.lastIndexOf(','),
    window.lastIndexOf('、'),
    window.lastIndexOf('：'),
    window.lastIndexOf(':'),
  );
  if (comma > limit / 3) {
    return comma + 1;
  }
  const space = window.lastIndexOf(' ');
  if (space > limit / 3) {
    return space + 1;
  }
  return limit;
}
