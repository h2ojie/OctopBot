/**
 * Login captcha modes, matching the web console's widget catalog
 * (`dashboard/src/pages/Login/captchaAdapters.ts`) and the server registry.
 * The slider never produces a token; every other mode does.
 */

export const SLIDE_COMPLETE_RATIO = 0.92;

export type CaptchaMode = 'slider' | 'checkbox' | 'invisible' | 'popup' | 'unsupported';

const ALIASES: Record<string, string> = {
  geetest: 'geetest-v4',
  geetest4: 'geetest-v4',
  gt4: 'geetest-v4',
  tcaptcha: 'tencent',
  recaptcha_v3: 'recaptcha-v3',
};

const MODES: Record<string, CaptchaMode> = {
  slider: 'slider',
  turnstile: 'checkbox',
  hcaptcha: 'checkbox',
  recaptcha: 'checkbox',
  'recaptcha-v3': 'invisible',
  tencent: 'popup',
  'geetest-v4': 'popup',
};

/** Canonical provider slug, so a server alias selects the same widget. */
export function canonicalCaptchaProvider(provider: string): string {
  const key = provider.trim().toLowerCase();
  return ALIASES[key] ?? key;
}

export function captchaMode(provider: string): CaptchaMode {
  return MODES[canonicalCaptchaProvider(provider)] ?? 'unsupported';
}

/** True when login must send `captcha_token`. The slider is local-only. */
export function captchaNeedsToken(provider: string): boolean {
  const mode = captchaMode(provider);
  return mode !== 'slider' && mode !== 'unsupported';
}

/**
 * The drag counts as complete once the thumb has travelled this far.
 * A short release springs back, the same threshold the web slider uses.
 */
export function slideCompleted(offset: number, maxOffset: number): boolean {
  return maxOffset > 0 && offset / maxOffset >= SLIDE_COMPLETE_RATIO;
}
