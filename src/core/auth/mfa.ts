import type { MfaMethod } from '@/core/api/types';

export type MfaStep = 'totp' | 'recovery' | 'passkey';

const KNOWN: readonly MfaMethod[] = ['totp', 'webauthn', 'recovery'];

export function knownMfaMethods(methods: readonly string[]): MfaMethod[] {
  return methods.filter((method): method is MfaMethod =>
    (KNOWN as readonly string[]).includes(method),
  );
}

/**
 * Which factor to show first. Same order as the web login page:
 * authenticator code, then passkey, then a recovery code.
 */
export function defaultMfaStep(methods: readonly string[]): MfaStep {
  const known = knownMfaMethods(methods);
  if (known.includes('totp')) {
    return 'totp';
  }
  if (known.includes('webauthn')) {
    return 'passkey';
  }
  return 'recovery';
}
