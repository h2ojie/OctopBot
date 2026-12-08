/**
 * Text prompt capability wrapper.
 *
 * Every target gets the same call site; only the presentation differs. iOS
 * asks UIKit for its text alert (`text-prompt.ios.tsx` → `Alert.prompt`,
 * which only exists there). Android and the remaining targets draw
 * `components/TextPromptSheet` — a field with Cancel and the confirming
 * action in a bottom sheet.
 */
export { TextPromptSheet as TextPrompt, type TextPromptProps } from '@/components/TextPromptSheet';
