import { collapsedPreview, toolInputView, toolOutputView } from '../tool-details';

describe('toolInputView', () => {
  it('lists key fields first, then the rest, and pretty-prints the input', () => {
    const view = toolInputView('{"timeout":30,"command":"ls -la","env":{"A":"1"},"cwd":"/tmp"}');
    expect(view.fields).toEqual([
      { key: 'command', value: 'ls -la' },
      { key: 'timeout', value: '30' },
      { key: 'cwd', value: '/tmp' },
    ]);
    expect(view.pretty).toBe(
      JSON.stringify({ timeout: 30, command: 'ls -la', env: { A: '1' }, cwd: '/tmp' }, null, 2),
    );
  });

  it('caps the number of fields and flattens long values', () => {
    const long = 'word '.repeat(100);
    const view = toolInputView(JSON.stringify({ a: 1, b: 2, c: 3, d: 4, e: 5, query: long }));
    expect(view.fields).toHaveLength(4);
    expect(view.fields[0].key).toBe('query');
    expect(view.fields[0].value.endsWith('…')).toBe(true);
    expect(view.fields[0].value).not.toContain('  ');
  });

  it('uses the last whole object when chunks concatenated full objects', () => {
    const view = toolInputView('{"query":"a"}{"query":"ab"}');
    expect(view.fields).toEqual([{ key: 'query', value: 'ab' }]);
  });

  it('ignores braces inside strings when looking for the last object', () => {
    const view = toolInputView('{"x":1}{"text":"a } b"}');
    expect(view.fields).toEqual([{ key: 'text', value: 'a } b' }]);
  });

  it('shows unparseable or cut-off input as is', () => {
    expect(toolInputView('{"command":"ls')).toEqual({ fields: [], pretty: '{"command":"ls' });
  });

  it('returns nothing for empty input', () => {
    expect(toolInputView(undefined)).toEqual({ fields: [], pretty: '' });
    expect(toolInputView('  ')).toEqual({ fields: [], pretty: '' });
  });

  it('pretty-prints non-object JSON without fields', () => {
    expect(toolInputView('[1,2]')).toEqual({ fields: [], pretty: '[\n  1,\n  2\n]' });
  });
});

describe('toolOutputView', () => {
  it('pretty-prints JSON output', () => {
    expect(toolOutputView('{"ok":true}')).toBe('{\n  "ok": true\n}');
  });

  it('keeps plain text and broken JSON as they are', () => {
    expect(toolOutputView('line one\nline two')).toBe('line one\nline two');
    expect(toolOutputView('{"cut')).toBe('{"cut');
    expect(toolOutputView(undefined)).toBe('');
  });
});

describe('collapsedPreview', () => {
  it('returns null when the text fits', () => {
    expect(collapsedPreview('short', 10)).toBeNull();
  });

  it('cuts at a line break near the limit', () => {
    const text = `${'a'.repeat(80)}\n${'b'.repeat(80)}`;
    expect(collapsedPreview(text, 100)).toBe('a'.repeat(80));
  });

  it('cuts at the limit when no line break is close', () => {
    const text = 'c'.repeat(300);
    expect(collapsedPreview(text, 100)).toBe('c'.repeat(100));
  });
});
