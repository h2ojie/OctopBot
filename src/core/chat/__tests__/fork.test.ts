import { forkRequest } from '../fork';
import type { ChatTurn } from '../turn-reducer';

const user = (id: string, text = 'question'): ChatTurn => ({ kind: 'user', id, text });
const answer = (id: string, text: string, extra: Partial<ChatTurn> = {}): ChatTurn =>
  ({ kind: 'assistant', id, text, ...extra }) as ChatTurn;

describe('forkRequest', () => {
  it('counts the newest answer as one', () => {
    const turns = [user('u1'), answer('a1', 'first'), user('u2'), answer('a2', 'second')];
    expect(forkRequest(turns, 'a2')).toEqual({ assistant_turns_from_end: 1, content: 'second' });
    expect(forkRequest(turns, 'a1')).toEqual({ assistant_turns_from_end: 2, content: 'first' });
  });

  it('skips intermediate rows that also called tools, as the server does', () => {
    const turns = [
      user('u1'),
      answer('h0', 'let me look', { intermediate: true }),
      answer('h1', 'found it', { messageId: 'msg-1' }),
      user('u2'),
      answer('a2', 'next'),
    ];
    expect(forkRequest(turns, 'h1')).toEqual({
      assistant_turns_from_end: 2,
      content: 'found it',
      message_id: 'msg-1',
    });
  });

  it('refuses an intermediate row, a user turn, an empty reply and an unknown id', () => {
    const turns = [
      user('u1'),
      answer('h0', 'let me look', { intermediate: true }),
      answer('a1', '  '),
    ];
    expect(forkRequest(turns, 'h0')).toBeNull();
    expect(forkRequest(turns, 'u1')).toBeNull();
    expect(forkRequest(turns, 'a1')).toBeNull();
    expect(forkRequest(turns, 'missing')).toBeNull();
  });

  it('ignores error and approval rows after the reply', () => {
    const turns: ChatTurn[] = [
      user('u1'),
      answer('a1', ' done \n'),
      user('u2'),
      { kind: 'error', id: 'e1', text: 'failed' },
    ];
    expect(forkRequest(turns, 'a1')).toEqual({ assistant_turns_from_end: 1, content: 'done' });
  });
});
