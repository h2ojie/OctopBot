import { AuthApi, isMfaChallenge, LOGOUT_TIMEOUT_MS, sendLogout } from '../auth';
import { HttpClient } from '../http';
import { readableText } from '../threads';

const originalFetch = globalThis.fetch;
beforeEach(() => {
  globalThis.fetch = jest.fn();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AuthApi.login', () => {
  it('posts anonymously and detects the MFA branch', async () => {
    (globalThis.fetch as jest.Mock).mockImplementation(() =>
      jsonResponse(200, {
        mfa_required: true,
        mfa_token: 'challenge',
        methods: ['totp'],
        user_hint: null,
        locale: null,
      }),
    );
    const api = new AuthApi(
      new HttpClient({
        baseUrl: 'https://octop.example.com',
        getToken: () => Promise.resolve('stale-token'),
        onTokenRenewed: () => Promise.resolve(),
        onUnauthorized: () => undefined,
      }),
    );

    const response = await api.login('user', 'pass', 'captcha-token');

    const init = (globalThis.fetch as jest.Mock).mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    expect(JSON.parse(String(init.body))).toEqual({
      username: 'user',
      password: 'pass',
      captcha_token: 'captcha-token',
    });
    expect(isMfaChallenge(response)).toBe(true);
    if (isMfaChallenge(response)) {
      expect(response.mfa_token).toBe('challenge');
    }
  });
});

describe('AuthApi.changePassword', () => {
  it('posts snake_case body and does not drop the session on AUTH_FAILED', async () => {
    const onUnauthorized = jest.fn();
    (globalThis.fetch as jest.Mock).mockImplementation(() =>
      jsonResponse(401, { error: { code: 'AUTH_FAILED', message: 'bad old password' } }),
    );
    const api = new AuthApi(
      new HttpClient({
        baseUrl: 'https://octop.example.com',
        getToken: () => Promise.resolve('live-token'),
        onTokenRenewed: () => Promise.resolve(),
        onUnauthorized,
      }),
    );

    await expect(api.changePassword('old', 'newpassword')).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    expect(onUnauthorized).not.toHaveBeenCalled();
    const [path, init] = (globalThis.fetch as jest.Mock).mock.calls[0] as [string, RequestInit];
    expect(path).toContain('/api/auth/change-password');
    expect(JSON.parse(String(init.body))).toEqual({
      old_password: 'old',
      new_password: 'newpassword',
    });
  });

  it('still drops the session when the token is expired', async () => {
    const onUnauthorized = jest.fn();
    (globalThis.fetch as jest.Mock).mockImplementation(() =>
      jsonResponse(401, { error: { code: 'TOKEN_EXPIRED', message: 'expired' } }),
    );
    const api = new AuthApi(
      new HttpClient({
        baseUrl: 'https://octop.example.com',
        getToken: () => Promise.resolve('stale-token'),
        onTokenRenewed: () => Promise.resolve(),
        onUnauthorized,
      }),
    );

    await expect(api.changePassword('old', 'newpassword')).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});

describe('readableText', () => {
  it('joins text blocks and skips thinking/tool blocks', () => {
    expect(
      readableText([
        { type: 'thinking', thinking: 'pondering' },
        { type: 'text', text: 'Hello ' },
        { type: 'tool_use', name: 'search', id: '1', input: {} },
        { type: 'text', text: 'world' },
      ]),
    ).toBe('Hello world');
  });

  it('returns empty string when nothing is readable', () => {
    expect(readableText([{ type: 'thinking', thinking: 'x' }])).toBe('');
  });
});

describe('sendLogout', () => {
  it('posts with the token being signed out', async () => {
    (globalThis.fetch as jest.Mock).mockImplementation(() => new Response(null, { status: 204 }));

    await sendLogout('https://octop.example.com/', 'signing-out-token');

    const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://octop.example.com/api/auth/logout');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer signing-out-token');
  });

  it('swallows an already expired token', async () => {
    (globalThis.fetch as jest.Mock).mockImplementation(() =>
      jsonResponse(401, { error: { code: 'TOKEN_EXPIRED', message: 'expired' } }),
    );
    await expect(sendLogout('https://octop.example.com', 'old')).resolves.toBeUndefined();
  });

  it('gives up quietly when the server cannot be reached', async () => {
    (globalThis.fetch as jest.Mock).mockImplementation(() =>
      Promise.reject(new TypeError('Network request failed')),
    );
    await expect(sendLogout('https://octop.example.com', 'tok')).resolves.toBeUndefined();
  });

  it('stops waiting after the timeout', async () => {
    // A server that never answers: the request only ends when aborted.
    (globalThis.fetch as jest.Mock).mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    const started = Date.now();
    await expect(sendLogout('https://octop.example.com', 'tok', 20)).resolves.toBeUndefined();
    expect(Date.now() - started).toBeLessThan(LOGOUT_TIMEOUT_MS);
  });
});
