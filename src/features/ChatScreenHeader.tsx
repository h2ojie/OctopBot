import { useCallback, useState } from 'react';
import { RecentSessionsSheet } from '@/components/RecentSessionsSheet';
import { selectRecentSessions } from '@/core/chat/recent-sessions';
import type { ChatConnectionStatus } from '@/core/chat/chat-socket';
import { useAppShell } from '@/features/app-shell';
import { haptics } from '@/platform/haptics';
import { dismissKeyboard } from '@/platform/keyboard';
import { ScreenHeader, type ScreenHeaderProps } from '@/platform/screen-header';
import { useTokens } from '@/theme';

interface Props extends ScreenHeaderProps {
  status?: ChatConnectionStatus;
  agentId?: string;
  threadId?: string | null;
  onOpenRecent?: () => void;
}

export function ChatScreenHeader({ status, agentId, threadId, onOpenRecent, ...header }: Props) {
  const { drawerGroups, openConversation, reload } = useAppShell();
  const [open, setOpen] = useState(false);
  const openRecent = useCallback(() => {
    haptics.selection();
    dismissKeyboard();
    onOpenRecent?.();
    setOpen(true);
    reload();
  }, [reload, onOpenRecent]);
  const t = useTokens();
  const statusColor =
    status === undefined
      ? undefined
      : status === 'open'
        ? t.success
        : status === 'unauthorized' || status === 'closed'
          ? t.danger
          : status === 'reconnecting'
            ? t.warning
            : t.textTertiary;
  return (
    <>
      <ScreenHeader {...header} statusColor={statusColor} onTitlePress={openRecent} />
      {open && (
        <RecentSessionsSheet
          sessions={selectRecentSessions(drawerGroups)}
          agentId={agentId}
          threadId={threadId}
          onClose={() => setOpen(false)}
          onSelect={item => {
            setOpen(false);
            openConversation(item.agentId, item.threadId, item.title);
          }}
        />
      )}
    </>
  );
}
