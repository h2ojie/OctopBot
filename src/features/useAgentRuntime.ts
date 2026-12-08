import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import {
  AGENT_STATE_POLL_LIMIT,
  AGENT_STATE_POLL_MS,
  agentRuntimePhase,
  canManageAgent,
  isAgentBlocked,
  isAgentTransient,
} from '@/core/agent-runtime';
import { AgentsApi } from '@/core/api/agents';
import { OctopApiError } from '@/core/api/errors';
import type { AgentSummary } from '@/core/api/types';
import { useAuth } from '@/features/auth';
import { useI18n } from '@/i18n/I18nProvider';

interface Snapshot {
  agentId: string;
  state: string;
  lastError: string | null;
  isOwner: boolean | undefined;
}

interface ActionState {
  agentId: string;
  busy: boolean;
  error: string | null;
}

function snapshotOf(agent: AgentSummary): Snapshot {
  return {
    agentId: agent.agent_id,
    state: agent.state,
    lastError: agent.last_error ?? null,
    isOwner: agent.is_owner,
  };
}

/**
 * Runtime state of the expert a chat is talking to, plus the one action the
 * phone offers on it: start (or retry a failed start). Reads
 * `GET /api/agents/{id}` — open to anyone who can chat with the expert —
 * and polls while the server reports a transient state.
 *
 * `seed` is a roster row already in hand, shown until the fresh read lands.
 */
export function useAgentRuntime(agentId: string | null, seed?: AgentSummary | null) {
  const { httpClient, user } = useAuth();
  const { t: strings } = useI18n();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [action, setAction] = useState<ActionState | null>(null);
  const [pollTick, setPollTick] = useState(0);
  const requestSeq = useRef(0);
  const polls = useRef(0);

  const current =
    snapshot && snapshot.agentId === agentId
      ? snapshot
      : seed && seed.agent_id === agentId
        ? snapshotOf(seed)
        : null;
  const currentAction = action && action.agentId === agentId ? action : null;
  const busy = currentAction?.busy ?? false;
  // While the start request is in flight the stored row may still say
  // "stopped"; the banner shows progress, not a second Start button.
  const phase = busy ? 'starting' : agentRuntimePhase(current?.state);

  const refresh = useCallback(async () => {
    if (!agentId) {
      return;
    }
    const id = agentId;
    const seq = ++requestSeq.current;
    try {
      const row = await new AgentsApi(httpClient).get(id);
      if (seq === requestSeq.current) {
        setSnapshot(snapshotOf({ ...row, agent_id: id }));
      }
    } catch {
      // Keep the last known state; a missing row (the implicit `main`
      // expert on some installs) simply never shows the banner.
    }
  }, [agentId, httpClient]);

  // Read on focus and whenever the expert changes: a start or stop made on
  // the web console while this screen sat behind another shows up on return.
  useFocusEffect(
    useCallback(() => {
      polls.current = 0;
      void refresh();
    }, [refresh]),
  );

  // Follow starting / stopping until the server settles, for at most about
  // a minute; a later focus or error frame refreshes again.
  const transient = !busy && isAgentTransient(phase);
  useEffect(() => {
    if (!transient) {
      polls.current = 0;
      return;
    }
    if (polls.current >= AGENT_STATE_POLL_LIMIT) {
      return;
    }
    const timer = setTimeout(() => {
      polls.current += 1;
      void refresh().finally(() => setPollTick(tick => tick + 1));
    }, AGENT_STATE_POLL_MS);
    return () => clearTimeout(timer);
  }, [transient, pollTick, refresh]);

  const start = useCallback(async () => {
    if (!agentId) {
      return;
    }
    const id = agentId;
    setAction({ agentId: id, busy: true, error: null });
    let error: string | null = null;
    try {
      // The server answers 204 even when loading fails; the failure lands in
      // the row's `last_error`, which the refresh below picks up.
      await new AgentsApi(httpClient).start(id);
    } catch (caught) {
      if (caught instanceof OctopApiError && caught.code === 'FORBIDDEN') {
        error = strings.expertRuntime.notAllowed;
      } else if (!(caught instanceof OctopApiError && caught.code === 'NETWORK_ERROR')) {
        // A timeout is not a failure: a slow start keeps going server-side
        // and the refresh shows "starting" until it settles.
        error = strings.expertRuntime.startFailed;
      }
    }
    polls.current = 0;
    await refresh();
    setAction({ agentId: id, busy: false, error });
  }, [agentId, httpClient, refresh, strings.expertRuntime]);

  return {
    phase,
    blocked: isAgentBlocked(phase),
    lastError: current?.lastError ?? null,
    canManage: canManageAgent({ is_owner: current?.isOwner }, user),
    busy,
    actionError: currentAction?.error ?? null,
    start,
    refresh,
  };
}

export type AgentRuntime = ReturnType<typeof useAgentRuntime>;
