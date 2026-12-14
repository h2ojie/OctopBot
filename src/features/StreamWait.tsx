import { useEffect, useState, type RefObject } from 'react';
import { Text } from 'react-native';

import { STREAM_STALL_MS, streamStalled } from '@/core/chat/stream-stall';
import { useI18n } from '@/i18n/I18nProvider';
import { typeScale, useTokens } from '@/theme';

/** Presentation only. Timers stay in this leaf, away from the transcript. */
export function StreamWait({
  lastActivity,
  status,
}: {
  lastActivity: RefObject<number>;
  status?: string;
}) {
  const { t: strings } = useI18n();
  const t = useTokens();
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(
      () => setWaiting(streamStalled(true, Math.max(start, lastActivity.current), Date.now())),
      STREAM_STALL_MS / 3,
    );
    return () => clearInterval(timer);
  }, [lastActivity]);
  return waiting ? (
    <Text testID="chat-stream-wait" style={[typeScale.footnote, { color: t.textSecondary }]}>
      {status ?? strings.chat.streamWaiting}
    </Text>
  ) : null;
}
