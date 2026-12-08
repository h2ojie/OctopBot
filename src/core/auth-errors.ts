/**
 * Sign-in and change-password failures, mapped from the server's error codes
 * (`ErrorCode` in the Octop server) to the cases the app has copy for.
 * Pure logic: screens turn the result into localized text.
 */
import { OctopApiError } from './api/errors';

export type LoginFailure =
  | { kind: 'bad_credentials' }
  | { kind: 'setup' }
  /** `minutes` until the lock lifts, when the server says. */
  | { kind: 'locked'; minutes: number | null }
  | { kind: 'disabled' }
  /** The server wants a captcha token; the app cannot produce one. */
  | { kind: 'captcha' }
  /** No usable answer: network failure, or a 5xx from the server or a proxy. */
  | { kind: 'unavailable' }
  | { kind: 'unknown' };

export function classifyLoginError(error: unknown): LoginFailure {
  if (!(error instanceof OctopApiError)) {
    return { kind: 'unknown' };
  }
  switch (error.code) {
    case 'AUTH_FAILED':
      return { kind: 'bad_credentials' };
    case 'SETUP_REQUIRED':
      return { kind: 'setup' };
    case 'LOGIN_LOCKED':
      return { kind: 'locked', minutes: lockMinutes(error.details) };
    case 'USER_DISABLED':
      return { kind: 'disabled' };
    case 'CAPTCHA_REQUIRED':
    case 'CAPTCHA_FAILED':
      return { kind: 'captcha' };
    case 'NETWORK_ERROR':
      return { kind: 'unavailable' };
  }
  return error.status >= 500 ? { kind: 'unavailable' } : { kind: 'unknown' };
}

/** `LOGIN_LOCKED` details carry `minutes` (rounded up) and `retry_after_seconds`. */
function lockMinutes(details: Record<string, unknown> | undefined): number | null {
  const minutes = details?.minutes;
  if (typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0) {
    return Math.ceil(minutes);
  }
  const seconds = details?.retry_after_seconds;
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) {
    return Math.max(1, Math.ceil(seconds / 60));
  }
  return null;
}

export type PasswordChangeFailure =
  | 'bad_old'
  | 'too_weak'
  | 'same_as_old'
  /** Directory / SSO account without a local password. */
  | 'not_set'
  | 'unknown';

export function classifyPasswordChangeError(error: unknown): PasswordChangeFailure {
  if (!(error instanceof OctopApiError)) {
    return 'unknown';
  }
  switch (error.code) {
    case 'AUTH_FAILED':
      return 'bad_old';
    case 'PASSWORD_TOO_WEAK':
      return 'too_weak';
    case 'PASSWORD_SAME_AS_OLD':
      return 'same_as_old';
    case 'PASSWORD_NOT_SET':
      return 'not_set';
  }
  return 'unknown';
}

/** Server rule (`validate_password_policy`): minimum length. */
export const MIN_PASSWORD_LENGTH = 8;

export type NewPasswordProblem = 'same_as_old' | 'too_short' | 'needs_letter_and_digit';

/**
 * Checks a new password against the server's rules before sending it, in the
 * server's order. The server also rejects a short list of common passwords,
 * which stays a server-side check (`PASSWORD_TOO_WEAK`).
 */
export function checkNewPassword(password: string, oldPassword: string): NewPasswordProblem | null {
  if (oldPassword.length > 0 && password === oldPassword) {
    return 'same_as_old';
  }
  // Code points, like Python's len().
  if (Array.from(password).length < MIN_PASSWORD_LENGTH) {
    return 'too_short';
  }
  if (!/\p{L}/u.test(password) || !/\p{Nd}/u.test(password)) {
    return 'needs_letter_and_digit';
  }
  return null;
}
