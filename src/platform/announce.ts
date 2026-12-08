import { AccessibilityInfo } from 'react-native';

/**
 * Screen-reader announcements (VoiceOver / TalkBack) — the one place the
 * announce API is called, so a HarmonyOS shim can swap this module.
 *
 * Use it for events that happen away from the focused element: a send that
 * failed, a stop that timed out, a reply that finished. The announcement is
 * queued behind whatever is being read, so it never cuts the user off; the
 * `queue` option only applies on iOS, TalkBack queues on its own.
 */
export function announce(message: string): void {
  if (message.trim().length === 0) {
    return;
  }
  AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
}
