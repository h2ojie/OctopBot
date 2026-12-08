import { codeClipHeight, codeGutterWidth, splitSpanLines } from '../code-lines';

describe('splitSpanLines', () => {
  it('returns one empty line for no spans', () => {
    expect(splitSpanLines([])).toEqual([[]]);
  });

  it('splits spans on newlines and keeps roles on every covered line', () => {
    const lines = splitSpanLines([
      { text: 'const', role: 'keyword' },
      { text: ' a = 1;\n', role: 'plain' },
      { text: '/* one\ntwo */', role: 'comment' },
      { text: '\n\nb', role: 'plain' },
    ]);
    expect(lines).toEqual([
      [
        { text: 'const', role: 'keyword' },
        { text: ' a = 1;', role: 'plain' },
      ],
      [{ text: '/* one', role: 'comment' }],
      [{ text: 'two */', role: 'comment' }],
      [],
      [{ text: 'b', role: 'plain' }],
    ]);
  });

  it('yields as many lines as the source has', () => {
    const source = 'a\n\nb\nc';
    expect(splitSpanLines([{ text: source, role: 'plain' }])).toHaveLength(
      source.split('\n').length,
    );
  });
});

describe('codeGutterWidth', () => {
  it('reserves at least two digits', () => {
    expect(codeGutterWidth(1, 14, 1, 18)).toBe(codeGutterWidth(99, 14, 1, 18));
  });

  it('grows with the digit count', () => {
    const two = codeGutterWidth(99, 14, 1, 18);
    const three = codeGutterWidth(999, 14, 1, 18);
    const four = codeGutterWidth(1000, 14, 1, 18);
    expect(three).toBeGreaterThan(two);
    expect(four).toBeGreaterThan(three);
  });

  it('scales the digit room with the text size, not the padding', () => {
    const base = codeGutterWidth(1000, 14, 1, 18) - 18;
    const large = codeGutterWidth(1000, 14, 2, 18) - 18;
    expect(large).toBeGreaterThanOrEqual(base * 2 - 1);
    expect(large).toBeLessThanOrEqual(base * 2 + 1);
  });
});

describe('codeClipHeight', () => {
  it('matches the fixed clip at the default text size', () => {
    expect(codeClipHeight(9, 21, 1, 24)).toBe(9 * 21 + 24);
  });

  it('keeps the same number of lines visible at larger text sizes', () => {
    expect(codeClipHeight(9, 21, 1.5, 24)).toBe(Math.ceil(9 * 21 * 1.5) + 24);
  });
});
