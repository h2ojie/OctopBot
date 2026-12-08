import { canCreateKnowledgeBase, canWriteKnowledgeBase, isKnowledgeBaseOwner } from '../access';

const member = { id: '7', username: 'member', role: 'user', permissions: ['knowledge_bases'] };
const viewer = { id: '8', username: 'viewer', role: 'user', permissions: ['experts'] };
const admin = { id: '1', username: 'root', role: 'admin', permissions: [] };

describe('canCreateKnowledgeBase', () => {
  it('needs the knowledge_bases permission or the admin role', () => {
    expect(canCreateKnowledgeBase(member)).toBe(true);
    expect(canCreateKnowledgeBase(admin)).toBe(true);
    expect(canCreateKnowledgeBase(viewer)).toBe(false);
    expect(canCreateKnowledgeBase(null)).toBe(false);
  });
});

describe('isKnowledgeBaseOwner', () => {
  it('compares numeric owner ids with the string user id', () => {
    expect(isKnowledgeBaseOwner(member, { owner_user_id: 7, owner_username: null })).toBe(true);
    expect(isKnowledgeBaseOwner(member, { owner_user_id: 9, owner_username: 'member' })).toBe(
      false,
    );
  });

  it('falls back to the username when the payload has no owner id', () => {
    expect(isKnowledgeBaseOwner(member, { owner_username: 'member' })).toBe(true);
    expect(isKnowledgeBaseOwner(member, { owner_username: 'someone' })).toBe(false);
    expect(isKnowledgeBaseOwner(member, { owner_username: null })).toBe(false);
  });
});

describe('canWriteKnowledgeBase', () => {
  const own = { owner_user_id: 7, owner_username: 'member' };
  const shared = { owner_user_id: 2, owner_username: 'other' };

  it('lets the owner with the permission write', () => {
    expect(canWriteKnowledgeBase(member, own)).toBe(true);
  });

  it('keeps shared bases read-only for non-owners', () => {
    expect(canWriteKnowledgeBase(member, shared)).toBe(false);
  });

  it('lets admins write any base', () => {
    expect(canWriteKnowledgeBase(admin, shared)).toBe(true);
  });

  it('denies an owner whose role lost the knowledge permission', () => {
    expect(canWriteKnowledgeBase({ ...member, permissions: [] }, own)).toBe(false);
  });

  it('denies when the user or base is not known yet', () => {
    expect(canWriteKnowledgeBase(null, own)).toBe(false);
    expect(canWriteKnowledgeBase(member, null)).toBe(false);
  });
});
