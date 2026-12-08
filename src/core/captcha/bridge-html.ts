import { captchaMode, canonicalCaptchaProvider, type CaptchaMode } from '@/core/captcha/widget';

export interface CaptchaBridgeOptions {
  provider: string;
  siteKey: string;
  /** UI locale. Vendor widgets follow this, not the device language. */
  locale: 'zh' | 'en';
  /** Page background, so the margins match the login screen. */
  background: string;
}

/** JSON embedded in a script tag without letting a site key close the tag. */
function embed(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/**
 * A self-contained page that runs the same vendor widget the web console
 * loads, then posts `{type, token?}` back to the app.
 *
 * The WebView loads it with the Octop server as its base URL, so a site key
 * registered for that host sees the host it expects.
 */
export function captchaBridgeHtml(options: CaptchaBridgeOptions): string {
  const provider = canonicalCaptchaProvider(options.provider);
  const mode: CaptchaMode = captchaMode(provider);
  const hl = options.locale === 'zh' ? 'zh-CN' : 'en';
  const config = embed({
    provider,
    mode,
    siteKey: options.siteKey,
    hl,
    geeLang: options.locale === 'zh' ? 'zho' : 'eng',
    background: options.background,
  });
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>
  html, body { margin: 0; padding: 0; height: 100%; }
  body { display: flex; align-items: flex-start; justify-content: center; }
  #host { max-width: 100%; }
</style>
</head>
<body>
<div id="host"></div>
<script>
var CFG = ${config};
document.body.style.background = CFG.background;
var queued = false;
window.octopExecute = function () { queued = true; };
function arm(fn) {
  window.octopExecute = fn;
  if (queued) fn();
}
function post(type, extra) {
  var msg = { type: type };
  if (extra) {
    for (var key in extra) msg[key] = extra[key];
  }
  var raw = JSON.stringify(msg);
  if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
    window.ReactNativeWebView.postMessage(raw);
  }
}
function loadScript(src, onloadName) {
  return new Promise(function (resolve, reject) {
    if (onloadName) window[onloadName] = function () { resolve(); };
    var script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onerror = function () { reject(new Error('script')); };
    if (!onloadName) {
      script.onload = function () { resolve(); };
    }
    document.head.appendChild(script);
  });
}
function fit() {
  var host = document.getElementById('host');
  var wide = host.scrollWidth;
  var avail = document.documentElement.clientWidth;
  if (wide > avail && avail > 0) {
    var scale = avail / wide;
    host.style.transformOrigin = 'top center';
    host.style.transform = 'scale(' + scale + ')';
  }
}
function watch(extra) {
  extra = extra || {};
  extra.callback = function (token) { post('token', { token: token }); };
  extra['expired-callback'] = function () { post('expired'); };
  extra['error-callback'] = function () { post('error'); };
  return extra;
}
function start() {
  var provider = CFG.provider;
  if (provider === 'turnstile') {
    return loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js').then(function () {
      window.turnstile.render('#host', watch({ sitekey: CFG.siteKey, language: CFG.hl }));
      setTimeout(fit, 50);
    });
  }
  if (provider === 'hcaptcha') {
    return loadScript(
      'https://js.hcaptcha.com/1/api.js?render=explicit&onload=__octopHcaptchaOnload&hl=' + encodeURIComponent(CFG.hl),
      '__octopHcaptchaOnload',
    ).then(function () {
      window.hcaptcha.render(document.getElementById('host'), watch({ sitekey: CFG.siteKey }));
      setTimeout(fit, 50);
    });
  }
  if (provider === 'recaptcha') {
    return loadScript(
      'https://www.google.com/recaptcha/api.js?render=explicit&onload=__octopRecaptchaOnload&hl=' + encodeURIComponent(CFG.hl),
      '__octopRecaptchaOnload',
    ).then(function () {
      window.grecaptcha.render(document.getElementById('host'), watch({ sitekey: CFG.siteKey }));
      setTimeout(fit, 50);
    });
  }
  if (provider === 'recaptcha-v3') {
    return loadScript(
      'https://www.google.com/recaptcha/api.js?render=' + encodeURIComponent(CFG.siteKey) + '&hl=' + encodeURIComponent(CFG.hl),
    ).then(function () {
      arm(function () {
        window.grecaptcha.ready(function () {
          window.grecaptcha.execute(CFG.siteKey, { action: 'login' }).then(function (token) {
            post('token', { token: token });
          }).catch(function () { post('error'); });
        });
      });
    });
  }
  if (provider === 'tencent') {
    return loadScript('https://turing.captcha.qcloud.com/TJCaptcha.js').then(function () {
      arm(function () {
        try {
          var captcha = new window.TencentCaptcha(CFG.siteKey, function (res) {
            if (res && res.ret === 0 && res.ticket) {
              post('token', { token: res.ticket + ':' + (res.randstr || '') });
            } else {
              post('cancel');
            }
          }, { userLanguage: CFG.hl });
          captcha.show();
        } catch (err) {
          post('error');
        }
      });
    });
  }
  if (provider === 'geetest-v4') {
    return loadScript('https://static.geetest.com/v4/gt4.js').then(function () {
      arm(function () {
        window.initGeetest4({
          captchaId: CFG.siteKey,
          product: 'bind',
          protocol: 'https://',
          language: CFG.geeLang,
        }, function (captcha) {
          captcha.onSuccess(function () {
            var validate = captcha.getValidate();
            if (validate && validate.captcha_output) {
              post('token', { token: JSON.stringify({
                lot_number: validate.lot_number,
                captcha_output: validate.captcha_output,
                pass_token: validate.pass_token,
                gen_time: validate.gen_time,
              }) });
            } else {
              post('error');
            }
          });
          captcha.onError(function () { post('error'); });
          captcha.onClose(function () { post('cancel'); });
          captcha.onReady(function () { captcha.showCaptcha(); });
        });
      });
    });
  }
  return Promise.reject(new Error('unsupported'));
}
start().then(function () {
  post('ready');
  if (CFG.mode === 'popup' && window.octopExecute) window.octopExecute();
}).catch(function () { post('error'); });
</script>
</body>
</html>`;
}
