import { activeOutlineTurnId, buildOutlineEntries } from '../outline-turns';
import type { ChatTurn } from '../turn-reducer';

const fallbacks = { image: 'Image', file: 'File' };

describe('buildOutlineEntries', () => {
  it('extracts user turns with 1-based zero-padded order and original turn indices', () => {
    const turns: ChatTurn[] = [
      { kind: 'user', id: 'u1', text: 'First line\n  second   line', at: 1000 },
      { kind: 'assistant', id: 'a1', text: 'Reply 1' },
      { kind: 'error', id: 'e1', text: 'Transient error' },
      {
        kind: 'user',
        id: 'u2',
        text: '   ',
        attachments: [
          { type: 'image', workspace_path: 'uploads/photo.png', filename: 'photo.png' },
        ],
        at: 2000,
      },
      { kind: 'assistant', id: 'a2', text: 'Reply 2' },
      {
        kind: 'user',
        id: 'u3',
        text: '',
        attachments: [{ type: 'image', workspace_path: '' }],
      },
    ];

    expect(buildOutlineEntries(turns, fallbacks)).toEqual([
      {
        id: 'u1',
        turnIndex: 0,
        order: 1,
        orderLabel: '01',
        preview: 'First line second line',
        at: 1000,
      },
      {
        id: 'u2',
        turnIndex: 3,
        order: 2,
        orderLabel: '02',
        preview: 'photo.png',
        at: 2000,
      },
      {
        id: 'u3',
        turnIndex: 5,
        order: 3,
        orderLabel: '03',
        preview: 'Image',
        at: undefined,
      },
    ]);
  });

  it('formats double-digit orders without an extra leading zero', () => {
    const turns: ChatTurn[] = Array.from({ length: 10 }, (_, i) => ({
      kind: 'user',
      id: `u${i + 1}`,
      text: `Prompt ${i + 1}`,
    }));
    const entries = buildOutlineEntries(turns, fallbacks);
    expect(entries[8].orderLabel).toBe('09');
    expect(entries[9].orderLabel).toBe('10');
  });
});

describe('activeOutlineTurnId', () => {
  const entries = buildOutlineEntries(
    [
      { kind: 'user', id: 'u1', text: 'One' },
      { kind: 'assistant', id: 'a1', text: 'Reply 1' },
      { kind: 'user', id: 'u2', text: 'Two' },
      { kind: 'assistant', id: 'a2', text: 'Reply 2' },
      { kind: 'user', id: 'u3', text: 'Three' },
      { kind: 'assistant', id: 'a3', text: 'Reply 3' },
    ],
    fallbacks,
  );

  it('returns null when there are no user prompts', () => {
    expect(activeOutlineTurnId([], 0, false)).toBeNull();
  });

  it('highlights the latest prompt when at bottom or before visibility is known', () => {
    expect(activeOutlineTurnId(entries, 1, true)).toBe('u3');
    expect(activeOutlineTurnId(entries, null, false)).toBe('u3');
  });

  it('highlights the prompt owning the currently visible assistant reply', () => {
    expect(activeOutlineTurnId(entries, 0, false)).toBe('u1');
    expect(activeOutlineTurnId(entries, 1, false)).toBe('u1');
    expect(activeOutlineTurnId(entries, 2, false)).toBe('u2');
    expect(activeOutlineTurnId(entries, 3, false)).toBe('u2');
    expect(activeOutlineTurnId(entries, 5, false)).toBe('u3');
  });
});
