import { OctopApiError } from '../errors';
import { classifyHealthFailure, isHealthPayload } from '../health-probe';

describe('isHealthPayload', () => {
  it('accepts a JSON object', () => {
    expect(isHealthPayload({ ok: true })).toBe(true);
    expect(isHealthPayload({})).toBe(true);
  });

  it('rejects HTML, text, arrays and empty bodies', () => {
    expect(isHealthPayload('<!doctype html><html></html>')).toBe(false);
    expect(isHealthPayload('OK')).toBe(false);
    expect(isHealthPayload([])).toBe(false);
    expect(isHealthPayload(null)).toBe(false);
    expect(isHealthPayload(undefined)).toBe(false);
  });
});

describe('classifyHealthFailure', () => {
  it('reports a network failure', () => {
    expect(classifyHealthFailure(new OctopApiError(0, 'NETWORK_ERROR', 'request timed out'))).toBe(
      'network',
    );
  });

  it('treats a bare 404 or 405 as another service', () => {
    expect(classifyHealthFailure(new OctopApiError(404, 'HTTP_ERROR', 'HTTP 404'))).toBe(
      'not_octop',
    );
    expect(classifyHealthFailure(new OctopApiError(405, 'HTTP_ERROR', 'HTTP 405'))).toBe(
      'not_octop',
    );
  });

  it('never calls a gateway auth wall or rate limit "not Octop"', () => {
    for (const status of [401, 403, 407, 429]) {
      expect(classifyHealthFailure(new OctopApiError(status, 'HTTP_ERROR', `HTTP ${status}`))).toBe(
        'server_error',
      );
    }
  });

  it('never calls an Octop error envelope "not Octop"', () => {
    expect(classifyHealthFailure(new OctopApiError(409, 'SETUP_REQUIRED', 'setup'))).toBe(
      'server_error',
    );
    expect(classifyHealthFailure(new OctopApiError(401, 'AUTH_FAILED', 'auth'))).toBe(
      'server_error',
    );
  });

  it('keeps 5xx answers separate', () => {
    expect(classifyHealthFailure(new OctopApiError(502, 'HTTP_ERROR', 'HTTP 502'))).toBe(
      'server_error',
    );
    expect(classifyHealthFailure(new OctopApiError(503, 'SETUP_REQUIRED', 'setup'))).toBe(
      'server_error',
    );
  });

  it('returns null for aborts and non-API errors', () => {
    expect(classifyHealthFailure(new OctopApiError(0, 'ABORTED', 'request aborted'))).toBeNull();
    expect(classifyHealthFailure(new Error('boom'))).toBeNull();
    expect(classifyHealthFailure('boom')).toBeNull();
  });
});
