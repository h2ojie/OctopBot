import { OctopApiError } from '../api/errors';

/** What went wrong with a knowledge request, in the terms the UI explains. */
export type KnowledgeErrorKind =
  | 'network'
  | 'forbidden'
  | 'notFound'
  | 'notReady'
  | 'nameTaken'
  | 'nameInvalid'
  | 'tooLarge'
  | 'unsupportedType'
  | 'docLimit'
  | 'baseLimit'
  | 'unsupportedServer'
  | 'unknown';

export interface KnowledgeErrorInfo {
  kind: KnowledgeErrorKind;
  /** Upload cap from `KNOWLEDGE_DOC_TOO_LARGE` details, when the server sent it. */
  maxMb?: number;
}

const BY_CODE: Record<string, KnowledgeErrorKind> = {
  NETWORK_ERROR: 'network',
  KNOWLEDGE_FORBIDDEN: 'forbidden',
  FORBIDDEN: 'forbidden',
  KNOWLEDGE_NOT_FOUND: 'notFound',
  KNOWLEDGE_FEATURE_DISABLED: 'notReady',
  KNOWLEDGE_PREREQUISITES_FAILED: 'notReady',
  KNOWLEDGE_PREREQUISITES_RESTART_REQUIRED: 'notReady',
  KNOWLEDGE_NAME_TAKEN: 'nameTaken',
  KNOWLEDGE_NAME_INVALID: 'nameInvalid',
  KNOWLEDGE_PATH_INVALID: 'nameInvalid',
  KNOWLEDGE_DOC_TOO_LARGE: 'tooLarge',
  KNOWLEDGE_UNSUPPORTED_TYPE: 'unsupportedType',
  KNOWLEDGE_DOC_LIMIT: 'docLimit',
  KNOWLEDGE_BASE_LIMIT: 'baseLimit',
};

/**
 * Classifies a failed knowledge request. Server messages are not shown
 * verbatim: they follow the server's locale, not the app's. A bare 404 / 405
 * (FastAPI's own `{detail}` body, no error code) means the route does not
 * exist on this server version.
 */
export function describeKnowledgeError(error: unknown): KnowledgeErrorInfo {
  if (!(error instanceof OctopApiError)) {
    return { kind: 'unknown' };
  }
  const known = BY_CODE[error.code];
  if (known === 'tooLarge') {
    const maxMb = error.details?.max_mb;
    return typeof maxMb === 'number' && maxMb > 0 ? { kind: known, maxMb } : { kind: known };
  }
  if (known) {
    return { kind: known };
  }
  if (error.status === 413) {
    return { kind: 'tooLarge' };
  }
  if (error.code === 'HTTP_ERROR' && (error.status === 404 || error.status === 405)) {
    return { kind: 'unsupportedServer' };
  }
  if (error.status === 403) {
    return { kind: 'forbidden' };
  }
  return { kind: 'unknown' };
}
