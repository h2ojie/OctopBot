import { OctopApiError } from '../../api/errors';
import { describeKnowledgeError } from '../errors';

describe('describeKnowledgeError', () => {
  it('maps knowledge error codes', () => {
    const kind = (code: string, status = 400) =>
      describeKnowledgeError(new OctopApiError(status, code, 'x')).kind;
    expect(kind('KNOWLEDGE_NAME_TAKEN', 409)).toBe('nameTaken');
    expect(kind('KNOWLEDGE_NAME_INVALID')).toBe('nameInvalid');
    expect(kind('KNOWLEDGE_UNSUPPORTED_TYPE')).toBe('unsupportedType');
    expect(kind('KNOWLEDGE_DOC_LIMIT', 409)).toBe('docLimit');
    expect(kind('KNOWLEDGE_BASE_LIMIT', 409)).toBe('baseLimit');
    expect(kind('KNOWLEDGE_PREREQUISITES_FAILED', 409)).toBe('notReady');
    expect(kind('KNOWLEDGE_FEATURE_DISABLED', 403)).toBe('notReady');
    expect(kind('KNOWLEDGE_FORBIDDEN', 403)).toBe('forbidden');
    expect(kind('KNOWLEDGE_NOT_FOUND', 404)).toBe('notFound');
    expect(kind('NETWORK_ERROR', 0)).toBe('network');
  });

  it('carries the upload cap of a too-large document', () => {
    expect(
      describeKnowledgeError(
        new OctopApiError(413, 'KNOWLEDGE_DOC_TOO_LARGE', 'x', { max_mb: 20 }),
      ),
    ).toEqual({ kind: 'tooLarge', maxMb: 20 });
    expect(describeKnowledgeError(new OctopApiError(413, 'HTTP_ERROR', 'x'))).toEqual({
      kind: 'tooLarge',
    });
  });

  it('reads a bare 404 or 405 as a route this server does not have', () => {
    expect(describeKnowledgeError(new OctopApiError(404, 'HTTP_ERROR', 'Not Found')).kind).toBe(
      'unsupportedServer',
    );
    expect(describeKnowledgeError(new OctopApiError(405, 'HTTP_ERROR', 'x')).kind).toBe(
      'unsupportedServer',
    );
  });

  it('falls back to unknown', () => {
    expect(describeKnowledgeError(new Error('boom')).kind).toBe('unknown');
    expect(describeKnowledgeError(new OctopApiError(500, 'INTERNAL_ERROR', 'x')).kind).toBe(
      'unknown',
    );
  });
});
