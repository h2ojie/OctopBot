import { OctopApiError } from './errors';

const SCHEME = /^https?:\/\//i;

/** Normalizes a user-entered Octop server base URL. Pure, no side effects. */
export function normalizeBaseUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('empty URL');
  }
  const withScheme = SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error(`invalid URL: ${input}`);
  }
  if (!url.hostname || url.hostname === 'https:' || url.hostname.includes(' ')) {
    throw new Error(`invalid URL: ${input}`);
  }
  // Users often paste `http://host:8088/dashboard`; keep origin only —
  // every API path in the contract is relative to the server root.
  url.pathname = '';
  url.search = '';
  url.hash = '';
  // Never retain embedded credentials — they would be persisted/redisplayed.
  url.username = '';
  url.password = '';
  let out = url.toString();
  if (out.endsWith('/')) {
    out = out.slice(0, -1);
  }
  return out;
}

/**
 * Base URLs to try, in order, for what the user typed. An address without a
 * scheme tries https first, then plain http — a LAN server (`192.168.x.x:8088`)
 * usually has no TLS. An explicit scheme is the only candidate: a typed
 * `https://` is never downgraded. Throws like `normalizeBaseUrl`.
 */
export function baseUrlCandidates(input: string): string[] {
  const secure = normalizeBaseUrl(input);
  if (SCHEME.test(input.trim())) {
    return [secure];
  }
  return [secure, normalizeBaseUrl(`http://${input.trim()}`)];
}

/**
 * Probes each candidate in order and resolves the first that answers. Only a
 * transport failure (refused connection, TLS failure, timeout) moves on to the
 * next one; any answer from the server — even an error status — stops there,
 * so a reachable https server is never traded for http. The last failure is
 * rethrown when no candidate answers.
 */
export async function firstReachableBaseUrl(
  candidates: string[],
  probe: (base: string) => Promise<unknown>,
): Promise<string> {
  let lastError: unknown = new Error('no server address');
  for (const base of candidates) {
    try {
      await probe(base);
      return base;
    } catch (error) {
      lastError = error;
      if (!(error instanceof OctopApiError && error.code === 'NETWORK_ERROR')) {
        throw error;
      }
    }
  }
  throw lastError;
}

/** True when the URL is plain HTTP — callers surface a cleartext warning once. */
export function isCleartext(baseUrl: string): boolean {
  return baseUrl.startsWith('http://');
}

/** Scheme + host + port identity used for per-origin cleartext acknowledgments. */
export function cleartextOrigin(baseUrl: string): string {
  const url = new URL(baseUrl);
  return `${url.protocol}//${url.host}`;
}

/** Secure-storage key for a cleartext acknowledgment of one origin. */
export function cleartextAckStorageKey(baseUrl: string): string {
  // expo-secure-store only accepts [A-Za-z0-9._-].
  const origin = cleartextOrigin(baseUrl).replace(/[^a-zA-Z0-9._-]/g, '_');
  return `octop.cleartextAck.${origin}`;
}

/** Host (with port) shown when an address answers but is not Octop. */
export function serverHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).host || baseUrl;
  } catch {
    return baseUrl;
  }
}

/**
 * Storage key for the last username that signed in to one server. Keyed by
 * the normalized base URL so each server remembers its own account.
 */
export function lastUsernameStorageKey(baseUrl: string): string {
  // expo-secure-store only accepts [A-Za-z0-9._-].
  return `octop.lastUsername.${baseUrl.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
}

/**
 * Public page of a shared conversation. The server's web dashboard serves it
 * at `/share/{share_id}` beside the API, so it hangs off the same base URL.
 */
export function sharePageUrl(baseUrl: string, shareId: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/share/${encodeURIComponent(shareId)}`;
}
