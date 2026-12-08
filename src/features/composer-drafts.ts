/**
 * App-wide composer draft store. Root `_layout` attaches secure storage once
 * (same pattern as last-agent-store) so drafts survive an app restart; the
 * pending snapshot is written when the app leaves the foreground.
 */
import { AppState } from 'react-native';

import { createDraftStore, type DraftPersistence } from '@/core/drafts';

const DRAFTS_STORAGE_KEY = 'chat.drafts';

export const composerDrafts = createDraftStore();

let attached = false;

export function registerDraftStorage(
  get: (key: string) => Promise<string | null>,
  set: (key: string, value: string) => Promise<void>,
): void {
  if (attached) {
    return;
  }
  attached = true;
  const persistence: DraftPersistence = {
    load: () => get(DRAFTS_STORAGE_KEY),
    save: raw => set(DRAFTS_STORAGE_KEY, raw),
  };
  void composerDrafts.attach(persistence);
  AppState.addEventListener('change', state => {
    if (state !== 'active') {
      void composerDrafts.flush();
    }
  });
}
