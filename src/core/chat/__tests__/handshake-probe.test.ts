import { OctopApiError } from '../../api/errors';
import type { HttpClient } from '../../api/http';
import { chatSocketProbe, rejectionFromProbe, sessionSocketProbe } from '../handshake-probe';

function client(get: (path: string) => Promise<unknown>) {
  const calls: string[] = [];
  const http = {
    get: (path: string) => {
      calls.push(path);
      return get(path);
    },
  } as unknown as HttpClient;
  return { http: () => http, calls };
}

const expired = new OctopApiError(401, 'TOKEN_EXPIRED', 'token expired');
const missing = new OctopApiError(404, 'AGENT_NOT_FOUND', 'agent not found');
const forbidden = new OctopApiError(403, 'FORBIDDEN', 'agent not accessible to user');

describe('rejectionFromProbe', () => {
  it('maps auth failures, 403 and 404; everything else says nothing', () => {
    expect(rejectionFromProbe(expired)).toBe('unauthorized');
    expect(rejectionFromProbe(new OctopApiError(400, 'AUTH_FAILED', 'bad token'))).toBe(
      'unauthorized',
    );
    expect(rejectionFromProbe(forbidden)).toBe('forbidden');
    expect(rejectionFromProbe(missing)).toBe('not_found');
    expect(rejectionFromProbe(new OctopApiError(0, 'NETWORK_ERROR', 'offline'))).toBeNull();
    expect(rejectionFromProbe(new OctopApiError(502, 'HTTP_ERROR', 'HTTP 502'))).toBeNull();
    expect(rejectionFromProbe(new Error('boom'))).toBeNull();
  });
});

describe('chatSocketProbe', () => {
  it('reads the agent, which runs the handshake checks', async () => {
    const { http, calls } = client(() => Promise.reject(missing));
    await expect(chatSocketProbe(http, 'main')()).resolves.toBe('not_found');
    expect(calls).toEqual(['/api/agents/main']);
  });

  it('finds nothing when the agent reads fine', async () => {
    const { http } = client(() => Promise.resolve({ id: 'main' }));
    await expect(chatSocketProbe(http, 'main')()).resolves.toBeNull();
  });

  it('only checks the token for a bridge expert', async () => {
    const { http, calls } = client(() => Promise.reject(expired));
    await expect(chatSocketProbe(http, 'bridge:c1:remote')()).resolves.toBe('unauthorized');
    expect(calls).toEqual(['/api/auth/me']);
  });
});

describe('sessionSocketProbe', () => {
  it('reports an expired token and ignores other answers', async () => {
    await expect(sessionSocketProbe(client(() => Promise.reject(expired)).http)()).resolves.toBe(
      'unauthorized',
    );
    await expect(
      sessionSocketProbe(client(() => Promise.reject(missing)).http)(),
    ).resolves.toBeNull();
  });
});
