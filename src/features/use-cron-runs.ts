import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { OctopApiError } from '@/core/api/errors';
import { CronApi } from '@/core/api/knowledge';
import type { CronRun } from '@/core/api/types';
import { useAuth } from '@/features/auth';
import {
  RUN_PAGE_SIZE,
  appendRuns,
  isRunActive,
  nextRunPage,
  parseRunPage,
  refreshPageSize,
} from '@/utils/cron-runs';

/** How often an unfinished run is re-read while the screen is in focus. */
const RUN_POLL_MS = 4000;
/** How long to keep polling after "Run now" for the new run to appear. */
const FOLLOW_MS = 30_000;

export type CronRunsState = 'loading' | 'ready' | 'failed' | 'unsupported';

/**
 * Execution history for one routine. Servers without the runs endpoint
 * answer 404/405 (or something that is not a run page): the state becomes
 * `unsupported` and the screen hides the section. While a run is queued,
 * running or waiting for approval — and for a short while after "Run now",
 * until the new run shows up — the first pages are re-read on an interval,
 * only while the screen has focus.
 */
export function useCronRuns(agentId: string, cronId: string) {
  const { httpClient } = useAuth();
  const [runs, setRuns] = useState<CronRun[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<CronRunsState>('loading');
  const [loadingMore, setLoadingMore] = useState(false);
  const [following, setFollowing] = useState(false);
  const requestSeq = useRef(0);
  const shownCount = useRef(0);
  const followTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    shownCount.current = runs.length;
  }, [runs.length]);

  useEffect(
    () => () => {
      // Drop late responses and the follow window once the screen is gone.
      requestSeq.current += 1;
      if (followTimer.current) {
        clearTimeout(followTimer.current);
      }
    },
    [],
  );

  const reload = useCallback(async () => {
    if (!agentId || !cronId) {
      return;
    }
    const seq = (requestSeq.current += 1);
    try {
      const raw: unknown = await new CronApi(httpClient).runs(
        agentId,
        cronId,
        1,
        refreshPageSize(shownCount.current),
      );
      if (seq !== requestSeq.current) {
        return;
      }
      const page = parseRunPage(raw);
      if (!page) {
        setState('unsupported');
        return;
      }
      setRuns(page.items);
      setTotal(page.total);
      setState('ready');
    } catch (error) {
      if (seq !== requestSeq.current) {
        return;
      }
      if (error instanceof OctopApiError && (error.status === 404 || error.status === 405)) {
        setState('unsupported');
        return;
      }
      // A failed refresh keeps the rows already shown.
      setState(previous => (previous === 'ready' ? previous : 'failed'));
    }
  }, [agentId, cronId, httpClient]);

  const loadMore = useCallback(async () => {
    if (loadingMore || state !== 'ready' || runs.length >= total) {
      return;
    }
    const seq = requestSeq.current;
    setLoadingMore(true);
    try {
      const raw: unknown = await new CronApi(httpClient).runs(
        agentId,
        cronId,
        nextRunPage(runs.length),
        RUN_PAGE_SIZE,
      );
      const page = parseRunPage(raw);
      if (seq !== requestSeq.current || !page) {
        return;
      }
      setRuns(previous => appendRuns(previous, page.items));
      setTotal(page.total);
    } catch {
      // The row stays; the next tap retries.
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, state, runs.length, total, httpClient, agentId, cronId]);

  /** After "Run now": refresh, and keep refreshing until the new run shows. */
  const follow = useCallback(() => {
    setFollowing(true);
    if (followTimer.current) {
      clearTimeout(followTimer.current);
    }
    followTimer.current = setTimeout(() => setFollowing(false), FOLLOW_MS);
    void reload();
  }, [reload]);

  const hasActive = runs.some(run => isRunActive(run.status));
  const polling = state === 'ready' && (hasActive || following);

  useFocusEffect(
    useCallback(() => {
      if (!polling) {
        return undefined;
      }
      const timer = setInterval(() => {
        void reload();
      }, RUN_POLL_MS);
      return () => clearInterval(timer);
    }, [polling, reload]),
  );

  return { runs, total, state, loadingMore, reload, loadMore, follow };
}
