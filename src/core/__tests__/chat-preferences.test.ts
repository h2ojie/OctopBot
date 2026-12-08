import {
  DEFAULT_CHAT_PREFERENCES,
  chatTextScale,
  createChatPreferencesState,
  parseChatPreferences,
  serializeChatPreferences,
} from '../chat-preferences';

describe('parseChatPreferences', () => {
  it('defaults to haptics on, thinking folded, standard text', () => {
    expect(DEFAULT_CHAT_PREFERENCES).toEqual({
      replyHaptics: true,
      expandThinking: false,
      textSize: 'standard',
    });
    expect(parseChatPreferences(null)).toEqual(DEFAULT_CHAT_PREFERENCES);
    expect(parseChatPreferences('')).toEqual(DEFAULT_CHAT_PREFERENCES);
  });

  it('round-trips what it serializes', () => {
    const prefs = { replyHaptics: false, expandThinking: true, textSize: 'larger' as const };
    expect(parseChatPreferences(serializeChatPreferences(prefs))).toEqual(prefs);
  });

  it('falls back to the defaults for malformed data', () => {
    expect(parseChatPreferences('{not json')).toEqual(DEFAULT_CHAT_PREFERENCES);
    expect(parseChatPreferences('null')).toEqual(DEFAULT_CHAT_PREFERENCES);
    expect(parseChatPreferences('42')).toEqual(DEFAULT_CHAT_PREFERENCES);
  });

  it('keeps the fields it understands and defaults the rest', () => {
    expect(
      parseChatPreferences(
        JSON.stringify({ replyHaptics: 'no', expandThinking: true, textSize: 'huge', extra: 1 }),
      ),
    ).toEqual({ replyHaptics: true, expandThinking: true, textSize: 'standard' });
    expect(parseChatPreferences(JSON.stringify({ textSize: 'large' }))).toEqual({
      ...DEFAULT_CHAT_PREFERENCES,
      textSize: 'large',
    });
  });
});

describe('chatTextScale', () => {
  it('grows with each size and leaves standard untouched', () => {
    expect(chatTextScale('standard')).toBe(1);
    expect(chatTextScale('large')).toBeGreaterThan(1);
    expect(chatTextScale('larger')).toBeGreaterThan(chatTextScale('large'));
  });
});

describe('createChatPreferencesState', () => {
  const saved = serializeChatPreferences({
    replyHaptics: false,
    expandThinking: true,
    textSize: 'larger',
  });

  it('shows the stored values without writing them back', () => {
    const state = createChatPreferencesState();
    expect(state.load(saved)).toEqual({
      value: { replyHaptics: false, expandThinking: true, textSize: 'larger' },
      persist: null,
    });
  });

  it('queues a change made before the stored values arrive and lays it over them', () => {
    const state = createChatPreferencesState();
    // Shown at once, not written yet: the other fields are still defaults.
    expect(state.update({ textSize: 'large' })).toEqual({
      value: { ...DEFAULT_CHAT_PREFERENCES, textSize: 'large' },
      persist: null,
    });
    expect(state.update({ replyHaptics: true })).toEqual({
      value: { ...DEFAULT_CHAT_PREFERENCES, textSize: 'large', replyHaptics: true },
      persist: null,
    });
    const merged = { replyHaptics: true, expandThinking: true, textSize: 'large' };
    expect(state.load(saved)).toEqual({ value: merged, persist: merged });
  });

  it('writes every change once the stored values are in', () => {
    const state = createChatPreferencesState();
    state.load(saved);
    const next = { replyHaptics: false, expandThinking: false, textSize: 'larger' };
    expect(state.update({ expandThinking: false })).toEqual({ value: next, persist: next });
  });

  it('keeps queued changes over defaults when the read fails', () => {
    const state = createChatPreferencesState();
    state.update({ expandThinking: true });
    const next = { ...DEFAULT_CHAT_PREFERENCES, expandThinking: true };
    expect(state.load(null)).toEqual({ value: next, persist: next });
  });

  it('ignores a second load', () => {
    const state = createChatPreferencesState();
    state.load(saved);
    state.update({ textSize: 'standard' });
    expect(state.load(null).value.textSize).toBe('standard');
  });
});
