import { OctopApiError } from './errors';

/** Why a `/api/health` probe did not confirm an Octop server. */
export type HealthProbeFailure = 'network' | 'not_octop' | 'server_error';

/**
 * An Octop health answer is a JSON object. An HTML page or plain text (a
 * router page, a captive portal, another web app) means some other service
 * answered on that address.
 */
export function isHealthPayload(body: unknown): boolean {
  return typeof body === 'object' && body !== null && !Array.isArray(body);
}

/**
 * 4xx answers a gateway in front of a real Octop server gives on its own
 * (`/api/health` itself is public): proxy or SSO sign-in walls and rate
 * limits. They say nothing about what sits behind the gateway.
 */
const GATEWAY_4XX: ReadonlySet<number> = new Set([401, 403, 407, 429]);

/**
 * Sorts a failed health probe: no answer at all, an answer from something
 * that isn't Octop (a 4xx without Octop's error envelope — wrong port or
 * path), or an error that does not rule Octop out (5xx, an Octop error
 * envelope, or a gateway's auth or rate-limit answer). Anything else (an
 * aborted request, a non-API error) returns null.
 */
export function classifyHealthFailure(error: unknown): HealthProbeFailure | null {
  if (!(error instanceof OctopApiError)) {
    return null;
  }
  if (error.code === 'NETWORK_ERROR') {
    return 'network';
  }
  if (error.status >= 400 && error.status < 500) {
    // Only a bare 4xx (no Octop error code) from a non-gateway status means
    // another service answered.
    return error.code === 'HTTP_ERROR' && !GATEWAY_4XX.has(error.status)
      ? 'not_octop'
      : 'server_error';
  }
  if (error.status >= 500) {
    return 'server_error';
  }
  return null;
}
