import { OctopApiError } from '../api/errors';
import type { OctopUser } from '../api/types';
import {
  classifySessionCheckError,
  parseCachedProfile,
  resolveRestoredSession,
  sameProfile,
  serializeCachedProfile,
} from '../session-restore';

const BASE = 'https://octop.example.com';

const user: OctopUser = {
  id: '1',
  username: 'demo',
  role: 'user',
  display_name: 'Demo',
  locale: 'en',
  permissions: ['chat'],
};

describe('resolveRestoredSession', () => {
  it('signs out without a token, whatever else is known', () => {
    for (const check of [
      { kind: 'pending' } as const,
      { kind: 'valid', user } as const,
      { kind: 'unavailable' } as const,
    ]) {
      expect(resolveRestoredSession({ hasToken: false, cached: user, check })).toEqual({
        phase: 'signedOut',
        expired: false,
      });
    }
  });

  it('opens the app on the cached profile while the check is pending', () => {
    expect(
      resolveRestoredSession({ hasToken: true, cached: user, check: { kind: 'pending' } }),
    ).toEqual({ phase: 'signedIn', user, verified: false });
  });

  it('waits on the check when there is no cached profile', () => {
    expect(
      resolveRestoredSession({ hasToken: true, cached: null, check: { kind: 'pending' } }),
    ).toEqual({ phase: 'checking' });
  });

  it('uses the server profile once the check succeeds', () => {
    const fresh = { ...user, display_name: 'Renamed' };
    expect(
      resolveRestoredSession({
        hasToken: true,
        cached: user,
        check: { kind: 'valid', user: fresh },
      }),
    ).toEqual({ phase: 'signedIn', user: fresh, verified: true });
    expect(
      resolveRestoredSession({ hasToken: true, cached: null, check: { kind: 'valid', user } }),
    ).toEqual({ phase: 'signedIn', user, verified: true });
  });

  it('signs out as expired only when the server rejects the token', () => {
    for (const cached of [user, null]) {
      expect(
        resolveRestoredSession({ hasToken: true, cached, check: { kind: 'rejected' } }),
      ).toEqual({ phase: 'signedOut', expired: true });
    }
  });

  it('keeps the cached session when the server cannot be reached', () => {
    expect(
      resolveRestoredSession({ hasToken: true, cached: user, check: { kind: 'unavailable' } }),
    ).toEqual({ phase: 'signedIn', user, verified: false });
  });

  it('falls back to sign-in, not expired, when unreachable with nothing cached', () => {
    expect(
      resolveRestoredSession({ hasToken: true, cached: null, check: { kind: 'unavailable' } }),
    ).toEqual({ phase: 'signedOut', expired: false });
  });
});

describe('classifySessionCheckError', () => {
  it('treats 401 codes and disabled accounts as a rejection', () => {
    expect(classifySessionCheckError(new OctopApiError(401, 'AUTH_FAILED', 'invalid token'))).toBe(
      'rejected',
    );
    expect(classifySessionCheckError(new OctopApiError(401, 'TOKEN_EXPIRED', 'expired'))).toBe(
      'rejected',
    );
    expect(classifySessionCheckError(new OctopApiError(401, 'HTTP_ERROR', 'HTTP 401'))).toBe(
      'rejected',
    );
    expect(
      classifySessionCheckError(new OctopApiError(403, 'USER_DISABLED', 'user not active')),
    ).toBe('rejected');
  });

  it('treats network failures, timeouts and server errors as unknown', () => {
    expect(
      classifySessionCheckError(new OctopApiError(0, 'NETWORK_ERROR', 'request timed out')),
    ).toBe('unavailable');
    expect(classifySessionCheckError(new OctopApiError(502, 'HTTP_ERROR', 'HTTP 502'))).toBe(
      'unavailable',
    );
    expect(classifySessionCheckError(new OctopApiError(503, 'HTTP_ERROR', 'HTTP 503'))).toBe(
      'unavailable',
    );
    expect(classifySessionCheckError(new OctopApiError(500, 'INTERNAL', 'boom'))).toBe(
      'unavailable',
    );
    expect(classifySessionCheckError(new TypeError('Network request failed'))).toBe('unavailable');
  });
});

describe('cached profile', () => {
  it('round-trips the profile for the same server', () => {
    const raw = serializeCachedProfile(BASE, { ...user, avatar_url: '/api/users/1/avatar' });
    expect(parseCachedProfile(raw, BASE)).toEqual({ ...user, avatar_url: '/api/users/1/avatar' });
  });

  it('keeps only profile fields', () => {
    const extra = { ...user, sso_linked: true, allowed_backend_types: ['local'] } as OctopUser;
    const parsed = parseCachedProfile(serializeCachedProfile(BASE, extra), BASE);
    expect(parsed).toEqual(user);
  });

  it('accepts the numeric id the server sends', () => {
    const numeric = { ...user, id: 7 as unknown as string };
    expect(parseCachedProfile(serializeCachedProfile(BASE, numeric), BASE)?.id).toBe(7);
  });

  it('ignores a profile saved for another server', () => {
    const raw = serializeCachedProfile(BASE, user);
    expect(parseCachedProfile(raw, 'https://other.example.com')).toBeNull();
  });

  it('ignores missing or malformed data', () => {
    expect(parseCachedProfile(null, BASE)).toBeNull();
    expect(parseCachedProfile('', BASE)).toBeNull();
    expect(parseCachedProfile('not json', BASE)).toBeNull();
    expect(parseCachedProfile('null', BASE)).toBeNull();
    expect(parseCachedProfile(JSON.stringify({ baseUrl: BASE }), BASE)).toBeNull();
    expect(
      parseCachedProfile(JSON.stringify({ baseUrl: BASE, user: { id: '1', username: 'x' } }), BASE),
    ).toBeNull();
    expect(
      parseCachedProfile(
        JSON.stringify({ baseUrl: BASE, user: { ...user, permissions: [1] } }),
        BASE,
      ),
    ).toBeNull();
  });

  it('compares profiles by the fields the app renders', () => {
    expect(sameProfile(user, { ...user })).toBe(true);
    expect(sameProfile(user, { ...user, display_name: 'Other' })).toBe(false);
    expect(sameProfile(user, { ...user, sso_linked: true } as OctopUser)).toBe(true);
  });
});
