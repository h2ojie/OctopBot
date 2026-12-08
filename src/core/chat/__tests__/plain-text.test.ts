import { markdownPlainText } from '../plain-text';

describe('markdownPlainText', () => {
  it('keeps prose and paragraph breaks', () => {
    expect(markdownPlainText('First line.\nSecond line.\n\n\n\nNext paragraph.')).toBe(
      'First line.\nSecond line.\n\nNext paragraph.',
    );
  });

  it('drops heading, quote and emphasis markers', () => {
    expect(markdownPlainText('## Title ##\n> quoted **bold** and *soft* ~~gone~~ `code`')).toBe(
      'Title\nquoted bold and soft gone code',
    );
  });

  it('keeps link and image text', () => {
    expect(markdownPlainText('See [the docs](https://example.com) ![a chart](x.png)')).toBe(
      'See the docs a chart',
    );
  });

  it('turns bullets into dots and keeps ordered numbers', () => {
    expect(markdownPlainText('- one\n  * nested\n1. first')).toBe('• one\n  • nested\n1. first');
  });

  it('quotes fenced code as written, without the fences', () => {
    expect(markdownPlainText('Run:\n```sh\necho **hi**\n```\nDone.')).toBe(
      'Run:\necho **hi**\nDone.',
    );
  });

  it('drops rules and tab-separates table cells', () => {
    expect(markdownPlainText('| a | b |\n|---|:-:|\n| 1 | 2 |\n\n---\nend')).toBe(
      'a\tb\n1\t2\n\nend',
    );
  });

  it('leaves snake_case and escaped characters readable', () => {
    expect(markdownPlainText('set max_tokens and 2 \\* 3')).toBe('set max_tokens and 2 * 3');
  });
});
