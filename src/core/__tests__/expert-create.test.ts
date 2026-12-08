import {
  BLANK_EXPERT_TEMPLATE,
  buildExpertCreateBody,
  canSubmitExpertDraft,
  expertCreateFailure,
} from '../expert-create';

describe('buildExpertCreateBody', () => {
  it('trims fields and starts from the blank template', () => {
    expect(
      buildExpertCreateBody({
        name: '  Travel planner ',
        description: ' Plans trips ',
        rolePrompt: '\nYou plan trips on a budget.\n',
      }),
    ).toEqual({
      name: 'Travel planner',
      description: 'Plans trips',
      system_prompt: 'You plan trips on a budget.',
      template_name: BLANK_EXPERT_TEMPLATE,
    });
  });

  it('omits empty optional fields instead of sending blanks', () => {
    const body = buildExpertCreateBody({ name: 'Notes', description: '  ', rolePrompt: '' });
    expect(body).toEqual({ name: 'Notes', template_name: 'default' });
    expect('description' in body).toBe(false);
    expect('system_prompt' in body).toBe(false);
  });
});

describe('canSubmitExpertDraft', () => {
  it('needs a non-blank name only', () => {
    expect(canSubmitExpertDraft({ name: ' ', description: 'x', rolePrompt: 'y' })).toBe(false);
    expect(canSubmitExpertDraft({ name: 'A', description: '', rolePrompt: '' })).toBe(true);
  });
});

describe('expertCreateFailure', () => {
  it.each([
    ['AGENT_NAME_TAKEN', 'nameTaken'],
    ['AGENT_QUOTA_EXCEEDED', 'quota'],
    ['FORBIDDEN', 'notAllowed'],
    ['BACKEND_TYPE_NOT_ALLOWED', 'notAllowed'],
    ['NETWORK_ERROR', 'unconfirmed'],
    ['HTTP_ERROR', 'generic'],
    [undefined, 'generic'],
  ] as const)('maps %p to %p', (code, kind) => {
    expect(expertCreateFailure(code)).toBe(kind);
  });
});
