import { OctopApiError } from '../errors';
import type { HttpClient } from '../http';
import { PreferencesApi } from '../preferences';
import { ProvidersApi } from '../providers';

function httpReturning(result: () => Promise<unknown>) {
  const paths: string[] = [];
  const http = {
    get: (path: string) => {
      paths.push(path);
      return result();
    },
  } as unknown as HttpClient;
  return { http, paths };
}

describe('ProvidersApi.resolvedModels', () => {
  it('reads the resolved catalog and drops malformed rows', async () => {
    const { http, paths } = httpReturning(() =>
      Promise.resolve([
        { provider_name: 'alpha', model: 'one', name: 'One' },
        { provider_name: '', model: 'nameless' },
        { model: 'no-provider' },
        null,
      ]),
    );
    await expect(new ProvidersApi(http).resolvedModels()).resolves.toEqual([
      { provider_name: 'alpha', model: 'one', name: 'One' },
    ]);
    expect(paths).toEqual(['/api/providers/resolved']);
  });

  it('reports an older server without the endpoint as null', async () => {
    for (const status of [404, 405]) {
      const { http } = httpReturning(() =>
        Promise.reject(new OctopApiError(status, 'HTTP_ERROR', 'missing')),
      );
      await expect(new ProvidersApi(http).resolvedModels()).resolves.toBeNull();
    }
  });

  it('treats a non-list body as unsupported', async () => {
    const { http } = httpReturning(() => Promise.resolve('<html></html>'));
    await expect(new ProvidersApi(http).resolvedModels()).resolves.toBeNull();
  });

  it('rethrows other failures', async () => {
    const { http } = httpReturning(() =>
      Promise.reject(new OctopApiError(0, 'NETWORK_ERROR', 'offline')),
    );
    await expect(new ProvidersApi(http).resolvedModels()).rejects.toThrow('offline');
  });
});

describe('PreferencesApi.modelReasoning', () => {
  it('keeps well-formed per-model thinking defaults', async () => {
    const { http, paths } = httpReturning(() =>
      Promise.resolve({
        locale: 'en',
        model_reasoning: {
          'beta/think': { mode: 'enabled', effort: 'max' },
          'beta/plain': { mode: 'disabled', effort: null },
          'beta/bad': { mode: 'sometimes' },
          'beta/null': null,
        },
      }),
    );
    await expect(new PreferencesApi(http).modelReasoning()).resolves.toEqual({
      'beta/think': { mode: 'enabled', effort: 'max' },
      'beta/plain': { mode: 'disabled', effort: null },
    });
    expect(paths).toEqual(['/api/preferences']);
  });

  it('is empty when the field or the request is missing', async () => {
    await expect(
      new PreferencesApi(
        httpReturning(() => Promise.resolve({ locale: 'zh' })).http,
      ).modelReasoning(),
    ).resolves.toEqual({});
    await expect(
      new PreferencesApi(
        httpReturning(() => Promise.reject(new OctopApiError(404, 'HTTP_ERROR', 'x'))).http,
      ).modelReasoning(),
    ).resolves.toEqual({});
  });
});
