import {
  captchaMode,
  captchaNeedsToken,
  canonicalCaptchaProvider,
  slideCompleted,
} from '@/core/captcha/widget';

describe('captchaMode', () => {
  it('maps every provider the web console offers', () => {
    expect(captchaMode('slider')).toBe('slider');
    expect(captchaMode('turnstile')).toBe('checkbox');
    expect(captchaMode('hcaptcha')).toBe('checkbox');
    expect(captchaMode('recaptcha')).toBe('checkbox');
    expect(captchaMode('recaptcha-v3')).toBe('invisible');
    expect(captchaMode('tencent')).toBe('popup');
    expect(captchaMode('geetest-v4')).toBe('popup');
  });

  it('follows the server aliases', () => {
    expect(canonicalCaptchaProvider('gt4')).toBe('geetest-v4');
    expect(captchaMode('geetest')).toBe('popup');
    expect(captchaMode('tcaptcha')).toBe('popup');
    expect(captchaMode('recaptcha_v3')).toBe('invisible');
  });

  it('treats an unknown provider as unsupported', () => {
    expect(captchaMode('sms')).toBe('unsupported');
    expect(captchaNeedsToken('sms')).toBe(false);
  });

  it('asks for a token from every vendor and not from the slider', () => {
    expect(captchaNeedsToken('slider')).toBe(false);
    expect(captchaNeedsToken('turnstile')).toBe(true);
    expect(captchaNeedsToken('recaptcha-v3')).toBe(true);
  });
});

describe('slideCompleted', () => {
  it('completes at the web threshold and springs back before it', () => {
    expect(slideCompleted(92, 100)).toBe(true);
    expect(slideCompleted(91, 100)).toBe(false);
    expect(slideCompleted(10, 0)).toBe(false);
  });
});
