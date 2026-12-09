import { promptHeaderIndices } from '../prompt-headers';
import type { ChatTurn } from '../turn-reducer';

it('pins only prompts and accounts for the history header, a partial first exchange and prepends', () => {
  const rows: ChatTurn[] = [
    { kind: 'assistant', id: 'a0', text: 'previous answer' },
    { kind: 'user', id: 'u1', text: 'first' },
    { kind: 'assistant', id: 'a1', text: 'answer' },
    { kind: 'user', id: 's1', text: 'pending', steerPending: true },
    { kind: 'user', id: 'u2', text: 'second' },
  ];
  expect(promptHeaderIndices(rows)).toEqual([2, 5]);
  expect(promptHeaderIndices([{ kind: 'user', id: 'u0', text: 'older' }, ...rows])).toEqual([
    1, 3, 6,
  ]);
});
