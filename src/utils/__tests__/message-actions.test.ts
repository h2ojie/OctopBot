import { editReplacesDraft, messageActions } from '../message-actions';

describe('messageActions', () => {
  it('offers copy, select and edit on an idle user message', () => {
    expect(messageActions('user', 'hello', { busy: false })).toEqual(['copy', 'select', 'edit']);
  });

  it('drops edit while a reply is streaming', () => {
    expect(messageActions('user', 'hello', { busy: true })).toEqual(['copy', 'select']);
  });

  it('offers copy, select and share on a reply, regenerate only when allowed', () => {
    expect(messageActions('assistant', 'answer', { busy: false })).toEqual([
      'copy',
      'select',
      'share',
    ]);
    expect(messageActions('assistant', 'answer', { busy: false, canRegenerate: true })).toEqual([
      'copy',
      'select',
      'share',
      'regenerate',
    ]);
  });

  it('never regenerates while busy', () => {
    expect(messageActions('assistant', 'answer', { busy: true, canRegenerate: true })).toEqual([
      'copy',
      'select',
      'share',
    ]);
  });

  it('offers branching last, and never while busy', () => {
    expect(
      messageActions('assistant', 'answer', { busy: false, canRegenerate: true, canFork: true }),
    ).toEqual(['copy', 'select', 'share', 'regenerate', 'fork']);
    expect(messageActions('assistant', 'answer', { busy: false, canFork: true })).toEqual([
      'copy',
      'select',
      'share',
      'fork',
    ]);
    expect(messageActions('assistant', 'answer', { busy: true, canFork: true })).toEqual([
      'copy',
      'select',
      'share',
    ]);
    expect(messageActions('user', 'hello', { busy: false, canFork: true })).toEqual([
      'copy',
      'select',
      'edit',
    ]);
  });

  it('offers nothing for a message without text', () => {
    expect(messageActions('user', '  \n', { busy: false })).toEqual([]);
    expect(messageActions('assistant', '', { busy: false, canRegenerate: true })).toEqual([]);
  });
});

describe('editReplacesDraft', () => {
  it('lets an empty or blank composer be filled without asking', () => {
    expect(editReplacesDraft('', 'hello')).toBe(false);
    expect(editReplacesDraft('  \n', 'hello')).toBe(false);
  });

  it('does not ask when the draft already is that message', () => {
    expect(editReplacesDraft('hello ', 'hello')).toBe(false);
  });

  it('asks before replacing a different unsent draft', () => {
    expect(editReplacesDraft('half-written thought', 'hello')).toBe(true);
  });
});
