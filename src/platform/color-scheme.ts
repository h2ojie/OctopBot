import { Appearance } from 'react-native';

/** The in-app appearance choice; `system` follows the OS. */
export type ColorSchemePreference = 'system' | 'light' | 'dark';

/**
 * Hands the in-app Light/Dark choice to the native layer, so UI the system
 * draws — action sheets, alerts, the keyboard, the native navigation and tab
 * bars — matches the JS theme instead of the OS setting. `system` clears the
 * override (UIKit `unspecified`, AppCompat follow-system).
 *
 * While an override is set, `Appearance.getColorScheme()` reports the
 * override rather than the OS, so readers of the OS scheme only see the
 * real value once `system` is applied again.
 */
export function applyColorScheme(preference: ColorSchemePreference): void {
  try {
    Appearance.setColorScheme(preference === 'system' ? 'unspecified' : preference);
  } catch {
    // react-native-web's Appearance has no setColorScheme; the JS theme
    // still applies there.
  }
}
