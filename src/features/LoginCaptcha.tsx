import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { SlideCaptcha } from '@/components/SlideCaptcha';
import { captchaBridgeHtml } from '@/core/captcha/bridge-html';
import { captchaMode, captchaNeedsToken, type CaptchaMode } from '@/core/captcha/widget';
import type { CaptchaConfig } from '@/core/api/types';
import { useI18n } from '@/i18n/I18nProvider';
import {
  CaptchaSheet,
  CaptchaWebView,
  type CaptchaWebViewHandle,
} from '@/platform/captcha-webview';
import { typeScale, useTheme } from '@/theme';

export interface CaptchaTokenResult {
  /** Absent for the slider, which the server does not check. */
  token?: string;
  /** The person closed the challenge without finishing it. */
  dismissed?: boolean;
}

export interface LoginCaptchaHandle {
  /**
   * Resolve the token to send with login. Slider and an unsupported provider
   * resolve no token. Popup and invisible challenges run here, at submit.
   */
  getToken: () => Promise<CaptchaTokenResult>;
}

interface LoginCaptchaProps {
  config: CaptchaConfig;
  /** Octop server origin. Vendor widgets are loaded against this host. */
  baseUrl: string;
  onReadyChange: (ready: boolean) => void;
}

interface CaptchaMessage {
  type?: string;
  token?: string;
}

function parseMessage(raw: string): CaptchaMessage | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return null;
    }
    const record = value as Record<string, unknown>;
    return {
      type: typeof record.type === 'string' ? record.type : undefined,
      token: typeof record.token === 'string' ? record.token : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * The login check, in the same cases as the web console.
 * A slider is a native control. Checkbox vendors sit under the password,
 * scaled to the phone. Invisible checks run on submit. Popup vendors
 * (Tencent, GeeTest) open a page sheet, because their widget needs a viewport.
 */
export const LoginCaptcha = forwardRef<LoginCaptchaHandle, LoginCaptchaProps>(function LoginCaptcha(
  { config, baseUrl, onReadyChange },
  ref,
) {
  const { tokens } = useTheme();
  const { locale, t: strings } = useI18n();
  const mode: CaptchaMode = captchaMode(config.provider);
  const siteKey = config.site_key?.trim() ?? '';
  const webRef = useRef<CaptchaWebViewHandle>(null);
  const pending = useRef<((result: CaptchaTokenResult) => void) | null>(null);
  const [checkboxToken, setCheckboxToken] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [widgetFailed, setWidgetFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    // A slider or checkbox has to be completed again. Invisible and popup
    // run when the person submits, so the button stays enabled.
    const later = mode === 'invisible' || mode === 'popup';
    onReadyChange(later && Boolean(siteKey));
  }, [mode, siteKey, onReadyChange]);

  useEffect(() => {
    if (mode === 'checkbox') {
      onReadyChange(Boolean(checkboxToken));
    }
  }, [mode, checkboxToken, onReadyChange]);

  const settle = (result: CaptchaTokenResult) => {
    pending.current?.(result);
    pending.current = null;
    setSheetOpen(false);
  };

  const onMessage = (raw: string) => {
    const message = parseMessage(raw);
    if (!message?.type || message.type === 'ready') {
      return;
    }
    if (message.type === 'token' && message.token) {
      setWidgetFailed(false);
      if (mode === 'checkbox') {
        setCheckboxToken(message.token);
        onReadyChange(true);
      }
      settle({ token: message.token });
      return;
    }
    if (message.type === 'expired' || message.type === 'error') {
      setWidgetFailed(true);
      if (mode === 'checkbox') {
        setCheckboxToken(null);
        onReadyChange(false);
      }
      settle({});
      return;
    }
    if (message.type === 'cancel') {
      settle({ dismissed: true });
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      getToken: () => {
        if (!captchaNeedsToken(config.provider) || widgetFailed) {
          return Promise.resolve({});
        }
        if (mode === 'checkbox') {
          return Promise.resolve(checkboxToken ? { token: checkboxToken } : {});
        }
        if (!siteKey) {
          return Promise.resolve({});
        }
        return new Promise(resolve => {
          const timer = setTimeout(() => settle({}), 45_000);
          pending.current = result => {
            clearTimeout(timer);
            resolve(result);
          };
          if (mode === 'popup') {
            setSheetOpen(true);
            return;
          }
          webRef.current?.execute();
        });
      },
    }),
    [checkboxToken, config.provider, mode, siteKey, widgetFailed],
  );

  if (mode === 'unsupported' || (mode !== 'slider' && !siteKey)) {
    return (
      <Text
        accessibilityRole="alert"
        testID="captcha-unsupported"
        style={[typeScale.footnote, { color: tokens.danger }]}
      >
        {strings.login.captchaUnsupported}
      </Text>
    );
  }

  const html =
    mode === 'slider'
      ? ''
      : captchaBridgeHtml({
          provider: config.provider,
          siteKey,
          locale,
          background: tokens.bg,
        });

  if (mode === 'slider') {
    return (
      <SlideCaptcha
        hint={strings.login.captchaSlide}
        verifiedLabel={strings.login.captchaVerified}
        onVerified={() => onReadyChange(true)}
      />
    );
  }

  return (
    <>
      {mode === 'checkbox' ? (
        <>
          <CaptchaWebView
            key={reloadKey}
            html={html}
            baseUrl={baseUrl}
            onMessage={onMessage}
            presentation="inline"
          />
          {widgetFailed ? (
            <View>
              <Text style={[typeScale.footnote, { color: tokens.danger }]}>
                {strings.login.captchaUnsupported}
              </Text>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={strings.login.captchaRetry}
                onPress={() => {
                  setWidgetFailed(false);
                  setReloadKey(key => key + 1);
                }}
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Text style={[typeScale.subheadline, { color: tokens.accent }]}>
                  {strings.login.captchaRetry}
                </Text>
              </PressableScale>
            </View>
          ) : null}
        </>
      ) : null}
      {mode === 'invisible' ? (
        <>
          <CaptchaWebView
            ref={webRef}
            html={html}
            baseUrl={baseUrl}
            onMessage={onMessage}
            presentation="hidden"
          />
          <Text style={[typeScale.footnote, { color: tokens.textTertiary }]}>
            {strings.login.captchaInvisibleHint}
          </Text>
        </>
      ) : null}
      {mode === 'popup' ? (
        <>
          <Text style={[typeScale.footnote, { color: tokens.textTertiary }]}>
            {strings.login.captchaPopupHint}
          </Text>
          <CaptchaSheet
            visible={sheetOpen}
            title={strings.login.captchaSheetTitle}
            closeLabel={strings.login.cancel}
            html={html}
            baseUrl={baseUrl}
            onMessage={onMessage}
            onClose={() => settle({ dismissed: true })}
          />
        </>
      ) : null}
    </>
  );
});
