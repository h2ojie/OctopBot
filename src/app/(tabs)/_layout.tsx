import { TabsShell } from '@/platform/tabs-shell';

/**
 * Chat is the home tab. Without this the tab group, when it is created as the
 * root stack's anchor (a cold launch, or under a deep-linked screen), would
 * open on whichever tab sorts first by route name instead.
 */
export const unstable_settings = { anchor: 'chat' };

/**
 * Tab routes are shared; only the bar around them is platform-specific.
 * `platform/tabs-shell` picks the shell (iOS system tab bar, docked bar
 * elsewhere), so this file stays a single route declaration.
 */
export default function TabsLayout() {
  return <TabsShell />;
}
