import {
  hitlCallViews,
  isMachineHitlDescription,
  summarizeHitlArgs,
  truncateValue,
} from '../hitl-view';

describe('summarizeHitlArgs', () => {
  it('puts the telling arguments first and the rest behind details', () => {
    const view = summarizeHitlArgs({
      timeout: 30,
      command: 'ls -la',
      cwd: 'src',
    });
    expect(view.primary).toEqual([{ key: 'command', value: 'ls -la' }]);
    expect(view.extra).toEqual([
      { key: 'timeout', value: '30' },
      { key: 'cwd', value: 'src' },
    ]);
  });

  it('keeps at most three primary arguments in priority order', () => {
    const view = summarizeHitlArgs({
      action: 'click',
      selector: '#go',
      url: 'https://example.com',
      query: 'q',
      pattern: 'p',
    });
    expect(view.primary.map(row => row.key)).toEqual(['url', 'query', 'pattern']);
    expect(view.extra.map(row => row.key)).toEqual(['action', 'selector']);
  });

  it('hides empty values and plumbing keys', () => {
    const view = summarizeHitlArgs({
      path: 'notes.md',
      session_id: 's-1',
      profile: 'default',
      content: '',
      tags: [],
      meta: {},
      flag: null,
    });
    expect(view.primary).toEqual([{ key: 'path', value: 'notes.md' }]);
    expect(view.extra).toEqual([]);
  });

  it('promotes the first plain argument when no well-known key is present', () => {
    const view = summarizeHitlArgs({ items: [1, 2], title: 'Report', draft: true });
    expect(view.primary).toEqual([{ key: 'title', value: 'Report' }]);
    expect(view.extra).toEqual([
      { key: 'items', value: '[1,2]' },
      { key: 'draft', value: 'true' },
    ]);
  });

  it('truncates long values', () => {
    const long = 'x'.repeat(1000);
    const view = summarizeHitlArgs({ command: long, content: long });
    expect(view.primary[0]?.value).toHaveLength(300);
    expect(view.primary[0]?.value.endsWith('…')).toBe(true);
    expect(view.extra[0]?.value).toHaveLength(600);
  });

  it('accepts args sent as a JSON string, and keeps a non-JSON string as one row', () => {
    expect(summarizeHitlArgs('{"url":"https://example.com"}').primary).toEqual([
      { key: 'url', value: 'https://example.com' },
    ]);
    expect(summarizeHitlArgs('rm -rf build')).toEqual({
      primary: [{ key: 'args', value: 'rm -rf build' }],
      extra: [],
    });
  });

  it('returns nothing for missing or non-object args', () => {
    expect(summarizeHitlArgs(undefined)).toEqual({ primary: [], extra: [] });
    expect(summarizeHitlArgs([1, 2])).toEqual({ primary: [], extra: [] });
    expect(summarizeHitlArgs('  ')).toEqual({ primary: [], extra: [] });
  });
});

describe('truncateValue', () => {
  it('leaves short text alone and ends cut text with an ellipsis', () => {
    expect(truncateValue('short', 10)).toBe('short');
    expect(truncateValue('abcdefghijkl', 6)).toBe('abcde…');
  });
});

describe('isMachineHitlDescription', () => {
  it('recognizes the harness dump and leaves prose alone', () => {
    expect(isMachineHitlDescription('Tool execution requires approval')).toBe(true);
    expect(isMachineHitlDescription('Tool: execute\nArgs: {"command": "ls"}')).toBe(true);
    expect(isMachineHitlDescription('Delete the old build folder')).toBe(false);
    expect(isMachineHitlDescription('   ')).toBe(false);
  });
});

describe('hitlCallViews', () => {
  it('lists tool calls with their action index and skips questions', () => {
    const calls = hitlCallViews({
      pending_id: 'p',
      action_requests: [
        { name: 'ask_user_question', args: { questions: [] } },
        { name: 'web_fetch', args: { url: 'https://example.com' }, description: 'Read the page' },
      ],
    });
    expect(calls).toEqual([
      {
        name: 'web_fetch',
        actionIndex: 1,
        description: 'Read the page',
        primary: [{ key: 'url', value: 'https://example.com' }],
        extra: [],
      },
    ]);
  });

  it('reads a legacy pause that names its tool at the top level', () => {
    expect(hitlCallViews({ pending_id: 'p', tool: 'bash', arguments: { command: 'pwd' } })).toEqual(
      [{ name: 'bash', primary: [{ key: 'command', value: 'pwd' }], extra: [] }],
    );
    expect(hitlCallViews({ pending_id: 'p' })).toEqual([]);
  });
});
