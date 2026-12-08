import { conversationShareActions } from '../share-actions';

describe('conversationShareActions', () => {
  it('offers share and copy before a link exists', () => {
    expect(conversationShareActions(false)).toEqual(['share', 'copy']);
  });

  it('adds stop sharing once a link is live', () => {
    expect(conversationShareActions(true)).toEqual(['share', 'copy', 'stop']);
  });
});
