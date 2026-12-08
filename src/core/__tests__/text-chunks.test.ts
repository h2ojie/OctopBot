import { chunkText, DEFAULT_CHUNK_CHARS, type TextChunk } from '../text-chunks';

function texts(chunks: TextChunk[]): string[] {
  return chunks.map(chunk => chunk.text);
}

/** Every chunk is a contiguous slice and only whitespace is ever skipped. */
function expectFaithful(source: string, chunks: TextChunk[], maxChars: number) {
  let cursor = source.length - source.trimStart().length;
  for (const chunk of chunks) {
    expect(source.slice(chunk.start, chunk.start + chunk.text.length)).toBe(chunk.text);
    expect(source.slice(cursor, chunk.start).trim()).toBe('');
    expect(chunk.key).toBe(String(chunk.start));
    // Cut points are trimmed; leading indentation is content and stays.
    expect(chunk.text).toBe(chunk.text.trimEnd());
    expect(chunk.text.startsWith('\n')).toBe(false);
    // A lone surrogate pair may push a single hard cut one unit over.
    expect(chunk.text.length).toBeLessThanOrEqual(Math.max(maxChars, 2));
    cursor = chunk.start + chunk.text.length;
  }
  expect(source.slice(cursor).trim()).toBe('');
  // Nothing but whitespace is lost.
  expect(texts(chunks).join('').replace(/\s/g, '')).toBe(source.replace(/\s/g, ''));
}

describe('chunkText', () => {
  it('returns nothing for empty or blank text', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText(' \n\n\t ')).toEqual([]);
  });

  it('keeps a short document as one trimmed chunk', () => {
    expect(chunkText('\n\n  Hello\n\nworld  \n')).toEqual([
      { key: '4', text: 'Hello\n\nworld', start: 4, paragraphBreak: false },
    ]);
  });

  it('packs paragraphs up to the limit and breaks between them', () => {
    const source = 'aaaa\n\nbbbb\n\ncccc';
    const chunks = chunkText(source, 10);
    expect(texts(chunks)).toEqual(['aaaa\n\nbbbb', 'cccc']);
    expect(chunks.map(chunk => chunk.paragraphBreak)).toEqual([false, true]);
    expectFaithful(source, chunks, 10);
  });

  it('treats whitespace-only lines and CRLF as paragraph breaks', () => {
    const source = 'one\r\n  \r\ntwo\n \t\nthree';
    expect(texts(chunkText(source, 5))).toEqual(['one', 'two', 'three']);
  });

  it('keeps indentation of the next paragraph', () => {
    const source = 'intro\n\n    indented code';
    expect(texts(chunkText(source, 20))).toEqual(['intro', '    indented code']);
    expect(chunkText(source, 100)[0].text).toBe(source);
  });

  it('cuts a long paragraph at a line break first', () => {
    const source = 'line one here\nline two here\nline three';
    const chunks = chunkText(source, 20);
    expect(texts(chunks)).toEqual(['line one here', 'line two here', 'line three']);
    expect(chunks.every(chunk => !chunk.paragraphBreak)).toBe(true);
    expectFaithful(source, chunks, 20);
  });

  it('then at a sentence end', () => {
    const source = 'First sentence. Second sentence goes on.';
    expect(texts(chunkText(source, 24))).toEqual(['First sentence.', 'Second sentence goes on.']);
  });

  it('does not treat a decimal point as a sentence end', () => {
    const source = 'value is 3.14159 and more words';
    const chunks = chunkText(source, 16);
    expect(chunks[0].text).not.toMatch(/3\.$/);
    expectFaithful(source, chunks, 16);
  });

  it('cuts Chinese text after full-width punctuation', () => {
    const source = '第一句话写在这里。第二句话也在这里。第三句';
    expect(texts(chunkText(source, 10))).toEqual([
      '第一句话写在这里。',
      '第二句话也在这里。',
      '第三句',
    ]);
  });

  it('then at whitespace', () => {
    expect(texts(chunkText('alpha beta gamma delta', 11))).toEqual(['alpha beta', 'gamma delta']);
  });

  it('hard-cuts text without any break', () => {
    const source = 'x'.repeat(25);
    expect(texts(chunkText(source, 10))).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
  });

  it('never splits a surrogate pair', () => {
    const source = 'ab😀cd😀ef😀';
    for (const limit of [1, 2, 3, 4, 5]) {
      const chunks = chunkText(source, limit);
      for (const chunk of chunks) {
        expect(chunk.text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
        expect(chunk.text).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
      }
      expect(texts(chunks).join('')).toBe(source);
    }
  });

  it('marks only the first piece of a split paragraph as a new paragraph', () => {
    const source = `short\n\n${'word '.repeat(10).trim()}`;
    const chunks = chunkText(source, 20);
    expect(chunks[0]).toMatchObject({ text: 'short', paragraphBreak: false });
    expect(chunks.slice(1).map(chunk => chunk.paragraphBreak)).toEqual([true, false, false]);
    expectFaithful(source, chunks, 20);
  });

  it('starts a fresh chunk after a split paragraph', () => {
    const source = `${'z'.repeat(15)}\n\ntail`;
    const chunks = chunkText(source, 10);
    expect(texts(chunks)).toEqual(['z'.repeat(10), 'z'.repeat(5), 'tail']);
    expect(chunks.map(chunk => chunk.paragraphBreak)).toEqual([false, false, true]);
  });

  it('chunks a server-sized preview into bounded, faithful pieces', () => {
    const paragraph = (n: number) =>
      `Section ${n}. ${'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(
        (n % 7) + 1,
      )}\n${'续行内容，没有空格的中文段落继续写下去。'.repeat(n % 5)}`;
    const parts: string[] = [];
    for (let n = 0; parts.join('\n\n').length < 200_000; n++) parts.push(paragraph(n));
    const source = parts.join('\n\n').slice(0, 200_000);

    const chunks = chunkText(source);
    expectFaithful(source, chunks, DEFAULT_CHUNK_CHARS);
    expect(chunks.length).toBeGreaterThan(100);
    expect(chunks.length).toBeLessThan(400);
  });

  it('ignores a non-positive or fractional limit', () => {
    expect(texts(chunkText('abc', 0))).toEqual(['a', 'b', 'c']);
    expect(texts(chunkText('abcd', 2.9))).toEqual(['ab', 'cd']);
  });
});
