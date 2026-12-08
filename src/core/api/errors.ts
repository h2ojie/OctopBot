/**
 * Error model per docs/api-contract.md: every error response carries
 * `{ "error": { "code", "message", "details?" } }`.
 */
export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export class OctopApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'OctopApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Auth failures that mean "stored token is dead — re-login". */
  get isAuthFailure(): boolean {
    return this.status === 401 || this.code === 'AUTH_FAILED' || this.code === 'TOKEN_EXPIRED';
  }

  /**
   * The server has no such route (an older release): FastAPI's bare 404
   * `{detail}` or a 405 from the dashboard's catch-all GET. A 404 that
   * carries an error code is a missing resource, not a missing route.
   */
  get isMissingEndpoint(): boolean {
    return this.status === 405 || (this.status === 404 && this.code === 'HTTP_ERROR');
  }

  /**
   * Keyed off the server's answer, not the status: a 503 from a proxy in
   * front of the server is an outage, not a server that needs setup.
   */
  get isSetupRequired(): boolean {
    return this.code === 'SETUP_REQUIRED';
  }
}

/** Parses an error response body (already JSON-parsed) into an OctopApiError. */
export function parseApiError(status: number, body: unknown): OctopApiError {
  if (isEnvelope(body)) {
    return new OctopApiError(status, body.error.code, body.error.message, body.error.details);
  }
  // The server's setup lockdown answers every non-setup route with
  // 503 `{"setup_required": true}` (no envelope) while no user exists.
  if (isSetupLockdown(body)) {
    return new OctopApiError(status, 'SETUP_REQUIRED', 'server needs first-run setup');
  }
  // Non-conforming body (proxy error, HTML from a wrong URL, …).
  const message =
    typeof body === 'object' && body !== null && 'detail' in body
      ? String(body.detail)
      : `HTTP ${status}`;
  return new OctopApiError(status, 'HTTP_ERROR', message);
}

function isSetupLockdown(body: unknown): boolean {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { setup_required?: unknown }).setup_required === true
  );
}

function isEnvelope(body: unknown): body is ApiErrorEnvelope {
  if (typeof body !== 'object' || body === null) {
    return false;
  }
  const error = (body as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const { code, message } = error as { code?: unknown; message?: unknown };
  return typeof code === 'string' && typeof message === 'string';
}

/**
 * True when the server does not serve the endpoint at all (404 / 405) —
 * an older stock server. Callers hide the feature instead of reporting an error.
 */
export function isMissingEndpoint(error: unknown): boolean {
  return error instanceof OctopApiError && (error.status === 404 || error.status === 405);
}
