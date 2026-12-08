import { captchaBridgeHtml } from '@/core/captcha/bridge-html';

const page = (provider: string, siteKey = 'site-key') =>
  captchaBridgeHtml({ provider, siteKey, locale: 'zh', background: '#FAFAFA' });

describe('captchaBridgeHtml', () => {
  it('loads the same vendor scripts as the web console', () => {
    expect(page('turnstile')).toContain('https://challenges.cloudflare.com/turnstile/v0/api.js');
    expect(page('hcaptcha')).toContain('https://js.hcaptcha.com/1/api.js');
    expect(page('recaptcha')).toContain('https://www.google.com/recaptcha/api.js');
    expect(page('recaptcha-v3', 'v3-key')).toContain(
      'https://www.google.com/recaptcha/api.js?render=',
    );
    expect(page('recaptcha-v3', 'v3-key')).toContain('"siteKey":"v3-key"');
    expect(page('tencent')).toContain('https://turing.captcha.qcloud.com/TJCaptcha.js');
    expect(page('geetest-v4')).toContain('https://static.geetest.com/v4/gt4.js');
  });

  it('packs a GeeTest result the way the server verifies it', () => {
    expect(page('geetest')).toContain('captcha_output');
    expect(page('geetest')).toContain('pass_token');
    expect(page('gt4')).toContain('"provider":"geetest-v4"');
  });

  it('packs a Tencent ticket as ticket:randstr', () => {
    expect(page('tencent')).toContain("res.ticket + ':'");
  });

  it('does not let a site key close the script tag', () => {
    const html = page('turnstile', '</script><script>alert(1)</script>');
    expect(html).not.toContain('</script><script>alert');
    expect(html).toContain('\\u003c/script>');
  });

  it('follows the UI locale', () => {
    const en = captchaBridgeHtml({
      provider: 'turnstile',
      siteKey: 'k',
      locale: 'en',
      background: '#000',
    });
    expect(en).toContain('"hl":"en"');
    const zh = page('geetest-v4');
    expect(zh).toContain('"geeLang":"zho"');
  });
});
