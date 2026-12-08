import type { KnowledgeBase, OctopUser } from '../api/types';

/** Module permission every knowledge write route checks (admins hold all). */
const KNOWLEDGE_PERMISSION = 'knowledge_bases';

type Actor = Pick<OctopUser, 'id' | 'username' | 'role' | 'permissions'>;
type BaseOwner = Pick<KnowledgeBase, 'owner_user_id' | 'owner_username'>;

function isAdmin(user: Actor): boolean {
  return user.role === 'admin';
}

/**
 * Whether the user may create knowledge bases at all. Mirrors the server's
 * `require_permission("knowledge_bases")` on every write route, so it is
 * also the first half of `canWriteKnowledgeBase`.
 */
export function canCreateKnowledgeBase(user: Actor | null | undefined): boolean {
  if (!user) {
    return false;
  }
  return isAdmin(user) || (user.permissions ?? []).includes(KNOWLEDGE_PERMISSION);
}

/**
 * Owner check. `owner_user_id` is the server's own key; a payload without it
 * falls back to the username so an older server still recognises the owner.
 */
export function isKnowledgeBaseOwner(user: Actor, base: BaseOwner): boolean {
  if (base.owner_user_id !== undefined && base.owner_user_id !== null) {
    return String(base.owner_user_id) === String(user.id);
  }
  return Boolean(base.owner_username) && base.owner_username === user.username;
}

/**
 * Whether the user may change a base: rename or delete it, upload, add
 * notes, rename or delete documents, retry indexing. The server allows the
 * owner and admins; shared bases are read-only for everyone else.
 */
export function canWriteKnowledgeBase(
  user: Actor | null | undefined,
  base: BaseOwner | null | undefined,
): boolean {
  if (!user || !base || !canCreateKnowledgeBase(user)) {
    return false;
  }
  return isAdmin(user) || isKnowledgeBaseOwner(user, base);
}
