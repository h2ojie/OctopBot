import { Alert, Linking, type AlertButton } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { confirmOpenHttpUrl } from '../linking';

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
