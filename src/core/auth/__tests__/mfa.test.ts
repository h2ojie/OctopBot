import { defaultMfaStep, knownMfaMethods } from '@/core/auth/mfa';

describe('defaultMfaStep', () => {
  it('prefers the authenticator code, then a passkey, then a recovery code', () => {
    expect(defaultMfaStep(['recovery', 'webauthn', 'totp'])).toBe('totp');
    expect(defaultMfaStep(['recovery', 'webauthn'])).toBe('passkey');
    expect(defaultMfaStep(['recovery'])).toBe('recovery');
  });

  it('drops methods this client does not know', () => {
    expect(knownMfaMethods(['sms', 'totp'])).toEqual(['totp']);
    expect(defaultMfaStep(['sms'])).toBe('recovery');
  });
});
