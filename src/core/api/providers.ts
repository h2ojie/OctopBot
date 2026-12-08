import { isMissingEndpoint } from './errors';
import type { HttpClient } from './http';
import type { ResolvedModel } from './types';

/** Chat models the signed-in user may pick (`src/octop/api/routers/providers.py`). */
export class ProvidersApi {
  constructor(private readonly http: HttpClient) {}

  /**
   * Enabled chat models visible to the caller, or `null` when the server has
   * no `/api/providers/resolved` (older releases) — the picker then stays
   * hidden. Malformed rows are dropped rather than trusted.
   */
  async resolvedModels(): Promise<ResolvedModel[] | null> {
    let body: unknown;
    try {
      body = await this.http.get<unknown>('/api/providers/resolved');
    } catch (error) {
      if (isMissingEndpoint(error)) {
        return null;
      }
      throw error;
    }
    if (!Array.isArray(body)) {
      return null;
    }
    return body.filter(isResolvedModel);
  }
}

function isResolvedModel(value: unknown): value is ResolvedModel {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const row = value as { provider_name?: unknown; model?: unknown };
  return (
    typeof row.provider_name === 'string' &&
    row.provider_name.length > 0 &&
    typeof row.model === 'string' &&
    row.model.length > 0
  );
}
