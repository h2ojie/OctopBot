import type { ToolLabels } from '../api/i18n';

/**
 * The label to show for a tool: the server's localized name when it has one,
 * otherwise the name the tool already carries. Names that are already labels
 * (live frames send `display_name`) fall through unchanged.
 */
export function toolLabel(labels: ToolLabels | null | undefined, name: string): string {
  const raw = name.trim();
  if (!raw || !labels) {
    return raw;
  }
  return Object.prototype.hasOwnProperty.call(labels, raw) ? labels[raw] : raw;
}

/**
 * Loads each catalog once per key (server + session + locale) and shares the
 * request between callers that ask at the same time.
 *
 * A loader resolving `null` means the server does not serve the catalog; that
 * is remembered as an empty catalog so the client stops asking. A rejected
 * load is not cached — the next caller tries again.
 */
export class ToolLabelCache {
  private readonly entries = new Map<string, ToolLabels>();
  private readonly inflight = new Map<string, Promise<ToolLabels>>();

  peek(key: string): ToolLabels | undefined {
    return this.entries.get(key);
  }

  load(key: string, loader: () => Promise<Record<string, string> | null>): Promise<ToolLabels> {
    const cached = this.entries.get(key);
    if (cached) {
      return Promise.resolve(cached);
    }
    const pending = this.inflight.get(key);
    if (pending) {
      return pending;
    }
    const promise = loader()
      .then(labels => {
        const value: ToolLabels = labels ?? {};
        this.entries.set(key, value);
        return value;
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, promise);
    return promise;
  }
}
