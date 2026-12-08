import { MarkdownIt } from 'react-native-markdown-display';

import { safeLine } from '../markdown-safe';

// Plain CommonMark parsing: bare URLs stay text, so any link is a forged one.
const md = MarkdownIt();

describe('safeLine', () => {
  it('leaves plain text readable', () => {
    expect(safeLine('Team sync - room 3 (west_wing)')).toBe('Team sync - room 3 (west_wing)');
    expect(safeLine('张三 · 项目周会')).toBe('张三 · 项目周会');
  });

  it('collapses line breaks into one space and trims', () => {
    expect(safeLine('  first\nsecond\r\nthird\r\n\r\nfourth  ')).toBe('first second third fourth');
  });

  it('collapses Unicode line and paragraph separators', () => {
    expect(safeLine('a\u2028# b\u2029c\u0085d\ve\ff')).toBe('a \\# b c d e f');
  });

  it('escapes characters that start or wrap markdown structure', () => {
    expect(safeLine('# Heading')).toBe('\\# Heading');
    expect(safeLine('> quote')).toBe('\\> quote');
    expect(safeLine('**bold** and *em*')).toBe('\\*\\*bold\\*\\* and \\*em\\*');
    expect(safeLine('run `rm -rf`')).toBe('run \\`rm -rf\\`');
    expect(safeLine('[click](https://example.com)')).toBe('\\[click\\](https://example.com)');
    expect(safeLine('![img](x.png)')).toBe('!\\[img\\](x.png)');
    expect(safeLine('<script>')).toBe('\\<script\\>');
  });

  it('escapes backslashes so they cannot cancel an escape', () => {
    expect(safeLine('\\# not a heading')).toBe('\\\\\\# not a heading');
    expect(safeLine('C:\\path')).toBe('C:\\\\path');
  });

  it('returns an empty string for blank input', () => {
    expect(safeLine('')).toBe('');
    expect(safeLine(' \n\r\n ')).toBe('');
  });

  it('cannot forge structure when placed in a digest line', () => {
    const hostile =
      'Name\n# Injected heading\n> quote\n[link](https://example.com)\n<b>x</b> `code` **bold** *em*';
    const html = md.render(`### ${safeLine(hostile)}\n- tel: ${safeLine(hostile)}`);
    expect(html).not.toMatch(/<h1>|<a |<strong>|<em>|<code>|<b>|<blockquote>/);
    expect(html.match(/<h3>/g)).toHaveLength(1);
    expect(html.match(/<li>/g)).toHaveLength(1);
  });
});
