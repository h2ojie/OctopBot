import { useCallback, useEffect, useState } from 'react';

import { I18nApi, type ToolLabels } from '@/core/api/i18n';
import { ToolLabelCache, toolLabel } from '@/core/chat/tool-labels';
import { useAuth } from '@/features/auth';
import { useI18n } from '@/i18n/I18nProvider';

/** One catalog per server, session and locale for the whole app run. */
const cache = new ToolLabelCache();

/**
 * Localized tool names from the server (`GET /api/i18n/tools`), loaded once
 * per server / session / locale. Until the catalog arrives — or when the
 * server has none — the raw tool name is shown.
 */
export function useToolLabel(): (name: string) => string {
  const { httpClient, baseUrl, sessionGeneration } = useAuth();
  const { locale } = useI18n();
  const key = `${baseUrl ?? ''}|${sessionGeneration}|${locale}`;
  const [loaded, setLoaded] = useState<{ key: string; labels: ToolLabels } | null>(null);

  useEffect(() => {
    if (!baseUrl || cache.peek(key)) {
      return undefined;
    }
    let alive = true;
    const api = new I18nApi(httpClient);
    cache
      .load(key, () => api.toolLabels(locale))
      .then(labels => {
        if (alive) {
          setLoaded({ key, labels });
        }
      })
      // A failed load keeps raw names; the next screen that asks retries.
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [baseUrl, httpClient, key, locale]);

  const labels = loaded?.key === key ? loaded.labels : cache.peek(key);
  // Stable while the catalog is unchanged, so memoized transcript rows keep
  // skipping re-renders.
  return useCallback((name: string) => toolLabel(labels, name), [labels]);
}
