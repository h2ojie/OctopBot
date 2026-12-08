import {
  CONVERSATION_MODES,
  conversationModeApplies,
  expertDefaultMode,
  initialConversationMode,
  isPlanExecuteUtterance,
  isRestrictedMode,
  parseConversationMode,
  pendingPlanFromDone,
  showPlanReady,
} from '../conversation-mode';

describe('conversation modes', () => {
  it('lists modes in dashboard order and falls back to Craft', () => {
    expect(CONVERSATION_MODES).toEqual(['craft', 'plan', 'ask']);
    expect(parseConversationMode('plan')).toBe('plan');
    expect(parseConversationMode('PLAN')).toBe('craft');
    expect(parseConversationMode(null)).toBe('craft');
  });

  it('marks Ask and Plan as restricted', () => {
    expect(isRestrictedMode('ask')).toBe(true);
    expect(isRestrictedMode('plan')).toBe(true);
    expect(isRestrictedMode('craft')).toBe(false);
  });

  it('opens a new conversation on the expert default, an existing one on its own mode', () => {
    expect(initialConversationMode({ isNew: true, sticky: 'ask', expertDefault: 'plan' })).toBe(
      'plan',
    );
    expect(initialConversationMode({ isNew: false, sticky: 'ask', expertDefault: 'plan' })).toBe(
      'ask',
    );
    expect(initialConversationMode({ isNew: true, sticky: null, expertDefault: undefined })).toBe(
      'craft',
    );
  });

  it('reads the default from the expert config', () => {
    expect(expertDefaultMode({ conversation_mode: 'ask' })).toBe('ask');
    expect(expertDefaultMode({})).toBeUndefined();
    expect(expertDefaultMode(null)).toBeUndefined();
  });

  it('does not apply to managed or bridge experts', () => {
    expect(conversationModeApplies({ agentId: 'main', agentKind: 'expert' })).toBe(true);
    expect(conversationModeApplies({ agentId: 'crew', agentKind: 'team' })).toBe(true);
    expect(conversationModeApplies({ agentId: 'runner', agentKind: 'managed' })).toBe(false);
    expect(conversationModeApplies({ agentId: 'bridge:peer:x', agentKind: 'expert' })).toBe(false);
  });
});

describe('plan ready', () => {
  it('reads the pending plan from done, ignoring team wrap-ups', () => {
    expect(pendingPlanFromDone({ pending_plan_path: ' plans/trip.md ' })).toBe('plans/trip.md');
    expect(pendingPlanFromDone({})).toBeNull();
    expect(pendingPlanFromDone({ pending_plan_path: '   ' })).toBeNull();
    expect(pendingPlanFromDone({ pending_plan_path: 'plans/a.md', team_wrapup: true })).toBe(
      undefined,
    );
  });

  it('shows the card only in Plan mode with a path', () => {
    expect(showPlanReady('plan', 'plans/a.md')).toBe(true);
    expect(showPlanReady('craft', 'plans/a.md')).toBe(false);
    expect(showPlanReady('plan', null)).toBe(false);
    expect(showPlanReady(null, 'plans/a.md')).toBe(false);
  });

  it('recognises the execute utterances the server switches on', () => {
    expect(isPlanExecuteUtterance('请按 plans/trip.md 执行')).toBe(true);
    expect(isPlanExecuteUtterance('Execute plans/trip-2.md')).toBe(true);
    expect(isPlanExecuteUtterance('please execute plans/trip.md')).toBe(true);
    expect(isPlanExecuteUtterance('Execute the trip')).toBe(false);
  });
});
