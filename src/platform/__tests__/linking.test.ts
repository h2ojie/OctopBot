import { Alert, Linking, type AlertButton } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { confirmOpenAppActionUrl, confirmOpenHttpUrl, openAppAction } from '../linking';

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(),
  WebBrowserResultType: { OPENED: 'opened' },
}));

const browser = jest.mocked(WebBrowser);
const COPY = {
  title: 'Open link?',
  message: (url: string) => url,
  cancel: 'Cancel',
  open: 'Open',
};
const COLORS = { toolbar: 'toolbar-token', controls: 'accent-token' };

/** Presses the confirm button of the last alert and waits for the open to settle. */
async function pressOpen(alert: jest.SpyInstance) {
  const buttons = alert.mock.calls.at(-1)?.[2] as AlertButton[];
  buttons.find(b => b.text === COPY.open)?.onPress?.();
  await new Promise(resolve => setImmediate(resolve));
}

describe('confirmOpenHttpUrl', () => {
  let alert: jest.SpyInstance;
  let openURL: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('refuses non-web schemes without asking', () => {
    expect(confirmOpenHttpUrl('mailto:someone@example.com', COPY)).toBe(false);
    expect(confirmOpenHttpUrl('javascript:alert(1)', COPY)).toBe(false);
    expect(alert).not.toHaveBeenCalled();
  });

  it('asks first and opens nothing on cancel', () => {
    confirmOpenHttpUrl(' https://example.com/page ', COPY, COLORS);
    expect(alert).toHaveBeenCalledWith('Open link?', 'https://example.com/page', expect.any(Array));
    expect(browser.openBrowserAsync).not.toHaveBeenCalled();
    expect(openURL).not.toHaveBeenCalled();
  });

  it('opens the confirmed page in the in-app browser with theme colors', async () => {
    browser.openBrowserAsync.mockResolvedValue({ type: WebBrowser.WebBrowserResultType.OPENED });
    confirmOpenHttpUrl('https://example.com/page', COPY, COLORS);
    await pressOpen(alert);
    expect(browser.openBrowserAsync).toHaveBeenCalledWith(
      'https://example.com/page',
      expect.objectContaining({
        toolbarColor: 'toolbar-token',
        secondaryToolbarColor: 'toolbar-token',
        controlsColor: 'accent-token',
      }),
    );
    expect(openURL).not.toHaveBeenCalled();
  });

  it('falls back to the default browser when no in-app browser opens', async () => {
    browser.openBrowserAsync.mockRejectedValue(new Error('no custom tabs browser'));
    confirmOpenHttpUrl('http://192.0.2.1:8088/doc', COPY);
    await pressOpen(alert);
    expect(openURL).toHaveBeenCalledWith('http://192.0.2.1:8088/doc');
  });
});

describe('openAppAction (already approved in the conversation)', () => {
  let alert: jest.SpyInstance;
  let openURL: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens the composer without a second dialog', async () => {
    openURL.mockResolvedValue(true);
    await expect(openAppAction('tel:%2B10')).resolves.toBe('opened');
    expect(openURL).toHaveBeenCalledWith('tel:%2B10');
    expect(alert).not.toHaveBeenCalled();
  });

  it('reports a handler the OS cannot open', async () => {
    openURL.mockRejectedValue(new Error('no handler'));
    await expect(openAppAction('mailto:x')).resolves.toBe('unsupported');
  });

  it('refuses other schemes', async () => {
    await expect(openAppAction('https://example.com')).resolves.toBe('unsupported');
    expect(openURL).not.toHaveBeenCalled();
  });
});

describe('confirmOpenAppActionUrl', () => {
  let alert: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the decoded recipient, never the encoded URL', () => {
    confirmOpenAppActionUrl('sms:10086?body=%E4%BD%A0%E5%A5%BD', {
      title: 'Run?',
      message: text => text,
      cancel: 'Cancel',
      open: 'Run',
    });
    expect(alert).toHaveBeenCalledWith('Run?', '10086\n你好', expect.any(Array));
  });
});
