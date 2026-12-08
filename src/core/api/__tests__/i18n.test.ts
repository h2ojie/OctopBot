import { HttpClient } from '../http';
import { I18nApi, sanitizeToolLabels } from '../i18n';

const originalFetch = globalThis.fetch;

function makeApi() {
  const http = new HttpClient({
    baseUrl: 'https://octop.example.com',
    getToken: () => Promise.resolve('token-1'),
    onTokenRenewed: () => Promise.resolve(),
    onUnauthorized: () => undefined,
  });
  return new I18nApi(http);
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  globalThis.fetch = jest.fn();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('I18nApi.toolLabels', () => {
  it('asks for the locale through Accept-Language and returns the labels', async () => {
    const fetchMock = globalThis.fetch as jest.Mock;
    fetchMock.mockResolvedValue(json(200, { locale: 'zh', labels: { bash: '执行命令' } }));

    await expect(makeApi().toolLabels('zh')).resolves.toEqual({ bash: '执行命令' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://octop.example.com/api/i18n/tools');
    const headers = init.headers as Record<string, string>;
    expect(headers['Accept-Language']).toBe('zh');
    expect(headers.Authorization).toBe('Bearer token-1');
    expect(headers.Accept).toBe('application/json');
  });

  it('resolves null when the server has no catalog endpoint', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue(json(404, { detail: 'Not Found' }));
    await expect(makeApi().toolLabels('en')).resolves.toBeNull();
  });

  it('rethrows other failures so the caller can retry later', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue(json(500, { detail: 'boom' }));
    await expect(makeApi().toolLabels('en')).rejects.toBeTruthy();
  });
});

describe('sanitizeToolLabels', () => {
  it('keeps only non-empty string labels', () => {
    expect(sanitizeToolLabels({ a: 'A', b: 3, c: '  ', d: ' D ' })).toEqual({ a: 'A', d: 'D' });
    expect(sanitizeToolLabels(null)).toEqual({});
    expect(sanitizeToolLabels(['x'])).toEqual({});
  });
});
