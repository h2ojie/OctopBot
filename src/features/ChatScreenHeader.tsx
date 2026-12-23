import { useCallback, useState } from 'react';
import { RecentSessionsSheet } from '@/components/RecentSessionsSheet';
import { sortedRecentSessions, type RecentSession } from '@/core/chat/recent-sessions';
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
  const { drawerGroups, openConversation, reload, pinThread, renameThread, deleteThread } =
    useAppShell();
  const [open, setOpen] = useState(false);
  const openRecent = useCallback(() => {
    haptics.selection();
    dismissKeyboard();
    onOpenRecent?.();
    setOpen(true);
    reload();
  }, [reload, onOpenRecent]);
  const resolveTarget = useCallback(
    (item: RecentSession) => {
      const group = drawerGroups.find(g => g.agentId === item.agentId);
      const thread = group?.items.find(t => t.threadId === item.threadId);
      return group && thread ? { group, thread } : null;
    },
    [drawerGroups],
  );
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
          sessions={sortedRecentSessions(drawerGroups)}
          agentId={agentId}
          threadId={threadId}
          onClose={() => setOpen(false)}
          onSelect={item => {
            setOpen(false);
            openConversation(item.agentId, item.threadId, item.title);
          }}
          onPin={item => {
            const target = resolveTarget(item);
            if (target) pinThread(target.group, target.thread);
          }}
          onRename={(item, title) => {
            const target = resolveTarget(item);
            if (target) renameThread(target.group, target.thread, title);
          }}
          onDelete={item => {
            const target = resolveTarget(item);
            if (target) deleteThread(target.group, target.thread);
          }}
        />
      )}
    </>
  );
}
