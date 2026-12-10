import { parseReplyMarkdown } from '@/utils/reply-markdown';

describe('reply selection boundaries', () => {
  it('keeps ordered starts, delimiters and nested list markers in reading order', () => {
    const sections = parseReplyMarkdown(
      '0) Zero\n1) One\n   - Nested\n\n     7. Seven\n     8. Eight\n2) Two',
    );
    expect(sections).toHaveLength(1);
    const [section] = sections;
    if (section.type !== 'prose') throw new Error('Expected continuous prose');
    expect(section.lines.map(line => line.prefix)).toEqual([
      '0) ',
      '1) ',
      '   • ',
      '     7. ',
      '     8. ',
      '2) ',
    ]);
  });

  it('keeps later paragraphs of an item indented and prefixes nested quotes', () => {
    const [section] = parseReplyMarkdown(
      '- First\n\n  Later\n\n  > Quoted\n  >\n  > > Deeper\n\nLast',
    );
    if (section.type !== 'prose') throw new Error('Expected continuous prose');
    expect(section.lines.map(({ prefix, quoted }) => [prefix, quoted])).toEqual([
      ['• ', false],
      ['  ', false],
      ['  │ ', true],
      ['  │ │ ', true],
      ['', false],
    ]);
  });

  it('splits around nested fences, indented code, tables and dividers without losing list numbers', () => {
    const sections = parseReplyMarkdown(
      [
        '3. First',
        '',
        '   ~~~ts',
        '   x',
        '   ~~~',
        '',
        '   More',
        '4. Next',
        '',
        '> | Head |',
        '> | --- |',
        '> | Cell |',
        '',
        '    indented',
        '',
        '---',
        '',
        'Last',
      ].join('\n'),
    );
    expect(
      sections.map(section =>
        section.type === 'prose' ? section.lines.map(line => line.prefix) : section.node.type,
      ),
    ).toEqual([['3. '], 'fence', ['   ', '4. '], 'table', 'code_block', 'hr', ['']]);
    expect(sections[1]).toMatchObject({ listDepth: 1, node: { content: 'x\n', sourceInfo: 'ts' } });
    expect(sections[3]).toMatchObject({ quoted: true });
  });

  it('preserves a marker when an item starts with a complex block or is empty', () => {
    const sections = parseReplyMarkdown('- ~~~\n  x\n  ~~~\n-\n- Last');
    expect(sections).toMatchObject([
      { type: 'prose', lines: [{ prefix: '•' }] },
      { type: 'block', node: { type: 'fence' } },
      { type: 'prose', lines: [{ prefix: '• ' }, { prefix: '• ' }] },
    ]);
    expect(parseReplyMarkdown('')).toEqual([]);
  });

  it('only isolates a linked paragraph for hosts that need a separate link handler', () => {
    const text = 'First\n\nSecond\n\n**[Nested link](https://example.org)**\n\nThird\n\nFourth';
    expect(parseReplyMarkdown(text)).toMatchObject([{ type: 'prose', containsLink: true }]);
    expect(
      parseReplyMarkdown(text, true).map(
        section => section.type === 'prose' && [section.lines.length, section.containsLink],
      ),
    ).toEqual([
      [2, false],
      [1, true],
      [2, false],
    ]);
  });
});
