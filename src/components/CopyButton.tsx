import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react-native';
import { IconButton } from '@/components/IconButton';
import { copyText } from '@/platform/clipboard';
import { haptics } from '@/platform/haptics';
import { useTheme } from '@/theme';

/** Copy with a transient check swap — feedback comes from the write landing. */
export function CopyButton({
  text,
  label,
  copiedLabel,
  testID,
  size = 32,
}: {
  text: string;
  label: string;
  copiedLabel: string;
  testID: string;
  size?: number;
}) {
  const { tokens } = useTheme();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <IconButton
      label={copied ? copiedLabel : label}
      size={size}
      onPress={() => {
        void copyText(text).then(ok => {
          if (!ok) {
            return;
          }
          haptics.selection();
          setCopied(true);
        });
      }}
      testID={testID}
    >
      {copied ? (
        <Check size={16} color={tokens.success} strokeWidth={2} />
      ) : (
        <Copy size={16} color={tokens.textSecondary} strokeWidth={1.8} />
      )}
    </IconButton>
  );
}
