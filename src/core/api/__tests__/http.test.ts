import { HttpClient } from '../http';
import { OctopApiError } from '../errors';

const originalFetch = globalThis.fetch;

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function makeClient(overrides: Partial<ConstructorParameters<typeof HttpClient>[0]> = {}) {
  const onTokenRenewed = jest.fn<Promise<void>, [string]>().mockResolvedValue(undefined);
  const onUnauthorized = jest.fn<void, []>();
  const client = new HttpClient({
    baseUrl: 'https://octop.example.com',
    getToken: jest.fn<Promise<string | null>, []>().mockResolvedValue('token-1'),
    onTokenRenewed,
    onUnauthorized,
    ...overrides,
  });
  return { client, onTokenRenewed, onUnauthorized };
}

beforeEach(() => {
  globalThis.fetch = jest.fn();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.useRealTimers();
});

describe('HttpClient', () => {
  it('attaches the bearer token from getToken', async () => {
    const { client } = makeClient();
    (globalThis.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { ok: true }));

    await client.get('/api/health');

    const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://octop.example.com/api/health');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token-1');
  });

  it('normalizes trailing slashes off the base URL', async () => {
    const { client } = makeClient({ baseUrl: 'https://octop.example.com//' });
    (globalThis.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { ok: true }));

    await client.get('/api/health');

    expect((globalThis.fetch as jest.Mock).mock.calls[0][0]).toBe(
      'https://octop.example.com/api/health',
    );
  });

  it('retries an authenticated GET once after a dropped connection', async () => {
    const { client } = makeClient();
    const fetchMock = globalThis.fetch as jest.Mock;
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));

    await expect(client.get('/api/agents')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never retries anonymous reads or writes', async () => {
    const { client } = makeClient();
    const fetchMock = globalThis.fetch as jest.Mock;
    // Anonymous read (the sign-in health check) must fail fast on a wrong address.
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(client.get('/api/health', { anonymous: true })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
    // A retried write could duplicate the mutation.
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(client.post('/api/agents/a1/threads', {})).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a request that timed out', async () => {
    jest.useFakeTimers();
    const { client } = makeClient();
    const fetchMock = globalThis.fetch as jest.Mock;
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );
    const pending = client.get('/api/agents');
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: 'request timed out',
    });
    await jest.advanceTimersByTimeAsync(15_000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('skips the Authorization header on anonymous requests', async () => {
    const { client } = makeClient();
    (globalThis.fetch as jest.Mock).mockImplementation(() => jsonResponse(200, { ok: true }));

    await client.request('/api/health', { anonymous: true });

    const init = (globalThis.fetch as jest.Mock).mock.calls[0][1];
    expect(init.headers.Authorization ?? init.headers.authorization).toBeUndefined();
  });

  it('captures the sliding renewal token', async () => {
    const { client, onTokenRenewed } = makeClient();
    (globalThis.fetch as jest.Mock).mockResolvedValue(
      jsonResponse(200, { ok: true }, { 'X-Octop-Access-Token': 'token-2' }),
    );

    await client.get('/api/agents');

    expect(onTokenRenewed).toHaveBeenCalledWith('token-2');
  });

  it('does not capture renewal headers on anonymous requests', async () => {
    const { client, onTokenRenewed } = makeClient();
    (globalThis.fetch as jest.Mock).mockResolvedValue(
      jsonResponse(200, { ok: true }, { 'X-Octop-Access-Token': 'token-2' }),
    );

    await client.request('/api/health', { anonymous: true });

    expect(onTokenRenewed).not.toHaveBeenCalled();
  });

  it('parses error envelopes and signals unauthorized on 401', async () => {
    const { client, onUnauthorized } = makeClient();
    (globalThis.fetch as jest.Mock).mockImplementation(() =>
      jsonResponse(401, { error: { code: 'AUTH_FAILED', message: 'bad token' } }),
    );

    const first = client.get('/api/agents');
    const second = client.get('/api/agents');
    await expect(first).rejects.toThrow(OctopApiError);
    await expect(second).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(onUnauthorized).toHaveBeenCalledTimes(2);
  });

  it('returns undefined for 204 responses', async () => {
    const { client } = makeClient();
    (globalThis.fetch as jest.Mock).mockResolvedValue(new Response(null, { status: 204 }));

    await expect(client.delete('/api/agents/a1/threads/t1')).resolves.toBeUndefined();
  });

  it('maps fetch failures to NETWORK_ERROR', async () => {
    const { client } = makeClient();
    (globalThis.fetch as jest.Mock).mockRejectedValue(new Error('connection refused'));

    await expect(client.get('/api/health')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: 'connection refused',
    });
  });

  it('lets a single GET outwait the default timeout', async () => {
    jest.useFakeTimers();
    const { client } = makeClient({ timeoutMs: 100 });
    let resolveFetch: (response: Response) => void = () => undefined;
    let aborted = false;
    (globalThis.fetch as jest.Mock).mockImplementation(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>(resolve => {
          resolveFetch = resolve;
          init?.signal?.addEventListener('abort', () => {
            aborted = true;
          });
        }),
    );

    const pending = client.get<{ ok: boolean }>('/api/slow', { timeoutMs: 1000 });
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(500);
    expect(aborted).toBe(false);
    resolveFetch(jsonResponse(200, { ok: true }));
    await expect(pending).resolves.toEqual({ ok: true });
  });

  it('aborts after the timeout and reports it', async () => {
    jest.useFakeTimers();
    const { client } = makeClient({ timeoutMs: 100 });
    (globalThis.fetch as jest.Mock).mockImplementation(
      (_url: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );

    const pending = client.get('/api/health');
    // Attach the rejection handler before advancing the clock, otherwise the
    // rejection fires unhandled while the timer helper is still awaiting.
    const expectation = expect(pending).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: 'request timed out',
    });
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(150);
    await expectation;
  });

  it('lets a POST wait longer than the client default', async () => {
    jest.useFakeTimers();
    const { client } = makeClient({ timeoutMs: 100 });
    (globalThis.fetch as jest.Mock).mockImplementation(
      (_url: unknown, init?: RequestInit) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => resolve(jsonResponse(201, { ok: true })), 300);
          init?.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    );

    const pending = client.post('/api/agents', { name: 'x' }, { timeoutMs: 1_000 });
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(350);
    await expect(pending).resolves.toEqual({ ok: true });
  });
});

it('passes credentials and abort signal to native multipart and accepts renewal', async () => {
  const { client, onTokenRenewed } = makeClient();
  const upload = jest.fn().mockResolvedValue(
    jsonResponse(
      200,
      { ok: true },
      {
        'X-Octop-Access-Token': 'renewed',
      },
    ),
  );
  await expect(client.postForm('/upload', upload)).resolves.toEqual({ ok: true });
  expect(upload).toHaveBeenCalledWith(
    'https://octop.example.com/upload',
    { Authorization: 'Bearer token-1', Accept: 'application/json' },
    expect.any(AbortSignal),
  );
  expect(globalThis.fetch).not.toHaveBeenCalled();
  expect(onTokenRenewed).toHaveBeenCalledWith('renewed');
});

it('cancels native transfers and handles HTTP errors through the same client', async () => {
  const { client } = makeClient();
  const controller = new AbortController();
  const upload = jest.fn().mockResolvedValue(jsonResponse(413, {}));
  await expect(
    client.postForm('/upload', upload, { signal: controller.signal }),
  ).rejects.toMatchObject({ status: 413 });
  controller.abort();
  await expect(
    client.postForm(
      '/upload',
      async (_url, _headers, signal) => {
        expect(signal.aborted).toBe(true);
        throw new Error('aborted');
      },
      { signal: controller.signal },
    ),
  ).rejects.toMatchObject({ code: 'ABORTED' });
});
