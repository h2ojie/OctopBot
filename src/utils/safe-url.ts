/**
 * URL helpers for Markdown / deep-link trust boundaries.
 * Pure TypeScript — no react-native imports.
 */

/** True when `url` is an ordinary http(s) web link (no other schemes). */
export function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function decodePart(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * A `mailto:` link for the OS mail composer. Every part is percent-encoded
 * (RFC 6068): `URLSearchParams` writes spaces as `+`, which mail apps show as
 * a literal plus sign.
 */
export function mailtoUrl({
  to,
  subject,
  body,
}: {
  to: string;
  subject?: string;
  body?: string;
}): string {
  const query = [
    subject ? `subject=${encodeURIComponent(subject)}` : null,
    body ? `body=${encodeURIComponent(body)}` : null,
  ].filter(part => part !== null);
  return `mailto:${encodeURIComponent(to)}${query.length > 0 ? `?${query.join('&')}` : ''}`;
}

/**
 * Human-readable text for a `tel:` / `sms:` / `mailto:` link, for a
 * confirmation dialog: the decoded recipient, then the subject and body on
 * their own lines. Never shows percent-encoding.
 */
export function describeActionUrl(url: string): string {
  const match = /^(?:tel|sms|mailto):([^?]*)(?:\?(.*))?$/i.exec(url.trim());
  if (!match) {
    return decodePart(url.trim());
  }
  const params = new Map<string, string>();
  for (const pair of (match[2] ?? '').split('&')) {
    const index = pair.indexOf('=');
    if (index > 0) {
      params.set(pair.slice(0, index).toLowerCase(), decodePart(pair.slice(index + 1)));
    }
  }
  return [decodePart(match[1] ?? ''), params.get('subject'), params.get('body')]
    .map(part => part?.trim() ?? '')
    .filter(part => part.length > 0)
    .join('\n');
}
