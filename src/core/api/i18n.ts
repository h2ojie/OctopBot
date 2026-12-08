import { OctopApiError } from './errors';
import type { HttpClient } from './http';

/** Tool name → localized display label, as served by `GET /api/i18n/tools`. */
export type ToolLabels = Readonly<Record<string, string>>;

interface ToolLabelsResponse {
  locale?: unknown;
  labels?: unknown;
}

/** Keep only string → non-empty string pairs; anything else is dropped. */
export function sanitizeToolLabels(raw: unknown): Record<string, string> {
  const labels: Record<string, string> = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return labels;
  }
  for (const [name, label] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof label === 'string' && label.trim()) {
      labels[name] = label.trim();
    }
  }
  return labels;
}

/** Localized string catalogs the server owns (`src/octop/api/routers/i18n.py`). */
export class I18nApi {
  constructor(private readonly http: HttpClient) {}

  /**
   * Tool display names in `locale` (the server reads `Accept-Language`).
   * Resolves `null` when the server has no such endpoint (404 / 405), so
   * callers can remember that and stop asking.
   */
  async toolLabels(locale: string): Promise<Record<string, string> | null> {
    try {
      const body = await this.http.get<ToolLabelsResponse>('/api/i18n/tools', {
        headers: { 'Accept-Language': locale },
      });
      return sanitizeToolLabels(body.labels);
    } catch (error) {
      if (error instanceof OctopApiError && (error.status === 404 || error.status === 405)) {
        return null;
      }
      throw error;
    }
  }
}
