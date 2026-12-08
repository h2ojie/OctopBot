import { OctopApiError } from '../errors';
import type { HttpClient } from '../http';
import { isProactiveCareUnavailable, ProactiveCareApi } from '../proactive-care';

const config = {
  enabled: false,
  active_hours_start: '08:00',
  active_hours_end: '20:00',
  min_interval_hours: 4,
  max_interval_hours: 12,
};

describe('ProactiveCareApi', () => {
  it('reads and writes the per-expert route', async () => {
    const get = jest.fn().mockResolvedValue(config);
    const put = jest.fn().mockResolvedValue(config);
    const api = new ProactiveCareApi({ get, put } as unknown as HttpClient);
    await api.get('a 1');
    await api.put('a 1', config);
    expect(get).toHaveBeenCalledWith('/api/agents/a%201/proactive-care');
    expect(put).toHaveBeenCalledWith('/api/agents/a%201/proactive-care', config);
  });
});

describe('isProactiveCareUnavailable', () => {
  it('hides on missing route, foreign expert or unknown expert', () => {
    expect(isProactiveCareUnavailable(new OctopApiError(404, 'HTTP_ERROR', 'Not Found'))).toBe(
      true,
    );
    expect(isProactiveCareUnavailable(new OctopApiError(405, 'HTTP_ERROR', 'x'))).toBe(true);
    expect(isProactiveCareUnavailable(new OctopApiError(403, 'FORBIDDEN', 'x'))).toBe(true);
  });

  it('keeps transient failures retryable', () => {
    expect(isProactiveCareUnavailable(new OctopApiError(0, 'NETWORK_ERROR', 'x'))).toBe(false);
    expect(isProactiveCareUnavailable(new OctopApiError(500, 'INTERNAL', 'x'))).toBe(false);
    expect(isProactiveCareUnavailable(new Error('x'))).toBe(false);
  });
});
