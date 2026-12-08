import { toolOutputText, toolResultsFromFrame } from '../tool-results';

describe('toolOutputText', () => {
  it('passes strings through and maps nullish to empty', () => {
    expect(toolOutputText('done')).toBe('done');
    expect(toolOutputText(null)).toBe('');
    expect(toolOutputText(undefined)).toBe('');
  });

  it('joins text content blocks', () => {
    expect(
      toolOutputText([
        { type: 'text', text: 'first' },
        { type: 'text', text: 'second' },
      ]),
    ).toBe('first\nsecond');
  });

  it('shows other structures as JSON', () => {
    expect(toolOutputText({ ok: true })).toBe('{\n  "ok": true\n}');
    expect(toolOutputText([{ type: 'image', url: 'x' }])).toContain('"image"');
    expect(toolOutputText([])).toBe('');
  });
});

describe('toolResultsFromFrame', () => {
  it('reads the harness message list, one result per tool message', () => {
    const results = toolResultsFromFrame({
      type: 'tool_result',
      node: 'tools',
      messages: [
        { type: 'tool', content: 'a', name: 'search_knowledge', tool_call_id: 'c1' },
        { type: 'tool', content: 'b', name: 'read_file', tool_call_id: 'c2', status: 'error' },
        { type: 'ai', content: 'not a tool result' },
      ],
    });
    expect(results).toEqual([
      { id: 'c1', name: 'search_knowledge', output: 'a', failed: false },
      { id: 'c2', name: 'read_file', output: 'b', failed: true },
    ]);
  });

  it('accepts managed-runner results without a message type', () => {
    expect(
      toolResultsFromFrame({
        type: 'tool_result',
        messages: [{ tool_call_id: 'c9', content: 'ok', status: 'success' }],
      }),
    ).toEqual([{ id: 'c9', name: '', output: 'ok', failed: false }]);
  });

  it('accepts the flat name/id/output form', () => {
    expect(
      toolResultsFromFrame({ type: 'tool_result', name: 'shell', id: 'c3', output: 'ls' }),
    ).toEqual([{ id: 'c3', name: 'shell', output: 'ls', failed: false }]);
  });

  it('returns nothing for frames without results', () => {
    expect(toolResultsFromFrame({ type: 'tool_result' })).toEqual([]);
    expect(toolResultsFromFrame(null)).toEqual([]);
  });
});
