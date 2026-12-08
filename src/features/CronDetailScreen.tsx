import { useCallback, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { CalendarClock, CloudOff } from 'lucide-react-native';

import { EmptyState, SkeletonList } from '@/components/ListStates';
import { SettingsRow, SettingsSection, SettingsSwitchRow } from '@/components/Settings';
import { OctopApiError } from '@/core/api/errors';
import { CronApi } from '@/core/api/knowledge';
import type { AgentSummary, CronJob, CronRun } from '@/core/api/types';
import { fetchAgents, useAuth } from '@/features/auth';
import { clearCronDetail, peekCronDetail, seedCronDetail } from '@/features/cron-handoff';
import { CronRunsSection } from '@/features/CronRunsSection';
import { RoutineBuilderSheet } from '@/features/RoutineBuilderSheet';
import {
  useGatedLoad,
  useTransitionGate,
  type TransitionAwareNavigation,
} from '@/features/use-transition-gate';
import { useCronRuns } from '@/features/use-cron-runs';
import { useI18n } from '@/i18n/I18nProvider';
import { haptics } from '@/platform/haptics';
import { ScreenHeader, TOP_EDGES } from '@/platform/screen-header';
import { useTabBarFootprint } from '@/platform/tab-bar';
import { layout, typeScale, useTokens, useReadableGutters } from '@/theme';
import { describeCronTrigger } from '@/utils/cron-trigger';
import { firstRouteParam } from '@/utils/route-params';

/**
 * Cron routine detail — full prompt, schedule breakdown, live enable toggle,
 * edit (the routine builder in edit mode), run-now trigger, recent runs
 * (newer servers), and delete confirmation for one scheduled job.
 */
export function CronDetailScreen() {
  const tokens = useTokens();
  const { t: strings, locale } = useI18n();
  const { httpClient, user, ready } = useAuth();
  const router = useRouter();
  const navigation = useNavigation<TransitionAwareNavigation>();
  const tabBarFootprint = useTabBarFootprint();
  const gutters = useReadableGutters();
  const params = useLocalSearchParams<{
    cronId?: string | string[];
    agentId?: string | string[];
  }>();
  const cronId = firstRouteParam(params.cronId) ?? '';
  const agentId = firstRouteParam(params.agentId) ?? '';
  const { waitSettled } = useTransitionGate(navigation);

  const initialSeed = agentId && cronId ? peekCronDetail(agentId, cronId) : null;
  const [job, setJob] = useState<CronJob | null>(initialSeed?.job ?? null);
  const [agent, setAgent] = useState<AgentSummary | null>(initialSeed?.agent ?? null);
  const [timezone, setTimezone] = useState<string | null>(null);
  const [pending, setPending] = useState(initialSeed === null);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [runNowState, setRunNowState] = useState<'idle' | 'started' | 'failed'>('idle');
  const [editOpen, setEditOpen] = useState(false);
  // Bumped per edit so the sheet remounts and seeds its draft from the
  // latest saved job.
  const [editSession, setEditSession] = useState(0);
  const requestSeq = useRef(0);
  const cronRuns = useCronRuns(agentId, cronId);
  const reloadRuns = cronRuns.reload;

  const fetchJob = useCallback(
    async (cronApi: CronApi): Promise<CronJob | null> => {
      try {
        return await cronApi.get(agentId, cronId);
      } catch (error) {
        if (error instanceof OctopApiError && (error.status === 404 || error.status === 405)) {
          const list = await cronApi.list(agentId);
          return list.find(item => item.id === cronId) ?? null;
        }
        throw error;
      }
    },
    [agentId, cronId],
  );

  const load = useCallback(
    (isCancelled?: () => boolean) => {
      if (!ready || !user || !agentId || !cronId) {
        setPending(false);
        setRefreshing(false);
        setNotFound(!agentId || !cronId);
        return Promise.resolve();
      }
      const seq = (requestSeq.current += 1);
      const cronApi = new CronApi(httpClient);
      return (async () => {
        try {
          const [fetchedJob, settings, fetchedAgent] = await Promise.all([
            fetchJob(cronApi),
            cronApi.settings().catch(() => null),
            agent
              ? Promise.resolve(agent)
              : fetchAgents(httpClient, user)
                  .then(list => list.find(item => item.agent_id === agentId) ?? null)
                  .catch(() => null),
          ]);
          if (isCancelled?.() || seq !== requestSeq.current) {
            return;
          }
          setTimezone(settings?.timezone ?? null);
          if (fetchedAgent) {
            setAgent(fetchedAgent);
          }
          if (!fetchedJob) {
            setJob(null);
            setNotFound(true);
            setFailed(false);
            clearCronDetail(agentId, cronId);
            return;
          }
          setJob(fetchedJob);
          setNotFound(false);
          setFailed(false);
          void reloadRuns();
          if (fetchedAgent) {
            seedCronDetail(fetchedAgent, fetchedJob);
          }
          setRunNowState('idle');
        } catch {
          if (isCancelled?.() || seq !== requestSeq.current) {
            return;
          }
          setFailed(true);
        } finally {
          if (!isCancelled?.() && seq === requestSeq.current) {
            setPending(false);
            setRefreshing(false);
          }
        }
      })();
    },
    [ready, user, agentId, cronId, httpClient, fetchJob, agent, reloadRuns],
  );

  useGatedLoad(waitSettled, ready && !!user, load);

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/automation');
    }
  };

  const toggleEnabled = (next: boolean) => {
    if (!job || !agentId) {
      return;
    }
    const previous = job;
    const optimistic = { ...job, enabled: next };
    setJob(optimistic);
    if (agent) {
      seedCronDetail(agent, optimistic);
    }
    void new CronApi(httpClient)
      .update(agentId, job.id, { enabled: next })
      .then(updated => {
        setJob(updated);
        if (agent) {
          seedCronDetail(agent, updated);
        }
      })
      .catch(() => {
        setJob(previous);
        if (agent) {
          seedCronDetail(agent, previous);
        }
      });
  };

  const openEdit = () => {
    if (!job) {
      return;
    }
    haptics.selection();
    setEditSession(session => session + 1);
    setEditOpen(true);
  };

  const applySaved = (updated: CronJob) => {
    setJob(updated);
    if (agent) {
      seedCronDetail(agent, updated);
    }
  };

  const runNow = () => {
    if (!job || !agentId) {
      return;
    }
    void new CronApi(httpClient)
      .runNow(agentId, job.id)
      .then(() => {
        haptics.impact();
        setRunNowState('started');
        cronRuns.follow();
      })
      .catch(() => {
        haptics.notify('error');
        setRunNowState('failed');
      });
  };

  const openRun = (run: CronRun) => {
    if (!run.thread_id) {
      return;
    }
    haptics.selection();
    router.push({
      pathname: '/chat/[threadId]',
      params: { threadId: 'open', agent: agentId, thread: run.thread_id, title },
    });
  };

  const confirmDelete = () => {
    if (!job || !agentId) {
      return;
    }
    haptics.notify('warning');
    Alert.alert(strings.automation.deleteTitle, strings.automation.deleteBody, [
      { text: strings.common.cancel, style: 'cancel' },
      {
        text: strings.automation.delete,
        style: 'destructive',
        onPress: () => {
          void new CronApi(httpClient)
            .remove(agentId, job.id)
            .then(() => {
              haptics.impact();
              clearCronDetail(agentId, job.id);
              goBack();
            })
            .catch(() => {
              haptics.notify('error');
            });
        },
      },
    ]);
  };

  const formatDateTime = (iso: string | null | undefined): string | null => {
    if (!iso) {
      return null;
    }
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) {
      return iso;
    }
    return parsed.toLocaleString(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const triggerDisplay = (trigger: string): { summary: string; expression?: string } => {
    const described = describeCronTrigger(trigger);
    switch (described.kind) {
      case 'preset': {
        const label =
          described.preset === 'daily'
            ? strings.automation.presetDaily
            : described.preset === 'weekdays'
              ? strings.automation.presetWeekdays
              : described.preset === 'weekly'
                ? strings.automation.presetWeekly
                : strings.automation.presetHourly;
        return { summary: label, expression: trigger };
      }
      case 'interval':
        return {
          summary: strings.automation.intervalEvery(described.seconds),
          expression: trigger,
        };
      case 'cron':
        return { summary: described.expr };
      case 'date':
        return { summary: formatDateTime(described.value) ?? described.value };
      case 'raw':
        return { summary: described.value };
    }
  };

  const title =
    job && job.name && job.name.trim().length > 0 ? job.name : strings.automation.detailTitle;

  const scheduleRows: { testID: string; title: string; value: string }[] = [];
  if (job) {
    const triggerInfo = triggerDisplay(job.trigger);
    scheduleRows.push({
      testID: 'cron-detail-trigger',
      title: strings.automation.triggerLabel,
      value: triggerInfo.summary,
    });
    if (triggerInfo.expression) {
      scheduleRows.push({
        testID: 'cron-detail-expression',
        title: strings.automation.expressionLabel,
        value: triggerInfo.expression,
      });
    }
    scheduleRows.push({
      testID: 'cron-detail-next-run',
      title: strings.automation.nextRunLabel,
      value: formatDateTime(job.next_run) ?? strings.automation.notScheduled,
    });
    const lastRun = formatDateTime(job.last_run);
    if (lastRun) {
      scheduleRows.push({
        testID: 'cron-detail-last-run',
        title: strings.automation.lastRunLabel,
        value: lastRun,
      });
    }
    if (timezone) {
      scheduleRows.push({
        testID: 'cron-detail-timezone',
        title: strings.automation.timezoneLabel,
        value: timezone,
      });
    }
  }

  return (
    <View style={[styles.screen, { backgroundColor: tokens.bg }]} testID="cron-detail">
      <SafeAreaView edges={TOP_EDGES} style={styles.safe}>
        <ScreenHeader title={title} onBack={goBack} />
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[styles.content, gutters, { paddingBottom: tabBarFootprint + 16 }]}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              tintColor={tokens.textTertiary}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
            />
          }
        >
          {pending && !job ? <SkeletonList rows={3} /> : null}
          {!pending && notFound && !job ? (
            <EmptyState
              icon={<CalendarClock size={26} color={tokens.textTertiary} />}
              title={strings.automation.detailNotFound}
              action={{ label: strings.a11y.back, onPress: goBack, testID: 'cron-detail-back' }}
            />
          ) : null}
          {!pending && failed && !job ? (
            <EmptyState
              icon={<CloudOff size={26} color={tokens.textTertiary} />}
              title={strings.automation.detailLoadFailed}
              action={{
                label: strings.automation.retry,
                onPress: () => {
                  setPending(true);
                  void load();
                },
                testID: 'cron-detail-retry',
              }}
            />
          ) : null}
          {job ? (
            <>
              <SettingsSection>
                <SettingsSwitchRow
                  title={strings.automation.enabledLabel}
                  value={job.enabled}
                  onValueChange={next => {
                    haptics.selection();
                    toggleEnabled(next);
                  }}
                  testID="cron-detail-enabled"
                />
                <SettingsRow
                  title={strings.automation.expertLabel}
                  value={agent?.name ?? agentId}
                  testID="cron-detail-expert"
                />
                <SettingsRow
                  title={strings.automation.modeLabel}
                  value={
                    job.task_type === 'text'
                      ? strings.automation.modeText
                      : strings.automation.modeAgent
                  }
                  last
                  testID="cron-detail-mode"
                />
              </SettingsSection>

              <SettingsSection title={strings.automation.scheduleLabel}>
                {scheduleRows.map((row, index) => (
                  <SettingsRow
                    key={row.testID}
                    title={row.title}
                    value={row.value}
                    last={index === scheduleRows.length - 1}
                    testID={row.testID}
                  />
                ))}
              </SettingsSection>

              <SettingsSection title={strings.automation.detailPromptTitle}>
                <View style={styles.promptWrap}>
                  <Text
                    selectable
                    style={[styles.promptBody, { color: tokens.textBody }]}
                    testID="cron-detail-prompt"
                  >
                    {job.prompt}
                  </Text>
                </View>
              </SettingsSection>

              <SettingsSection>
                <SettingsRow
                  title={strings.automation.edit}
                  onPress={openEdit}
                  testID="cron-detail-edit"
                />
                <SettingsRow
                  title={strings.automation.runNow}
                  value={
                    runNowState === 'started'
                      ? strings.automation.runNowStarted
                      : runNowState === 'failed'
                        ? strings.automation.runNowFailed
                        : undefined
                  }
                  onPress={runNow}
                  testID="cron-detail-run-now"
                />
                <SettingsRow
                  title={strings.automation.delete}
                  destructive
                  last
                  onPress={confirmDelete}
                  testID="cron-detail-delete"
                />
              </SettingsSection>

              <CronRunsSection
                state={cronRuns.state}
                runs={cronRuns.runs}
                total={cronRuns.total}
                loadingMore={cronRuns.loadingMore}
                timezone={timezone}
                onRetry={() => void cronRuns.reload()}
                onLoadMore={() => void cronRuns.loadMore()}
                onOpen={openRun}
              />
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
      {job && editSession > 0 ? (
        <RoutineBuilderSheet
          key={editSession}
          mode="edit"
          visible={editOpen}
          onClose={() => setEditOpen(false)}
          agentId={agentId}
          job={job}
          timezone={timezone}
          onSaved={applySaved}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  safe: { flex: 1 },
  content: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: 8,
    gap: 24,
  },
  promptWrap: {
    paddingHorizontal: layout.screenMargin,
    paddingVertical: 12,
  },
  promptBody: {
    ...typeScale.reading,
  },
});
