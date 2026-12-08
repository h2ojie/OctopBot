/**
 * Launch-time session restore — pure decision logic, storage-agnostic.
 *
 * A stored token alone cannot render the app: screens need the signed-in
 * profile. The profile from the last successful check is cached next to the
 * token so a launch without a reachable server (offline, slow proxy) opens
 * the app instead of the sign-in screen. Only a definitive rejection from
 * the server ends the session; "could not ask" never does.
 */
import { OctopApiError } from './api/errors';
import type { OctopUser } from './api/types';

/** Outcome of asking the server who the stored token belongs to. */
export type SessionCheck =
  | { kind: 'pending' }
  | { kind: 'valid'; user: OctopUser }
  /** The server answered: the token or the account is no longer good. */
  | { kind: 'rejected' }
  /** No answer (network, timeout, proxy error): nothing is known. */
  | { kind: 'unavailable' };

export type RestoredSession =
  | { phase: 'signedOut'; expired: boolean }
  /** Token but no cached profile: hold the launch screen for the check. */
  | { phase: 'checking' }
  /** `verified` is false while the profile is the cached copy. */
  | { phase: 'signedIn'; user: OctopUser; verified: boolean };

export function resolveRestoredSession(input: {
  hasToken: boolean;
  cached: OctopUser | null;
  check: SessionCheck;
}): RestoredSession {
  const { hasToken, cached, check } = input;
  if (!hasToken) {
    return { phase: 'signedOut', expired: false };
  }
  switch (check.kind) {
    case 'valid':
      return { phase: 'signedIn', user: check.user, verified: true };
    case 'rejected':
      return { phase: 'signedOut', expired: true };
    case 'pending':
      return cached ? { phase: 'signedIn', user: cached, verified: false } : { phase: 'checking' };
    case 'unavailable':
      // Without a cached profile there is nothing to show; the token stays
      // stored, and signing in again replaces it.
      return cached
        ? { phase: 'signedIn', user: cached, verified: false }
        : { phase: 'signedOut', expired: false };
  }
}

/**
 * Whether a failed `GET /api/auth/me` is the server saying no. 401s
 * (`AUTH_FAILED`, `TOKEN_EXPIRED`) and `USER_DISABLED` (403, also sent for a
 * deleted account) are; everything else — network errors, timeouts, 5xx,
 * proxy pages — is not.
 */
export function classifySessionCheckError(error: unknown): 'rejected' | 'unavailable' {
  if (error instanceof OctopApiError && (error.isAuthFailure || error.code === 'USER_DISABLED')) {
    return 'rejected';
  }
  return 'unavailable';
}

interface CachedProfile {
  baseUrl: string;
  user: OctopUser;
}

/** The profile fields screens read; anything else the server sends is dropped. */
export function serializeCachedProfile(baseUrl: string, user: OctopUser): string {
  const profile: CachedProfile = {
    baseUrl,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      display_name: user.display_name,
      locale: user.locale,
      permissions: user.permissions,
      has_password: user.has_password,
      avatar_icon: user.avatar_icon,
      avatar_url: user.avatar_url,
    },
  };
  return JSON.stringify(profile);
}

/**
 * Reads a cached profile back. Returns null for garbage, older shapes, or a
 * profile saved for a different server than the stored one.
 */
export function parseCachedProfile(raw: string | null, baseUrl: string): OctopUser | null {
  if (!raw) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const { baseUrl: savedFor, user } = parsed as { baseUrl?: unknown; user?: unknown };
  if (savedFor !== baseUrl || typeof user !== 'object' || user === null) {
    return null;
  }
  const u = user as Record<string, unknown>;
  // The server sends a numeric id; the contract types it as a string.
  const idOk = typeof u.id === 'string' || typeof u.id === 'number';
  if (
    !idOk ||
    typeof u.username !== 'string' ||
    typeof u.role !== 'string' ||
    !Array.isArray(u.permissions) ||
    !u.permissions.every(p => typeof p === 'string')
  ) {
    return null;
  }
  return user as OctopUser;
}

/** Same profile as far as the app renders it (used to skip no-op updates). */
export function sameProfile(a: OctopUser, b: OctopUser): boolean {
  return serializeCachedProfile('', a) === serializeCachedProfile('', b);
}
