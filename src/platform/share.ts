import { Platform, Share } from 'react-native';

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

/**
 * Shares a web link. iOS takes it as a URL, so targets treat it as a link
 * (AirDrop opens it, Messages shows a preview); Android's chooser only
 * carries text, so the URL goes as the message.
 */
export async function shareUrl(url: string): Promise<boolean> {
  try {
    await Share.share(Platform.OS === 'ios' ? { url } : { message: url });
    return true;
  } catch {
    return false;
  }
}
