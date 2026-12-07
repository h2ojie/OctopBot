import type { HttpClient } from '../http';

import { BridgeApi } from '../bridge';

function fakeHttp(handler: (path: string) => Promise<unknown>) {
  const calls: string[] = [];
  const http = {
    get: (path: string) => {
      calls.push(path);
      return handler(path);
    },
  } as unknown as HttpClient;
  return { http, calls };
}

describe('BridgeApi request shapes', () => {
  it('lists connections and encodes the connection id on the agent list', async () => {
    const { http, calls } = fakeHttp(() => Promise.resolve([]));
    const api = new BridgeApi(http);
    await api.list();
    await api.listAgents('lab/1');
    expect(calls).toEqual(['/api/bridge/connections', '/api/bridge/connections/lab%2F1/agents']);
  });
});
