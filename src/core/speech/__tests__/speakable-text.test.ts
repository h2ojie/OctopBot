import { chunkSpeech, speakableText, speechLanguage } from '../speakable-text';

describe('speakableText', () => {
  it('drops fenced code blocks, keeping the prose around them', () => {
    const md = ['Run this:', '', '```bash', 'rm -rf build', '```', '', 'Then rebuild.'].join('\n');
    expect(speakableText(md)).toBe('Run this:\n\nThen rebuild.');
  });

  it('drops tilde fences and an unterminated fence at the end', () => {
    expect(speakableText('Before\n~~~\ncode\n~~~\nAfter')).toBe('Before\nAfter');
    expect(speakableText('Text\n```js\nconst a = 1;')).toBe('Text');
  });

  it('keeps link labels and drops URLs and images', () => {
    expect(
      speakableText('See [the docs](https://example.com/docs) and ![chart](x.png) here.'),
    ).toBe('See the docs and here.');
    expect(speakableText('Visit https://example.com/a?b=c now.')).toBe('Visit now.');
    expect(speakableText('Mail <mailto:someone@example.com> please.')).toBe('Mail please.');
  });

  it('removes emphasis, inline code and strike markers', () => {
    expect(speakableText('A **bold** and *italic* and `code` and ~~old~~ word.')).toBe(
      'A bold and italic and code and old word.',
    );
    expect(speakableText('__strong__ _em_')).toBe('strong em');
  });

  it('leaves snake_case and arithmetic alone', () => {
    expect(speakableText('Set max_retry_count to 2 * 3 * 4.')).toBe(
      'Set max_retry_count to 2 * 3 * 4.',
    );
  });

  it('reads headings and list items as sentences', () => {
    const md = ['## Steps', '', '- Open settings', '- [x] Pick a voice', '1. Save'].join('\n');
    expect(speakableText(md)).toBe('Steps.\n\nOpen settings.\nPick a voice.\nSave.');
  });

  it('ends Chinese structural lines with a Chinese stop', () => {
    expect(speakableText('# 步骤\n- 打开设置')).toBe('步骤。\n打开设置。');
  });

  it('keeps existing punctuation on list items', () => {
    expect(speakableText('- Done!\n- Really?')).toBe('Done!\nReally?');
  });

  it('reads tables row by row without the delimiter row', () => {
    const md = ['| Name | Price |', '| :--- | ---: |', '| Tea | $3 |', '| Cake | $5 |'].join('\n');
    expect(speakableText(md)).toBe('Name, Price.\nTea, $3.\nCake, $5.');
  });

  it('joins Chinese table cells with a Chinese comma', () => {
    expect(speakableText('| 名称 | 价格 |\n|---|---|\n| 茶 | 3 元 |')).toBe(
      '名称，价格。\n茶，3 元。',
    );
  });

  it('strips blockquotes, rules and html tags', () => {
    expect(speakableText('> quoted line\n\n---\n\nline<br>break')).toBe(
      'quoted line\n\nline break',
    );
  });

  it('unescapes markdown escapes', () => {
    expect(speakableText('1\\. not a list \\*star\\*')).toBe('1. not a list *star*');
  });

  it('returns empty text when only code remains', () => {
    expect(speakableText('```\nonly code\n```')).toBe('');
    expect(speakableText('![img](a.png)')).toBe('');
  });
});

describe('speechLanguage', () => {
  it('detects mostly-Chinese text', () => {
    expect(speechLanguage('今天天气很好，适合出门 walk')).toBe('zh');
  });

  it('detects mostly-English text', () => {
    expect(speechLanguage('The weather is nice today, 好')).toBe('en');
  });
});

describe('chunkSpeech', () => {
  it('returns one chunk for short text', () => {
    expect(chunkSpeech('Hello there. How are you?')).toEqual(['Hello there. How are you?']);
  });

  it('keeps the first chunk short and later chunks larger', () => {
    const sentence = 'This sentence has some words in it. ';
    const text = sentence.repeat(40);
    const chunks = chunkSpeech(text, { firstMax: 80, max: 300 });
    expect(chunks[0].length).toBeLessThanOrEqual(80);
    for (const chunk of chunks.slice(1)) {
      expect(chunk.length).toBeLessThanOrEqual(300);
    }
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.join(' ')).toBe(text.trim());
  });

  it('splits Chinese at sentence marks', () => {
    const chunks = chunkSpeech('第一句话。第二句话！第三句话？', { firstMax: 6, max: 6 });
    expect(chunks).toEqual(['第一句话。', '第二句话！', '第三句话？']);
  });

  it('does not split inside decimals', () => {
    expect(chunkSpeech('Pi is 3.14 roughly. Next.', { firstMax: 20, max: 20 })).toEqual([
      'Pi is 3.14 roughly.',
      'Next.',
    ]);
  });

  it('cuts an over-long sentence at a comma, then a space, then hard', () => {
    const text = `${'word '.repeat(10)}, ${'more '.repeat(10)}`;
    const chunks = chunkSpeech(text, { firstMax: 60, max: 60 });
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(60);
    }
    expect(chunks[0].endsWith(',')).toBe(true);

    const solid = 'x'.repeat(130);
    expect(chunkSpeech(solid, { firstMax: 50, max: 50 })).toEqual([
      'x'.repeat(50),
      'x'.repeat(50),
      'x'.repeat(30),
    ]);
  });

  it('never exceeds the server text limit with default options', () => {
    const chunks = chunkSpeech('长'.repeat(20_000));
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(8000);
    }
  });

  it('returns nothing for blank text', () => {
    expect(chunkSpeech('  \n ')).toEqual([]);
  });
});
