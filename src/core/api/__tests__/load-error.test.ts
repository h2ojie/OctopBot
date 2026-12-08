import { OctopApiError, parseApiError } from '../errors';
import { classifyLoadError } from '../load-error';

describe('classifyLoadError', () => {
  it('treats transport failures as network errors', () => {
    expect(classifyLoadError(new OctopApiError(0, 'NETWORK_ERROR', 'request timed out'))).toBe(
      'network',
    );
  });

  it('does not blame the network for errors the client did not wrap', () => {
    expect(classifyLoadError(new SyntaxError('Unexpected token'))).toBe('other');
    expect(classifyLoadError('boom')).toBe('other');
  });

  it('flags dead sessions as unauthorized', () => {
    expect(classifyLoadError(parseApiError(401, { error: { code: 'X', message: 'm' } }))).toBe(
      'unauthorized',
    );
    expect(
      classifyLoadError(parseApiError(400, { error: { code: 'TOKEN_EXPIRED', message: 'm' } })),
    ).toBe('unauthorized');
  });

  it('tells a permission refusal apart from a dead session', () => {
    expect(classifyLoadError(parseApiError(403, { detail: 'forbidden' }))).toBe('forbidden');
    expect(
      classifyLoadError(parseApiError(403, { error: { code: 'FORBIDDEN', message: 'm' } })),
    ).toBe('forbidden');
  });

  it('separates missing routes from other server errors', () => {
    expect(classifyLoadError(parseApiError(404, 'Not Found'))).toBe('notFound');
    expect(classifyLoadError(parseApiError(500, 'Internal Server Error'))).toBe('other');
    expect(classifyLoadError(parseApiError(502, 'Bad Gateway'))).toBe('other');
  });
});
