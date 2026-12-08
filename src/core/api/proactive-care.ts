import { OctopApiError } from './errors';
import type { HttpClient } from './http';
import type { ProactiveCareConfig } from './types';

export type { ProactiveCareConfig };

/**
 * Per-expert proactive care (`src/octop/api/routers/proactive_care.py`):
 * whether the expert reaches out on its own, inside which daily window
 * (`HH:MM`, an end before the start crosses midnight) and how far apart
 * (a random gap between the two whole-hour bounds). Owner-or-admin only.
 */
export class ProactiveCareApi {
  constructor(private readonly http: HttpClient) {}

  /** Returns the server defaults when the expert was never configured. */
  get(agentId: string): Promise<ProactiveCareConfig> {
    return this.http.get(`/api/agents/${encodeURIComponent(agentId)}/proactive-care`);
  }

  put(agentId: string, config: ProactiveCareConfig): Promise<ProactiveCareConfig> {
    return this.http.put(`/api/agents/${encodeURIComponent(agentId)}/proactive-care`, config);
  }
}

/**
 * Errors after which the app hides the section instead of offering a retry:
 * a server without the route (404 / 405), an expert the viewer does not own
 * (403), or one the endpoint cannot see (a bridge expert answers 404).
 */
export function isProactiveCareUnavailable(error: unknown): boolean {
  return (
    error instanceof OctopApiError &&
    (error.status === 403 || error.status === 404 || error.status === 405)
  );
}
