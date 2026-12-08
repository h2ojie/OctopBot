import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';

import type { TextPromptProps } from '@/components/TextPromptSheet';

export type { TextPromptProps };

/**
 * iOS text prompt, presented by the system (`Alert.prompt`).
 *
 * The system alert carries the field, Dynamic Type and keyboard handling, so
 * the app draws none of it. Presentation is imperative, so one alert is shown
 * per `visible` edge and the component itself renders nothing. The alert
 * cannot disable its button for empty text, so submitting blank text closes
 * without calling `onSubmit`. UIKit's prompt has no placeholder; the field
 * starts with `defaultValue` instead.
 */
export function TextPrompt({
  visible,
  title,
  message,
  defaultValue,
  submitLabel,
  cancelLabel,
  onSubmit,
  onClose,
}: TextPromptProps) {
  const presenting = useRef(false);

  useEffect(() => {
    if (!visible || presenting.current) {
      return;
    }
    presenting.current = true;
    Alert.prompt(
      title,
      message,
      [
        {
          text: cancelLabel,
          style: 'cancel',
          onPress: () => {
            presenting.current = false;
            onClose();
          },
        },
        {
          text: submitLabel,
          isPreferred: true,
          onPress: (text?: string) => {
            presenting.current = false;
            onClose();
            const trimmed = (text ?? '').trim();
            if (trimmed) {
              onSubmit(trimmed);
            }
          },
        },
      ],
      'plain-text',
      defaultValue,
    );
  }, [cancelLabel, defaultValue, message, onClose, onSubmit, submitLabel, title, visible]);

  return null;
}
