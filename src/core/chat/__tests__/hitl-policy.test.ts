import {
  ASK_POLICY,
  isBypassPolicy,
  nextSessionPolicy,
  parseHitlSessionPolicy,
  sessionApprovalTools,
} from '../hitl-policy';

describe('parseHitlSessionPolicy', () => {
  it('returns null when the server sends no policy field', () => {
    expect(parseHitlSessionPolicy(undefined)).toBeNull();
    expect(parseHitlSessionPolicy(null)).toBeNull();
    expect(parseHitlSessionPolicy('allow_all')).toBeNull();
  });

  it('reads every mode and normalizes tool lists', () => {
    expect(parseHitlSessionPolicy({ mode: 'ask' })).toEqual(ASK_POLICY);
    expect(parseHitlSessionPolicy({ mode: 'allow_all', tools: ['x'] })).toEqual({
      mode: 'allow_all',
    });
    expect(
      parseHitlSessionPolicy({ mode: 'allow_tools', tools: [' bash ', 'bash', 3, ''] }),
    ).toEqual({ mode: 'allow_tools', tools: ['bash'] });
    expect(parseHitlSessionPolicy({ mode: 'smart' })).toEqual({ mode: 'smart' });
    expect(parseHitlSessionPolicy({ mode: 'smart', tools: ['ls'] })).toEqual({
      mode: 'smart',
      tools: ['ls'],
    });
  });

  it('treats an empty allow list and unknown modes as ask', () => {
    expect(parseHitlSessionPolicy({ mode: 'allow_tools', tools: [] })).toEqual(ASK_POLICY);
    expect(parseHitlSessionPolicy({ mode: 'later' })).toEqual(ASK_POLICY);
  });
});

describe('isBypassPolicy', () => {
  it('is true for every mode except ask', () => {
    expect(isBypassPolicy({ mode: 'allow_all' })).toBe(true);
    expect(isBypassPolicy({ mode: 'allow_tools', tools: ['a'] })).toBe(true);
    expect(isBypassPolicy({ mode: 'smart' })).toBe(true);
    expect(isBypassPolicy(ASK_POLICY)).toBe(false);
    expect(isBypassPolicy(null)).toBe(false);
    expect(isBypassPolicy(undefined)).toBe(false);
  });
});

describe('sessionApprovalTools', () => {
  it('lists each approvable tool once', () => {
    expect(
      sessionApprovalTools([
        { name: 'bash', allowedDecisions: ['approve', 'reject'] },
        { name: 'web_fetch', allowedDecisions: ['approve'] },
        { name: 'bash', allowedDecisions: ['approve', 'reject'] },
      ]),
    ).toEqual(['bash', 'web_fetch']);
  });

  it('offers nothing for questions, tools that cannot be approved, or no actions', () => {
    expect(
      sessionApprovalTools([
        { name: 'bash', allowedDecisions: ['approve'] },
        { name: 'ask_user_question', allowedDecisions: ['respond'] },
      ]),
    ).toBeNull();
    expect(sessionApprovalTools([{ name: 'edit_file', allowedDecisions: ['reject'] }])).toBeNull();
    expect(sessionApprovalTools([])).toBeNull();
    expect(sessionApprovalTools(undefined)).toBeNull();
  });
});

describe('nextSessionPolicy', () => {
  it('allows everything for allow_all, whatever came before', () => {
    expect(nextSessionPolicy(ASK_POLICY, 'allow_all', ['bash'])).toEqual({ mode: 'allow_all' });
    expect(nextSessionPolicy({ mode: 'smart' }, 'allow_all', [])).toEqual({ mode: 'allow_all' });
  });

  it('adds the tools to the ones the chat already allows', () => {
    expect(nextSessionPolicy(undefined, 'allow_tools', ['bash'])).toEqual({
      mode: 'allow_tools',
      tools: ['bash'],
    });
    expect(
      nextSessionPolicy({ mode: 'allow_tools', tools: ['ls'] }, 'allow_tools', ['bash', 'ls']),
    ).toEqual({ mode: 'allow_tools', tools: ['ls', 'bash'] });
  });

  it('keeps an allow-all or smart chat in its mode', () => {
    expect(nextSessionPolicy({ mode: 'allow_all' }, 'allow_tools', ['bash'])).toEqual({
      mode: 'allow_all',
    });
    expect(nextSessionPolicy({ mode: 'smart' }, 'allow_tools', ['bash'])).toEqual({
      mode: 'smart',
      tools: ['bash'],
    });
  });

  it('falls back to ask when there is nothing to allow', () => {
    expect(nextSessionPolicy(null, 'allow_tools', [])).toEqual(ASK_POLICY);
  });
});
