import { useCallback, useEffect, useState } from 'react';

import { ThreadsApi } from '@/core/api/threads';
import { sharePageUrl } from '@/core/api/urls';
import { useAuth } from '@/features/auth';

interface ShareStatus {
  /** `agentId/threadId` the answer belongs to. */
  key: string;
  active: boolean;
}

/**
 * The read-only link of one conversation.
 *
 * `available` turns true only after the server answered the status request:
 * an older server without the route, a conversation someone else shared with
 * the user (owner only, 403) or a failed request all leave it false, so no
 * Share control is shown that could not work. The status is fetched again
 * whenever `online` comes back, which also picks up a link created or
 * revoked elsewhere.
 */
export function useThreadShare(agentId: string, threadId: string | null, online: boolean) {
  const { httpClient, baseUrl } = useAuth();
  const [status, setStatus] = useState<ShareStatus | null>(null);
  const key = threadId ? `${agentId}/${threadId}` : null;

  useEffect(() => {
    if (!threadId || !online) {
      return undefined;
    }
    let cancelled = false;
    new ThreadsApi(httpClient)
      .shareStatus(agentId, threadId)
      .then(link => {
        if (!cancelled) {
          setStatus({ key: `${agentId}/${threadId}`, active: link.active && !!link.share_id });
        }
      })
      .catch(() => {
        // No route, not the owner, or offline: leave Share hidden.
      });
    return () => {
      cancelled = true;
    };
  }, [agentId, threadId, online, httpClient]);

  const current = status !== null && status.key === key ? status : null;

  /** The page URL, minting the link first when there is none. */
  const ensureUrl = useCallback(async (): Promise<string> => {
    if (!threadId || !baseUrl) {
      throw new Error('no conversation to share');
    }
    const link = await new ThreadsApi(httpClient).createShare(agentId, threadId);
    if (!link.share_id) {
      throw new Error('server returned no share id');
    }
    setStatus({ key: `${agentId}/${threadId}`, active: true });
    return sharePageUrl(baseUrl, link.share_id);
  }, [agentId, threadId, baseUrl, httpClient]);

  const revoke = useCallback(async (): Promise<void> => {
    if (!threadId) {
      return;
    }
    await new ThreadsApi(httpClient).revokeShare(agentId, threadId);
    setStatus({ key: `${agentId}/${threadId}`, active: false });
  }, [agentId, threadId, httpClient]);

  return {
    available: current !== null && baseUrl !== null,
    active: current?.active === true,
    ensureUrl,
    revoke,
  };
}
