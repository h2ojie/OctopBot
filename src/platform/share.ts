import { Share } from 'react-native';

/**
 * System share sheet (AGENTS.md wrapper hygiene: the only place RN `Share` is
 * called). React Native's API presents `UIActivityViewController` on iOS and
 * the chooser intent on Android; a target without one rejects, which is
 * answered with `false` rather than surfaced.
 */
export async function shareText(text: string): Promise<boolean> {
  try {
    await Share.share({ message: text });
    return true;
  } catch {
    return false;
  }
}
