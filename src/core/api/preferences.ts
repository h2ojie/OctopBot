import type { HttpClient } from './http';
import type { ModelReasoningPreference, Preferences, ReasoningMode } from './types';

const MODES: readonly ReasoningMode[] = ['auto', 'enabled', 'disabled'];

/** The signed-in user's preferences (`GET /api/preferences`). */
export class PreferencesApi {
  constructor(private readonly http: HttpClient) {}

  /**
   * Per-model thinking defaults keyed by model ref. Empty on any failure or
   * on servers that predate the field: the model's own default then applies.
   */
  async modelReasoning(): Promise<Record<string, ModelReasoningPreference>> {
    let body: Partial<Preferences> | null;
    try {
      body = await this.http.get<Partial<Preferences> | null>('/api/preferences');
    } catch {
      return {};
    }
    const raw: unknown = body?.model_reasoning;
    if (typeof raw !== 'object' || raw === null) {
      return {};
    }
    const out: Record<string, ModelReasoningPreference> = {};
    for (const [ref, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null) {
        continue;
      }
      const { mode, effort } = value as { mode?: unknown; effort?: unknown };
      if (typeof mode === 'string' && (MODES as readonly string[]).includes(mode)) {
        out[ref] = {
          mode: mode as ReasoningMode,
          effort: typeof effort === 'string' && effort ? effort : null,
        };
      }
    }
    return out;
  }
}
