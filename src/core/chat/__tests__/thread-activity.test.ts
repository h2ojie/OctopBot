import {
  agentsWithActivity,
  liveThreadActivity,
  strongestActivity,
  threadActivityFromSummary,
  withThreadActivity,
} from '../thread-activity';

describe('threadActivityFromSummary', () => {
  it('is idle when neither flag is set', () => {
    expect(threadActivityFromSummary({ turn_active: false, awaiting_user: false })).toBe('idle');
  });

  it('reads a running turn as replying', () => {
    expect(threadActivityFromSummary({ turn_active: true, awaiting_user: false })).toBe('replying');
  });

  it('reads a pending approval as needing an answer', () => {
    expect(threadActivityFromSummary({ turn_active: false, awaiting_user: true })).toBe(
      'needsAnswer',
    );
  });

  it('lets a pending approval win over a running turn', () => {
    expect(threadActivityFromSummary({ turn_active: true, awaiting_user: true })).toBe(
      'needsAnswer',
    );
  });

  it('treats missing or non-boolean fields from older servers as idle', () => {
    expect(threadActivityFromSummary({})).toBe('idle');
    expect(threadActivityFromSummary({ turn_active: 'true', awaiting_user: 1 })).toBe('idle');
    expect(threadActivityFromSummary({ turn_active: null, awaiting_user: undefined })).toBe('idle');
  });
});

describe('liveThreadActivity', () => {
  it('maps the on-screen chat state', () => {
    expect(liveThreadActivity({ streaming: false, hitl: null })).toBe('idle');
    expect(liveThreadActivity({ streaming: true, hitl: null })).toBe('replying');
    expect(liveThreadActivity({ streaming: false, hitl: { pendingId: 'p1' } })).toBe('needsAnswer');
    expect(liveThreadActivity({ streaming: true, hitl: { pendingId: 'p1' } })).toBe('needsAnswer');
  });
});

describe('strongestActivity', () => {
  it('is idle for no conversations', () => {
    expect(strongestActivity([])).toBe('idle');
  });

  it('ranks needing an answer over replying over idle', () => {
    expect(strongestActivity(['idle', 'replying', 'idle'])).toBe('replying');
    expect(strongestActivity(['replying', 'needsAnswer', 'idle'])).toBe('needsAnswer');
    expect(strongestActivity(['idle', 'idle'])).toBe('idle');
  });
});

describe('agentsWithActivity', () => {
  it('lists only agents with a conversation that is not idle', () => {
    expect(
      agentsWithActivity([
        { agentId: 'a', items: [{ activity: 'idle' }] },
        { agentId: 'b', items: [{ activity: 'idle' }, { activity: 'replying' }] },
        { agentId: 'c', items: [{ activity: 'needsAnswer' }] },
        { agentId: 'd', items: [] },
      ]),
    ).toEqual(['b', 'c']);
  });
});

describe('withThreadActivity', () => {
  const items = [
    { threadId: 't1', activity: 'idle' as const },
    { threadId: 't2', activity: 'replying' as const },
  ];

  it('updates the matching conversation only', () => {
    const next = withThreadActivity(items, 't1', 'replying');
    expect(next).toEqual([
      { threadId: 't1', activity: 'replying' },
      { threadId: 't2', activity: 'replying' },
    ]);
    expect(next[1]).toBe(items[1]);
  });

  it('returns the same array when nothing changes', () => {
    expect(withThreadActivity(items, 't2', 'replying')).toBe(items);
    expect(withThreadActivity(items, 'missing', 'needsAnswer')).toBe(items);
  });
});
