/**
 * "Not now" on the notification prompt is remembered on the device. The
 * in-context prompt stays quiet for a long cooldown; Settings can still
 * turn notifications on at any time.
 */

export const NOTIFICATION_ASK_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

/** Whether the in-context prompt may show, given the stored decline time. */
export function mayAskForNotifications(
  declinedAt: string | null,
  now: number,
  cooldownMs: number = NOTIFICATION_ASK_COOLDOWN_MS,
): boolean {
  if (declinedAt === null) {
    return true;
  }
  const at = Number(declinedAt);
  // An unreadable value must not silence the prompt forever.
  if (!Number.isFinite(at) || at <= 0) {
    return true;
  }
  return now - at >= cooldownMs;
}
