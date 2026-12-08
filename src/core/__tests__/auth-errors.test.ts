import { OctopApiError, parseApiError } from '../api/errors';
import {
  checkNewPassword,
  classifyLoginError,
  classifyPasswordChangeError,
  MIN_PASSWORD_LENGTH,
} from '../auth-errors';

/** Builds an error the way HttpClient does from a server envelope. */
function envelope(status: number, code: string, details?: Record<string, unknown>) {
  return parseApiError(status, { error: { code, message: 'server text', details } });
}

describe('classifyLoginError', () => {
  it('maps wrong credentials', () => {
    expect(classifyLoginError(envelope(401, 'AUTH_FAILED'))).toEqual({ kind: 'bad_credentials' });
  });

  it('maps setup-required from the route and from the lockdown middleware', () => {
    expect(classifyLoginError(envelope(409, 'SETUP_REQUIRED'))).toEqual({ kind: 'setup' });
    expect(classifyLoginError(parseApiError(503, { setup_required: true }))).toEqual({
      kind: 'setup',
    });
  });

  it('maps a lockout with the wait the server reports', () => {
    expect(
      classifyLoginError(envelope(429, 'LOGIN_LOCKED', { retry_after_seconds: 540, minutes: 9 })),
    ).toEqual({ kind: 'locked', minutes: 9 });
    expect(classifyLoginError(envelope(429, 'LOGIN_LOCKED', { retry_after_seconds: 61 }))).toEqual({
      kind: 'locked',
      minutes: 2,
    });
    expect(classifyLoginError(envelope(429, 'LOGIN_LOCKED', { retry_after_seconds: 5 }))).toEqual({
      kind: 'locked',
      minutes: 1,
    });
    expect(classifyLoginError(envelope(429, 'LOGIN_LOCKED'))).toEqual({
      kind: 'locked',
      minutes: null,
    });
    expect(classifyLoginError(envelope(429, 'LOGIN_LOCKED', { minutes: 'soon' }))).toEqual({
      kind: 'locked',
      minutes: null,
    });
  });

  it('maps disabled accounts and captcha requirements', () => {
    expect(classifyLoginError(envelope(403, 'USER_DISABLED'))).toEqual({ kind: 'disabled' });
    expect(classifyLoginError(envelope(400, 'CAPTCHA_REQUIRED'))).toEqual({ kind: 'captcha' });
    expect(classifyLoginError(envelope(400, 'CAPTCHA_FAILED'))).toEqual({ kind: 'captcha' });
  });

  it('reads network failures and 5xx as the server being unavailable', () => {
    expect(classifyLoginError(new OctopApiError(0, 'NETWORK_ERROR', 'request timed out'))).toEqual({
      kind: 'unavailable',
    });
    expect(classifyLoginError(parseApiError(503, 'Service Unavailable'))).toEqual({
      kind: 'unavailable',
    });
    expect(classifyLoginError(parseApiError(502, 'Bad Gateway'))).toEqual({ kind: 'unavailable' });
    expect(classifyLoginError(envelope(500, 'INTERNAL_ERROR'))).toEqual({ kind: 'unavailable' });
  });

  it('falls back to unknown for anything else', () => {
    expect(classifyLoginError(envelope(400, 'SOMETHING_NEW'))).toEqual({ kind: 'unknown' });
    expect(classifyLoginError(parseApiError(422, { detail: 'validation failed' }))).toEqual({
      kind: 'unknown',
    });
    expect(classifyLoginError(new Error('boom'))).toEqual({ kind: 'unknown' });
  });
});

describe('classifyPasswordChangeError', () => {
  it('maps each server code', () => {
    expect(classifyPasswordChangeError(envelope(401, 'AUTH_FAILED'))).toBe('bad_old');
    expect(classifyPasswordChangeError(envelope(400, 'PASSWORD_TOO_WEAK'))).toBe('too_weak');
    expect(classifyPasswordChangeError(envelope(400, 'PASSWORD_SAME_AS_OLD'))).toBe('same_as_old');
    expect(classifyPasswordChangeError(envelope(400, 'PASSWORD_NOT_SET'))).toBe('not_set');
  });

  it('falls back to unknown', () => {
    expect(classifyPasswordChangeError(new OctopApiError(0, 'NETWORK_ERROR', 'x'))).toBe('unknown');
    expect(classifyPasswordChangeError(envelope(500, 'INTERNAL_ERROR'))).toBe('unknown');
    expect(classifyPasswordChangeError(undefined)).toBe('unknown');
  });
});

describe('checkNewPassword', () => {
  it('matches the server minimum length', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(checkNewPassword('abc1234', 'old')).toBe('too_short');
    expect(checkNewPassword('abcd1234', 'old')).toBeNull();
  });

  it('requires a letter and a digit', () => {
    expect(checkNewPassword('abcdefgh', 'old')).toBe('needs_letter_and_digit');
    expect(checkNewPassword('12345678', 'old')).toBe('needs_letter_and_digit');
    expect(checkNewPassword('!!!!!!!!', 'old')).toBe('needs_letter_and_digit');
  });

  it('counts non-Latin letters as letters, like the server', () => {
    expect(checkNewPassword('密码密码密码12', 'old')).toBeNull();
  });

  it('rejects reusing the current password before other rules', () => {
    expect(checkNewPassword('short', 'short')).toBe('same_as_old');
    expect(checkNewPassword('abcd1234', 'abcd1234')).toBe('same_as_old');
  });
});
