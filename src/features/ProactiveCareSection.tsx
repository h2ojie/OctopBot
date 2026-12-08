import { useCallback, useEffect, useRef, useState } from 'react';

import {
  SettingsRow,
  SettingsSection,
  SettingsStepperRow,
  SettingsSwitchRow,
} from '@/components/Settings';
import {
  isProactiveCareUnavailable,
  ProactiveCareApi,
  type ProactiveCareConfig,
} from '@/core/api/proactive-care';
import {
  canStepCareInterval,
  careWindowCrossesMidnight,
  formatCareClock,
  stepCareHours,
  stepCareInterval,
} from '@/core/proactive-care';
import { useAuth } from '@/features/auth';
import { useI18n } from '@/i18n/I18nProvider';
import { haptics } from '@/platform/haptics';

/** Quiet time after the last step before the change is sent. */
const SAVE_DELAY_MS = 700;

type LoadState = 'loading' | 'ready' | 'failed' | 'hidden';

/**
 * Proactive care for one expert: on/off, care hours and the gap between
 * check-ins, saved as the person adjusts them (Settings-style, no Save
 * button). Owner-or-admin on the server; the section removes itself when
 * the server lacks the route or refuses the viewer.
 */
export function ProactiveCareSection({ agentId }: { agentId: string }) {
  const { httpClient } = useAuth();
  const { t: strings } = useI18n();
  const copy = strings.proactiveCare;
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [draft, setDraft] = useState<ProactiveCareConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const savedRef = useRef<ProactiveCareConfig | null>(null);
  const pendingRef = useRef<ProactiveCareConfig | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveSeq = useRef(0);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const config = await new ProactiveCareApi(httpClient).get(agentId);
      if (seq !== loadSeq.current) {
        return;
      }
      savedRef.current = config;
      setDraft(config);
      setLoadState('ready');
    } catch (error) {
      if (seq === loadSeq.current) {
        setLoadState(isProactiveCareUnavailable(error) ? 'hidden' : 'failed');
      }
    }
  }, [agentId, httpClient]);

  // First read right after mount, off the effect body so its state updates
  // land as a callback; a retry calls `load` directly.
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const save = useCallback(
    async (next: ProactiveCareConfig) => {
      pendingRef.current = null;
      const seq = ++saveSeq.current;
      setSaving(true);
      setSaveFailed(false);
      try {
        const stored = await new ProactiveCareApi(httpClient).put(agentId, next);
        savedRef.current = stored;
        if (seq === saveSeq.current) {
          setDraft(stored);
        }
      } catch {
        if (seq === saveSeq.current) {
          // Show what the server still has rather than a value it refused.
          setDraft(savedRef.current);
          setSaveFailed(true);
          haptics.notify('error');
        }
      } finally {
        if (seq === saveSeq.current) {
          setSaving(false);
        }
      }
    },
    [agentId, httpClient],
  );

  // Leaving the screen inside the quiet window still sends the last change.
  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const pending = pendingRef.current;
      if (pending) {
        pendingRef.current = null;
        void new ProactiveCareApi(httpClient).put(agentId, pending).catch(() => undefined);
      }
    },
    [agentId, httpClient],
  );

  const update = (next: ProactiveCareConfig, immediate: boolean) => {
    setDraft(next);
    setSaveFailed(false);
    pendingRef.current = next;
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(
      () => {
        timerRef.current = null;
        void save(next);
      },
      immediate ? 0 : SAVE_DELAY_MS,
    );
  };

  if (loadState === 'hidden') {
    return null;
  }

  if (loadState !== 'ready' || !draft) {
    return (
      <SettingsSection title={copy.section}>
        {loadState === 'failed' ? (
          <SettingsRow
            title={copy.loadFailed}
            value={copy.retry}
            onPress={() => {
              setLoadState('loading');
              void load();
            }}
            last
            testID="proactive-care-retry"
          />
        ) : (
          <SettingsRow title={copy.loading} last testID="proactive-care-loading" />
        )}
      </SettingsSection>
    );
  }

  const footer = [
    copy.footer,
    draft.enabled && careWindowCrossesMidnight(draft) ? copy.crossesMidnight : null,
    saveFailed ? copy.saveFailed : saving ? copy.saving : null,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  const stepHours = (field: 'active_hours_start' | 'active_hours_end', delta: 1 | -1) => {
    haptics.selection();
    update(stepCareHours(draft, field, delta), false);
  };
  const stepInterval = (field: 'min_interval_hours' | 'max_interval_hours', delta: 1 | -1) => {
    if (!canStepCareInterval(draft, field, delta)) {
      return;
    }
    haptics.selection();
    update(stepCareInterval(draft, field, delta), false);
  };

  return (
    <SettingsSection title={copy.section} footer={footer}>
      <SettingsSwitchRow
        title={copy.toggle}
        value={draft.enabled}
        onValueChange={enabled => {
          haptics.selection();
          update({ ...draft, enabled }, true);
        }}
        last={!draft.enabled}
        testID="proactive-care-enabled"
      />
      {draft.enabled ? (
        <>
          <SettingsStepperRow
            title={copy.from}
            value={formatCareClock(draft.active_hours_start)}
            onDecrement={() => stepHours('active_hours_start', -1)}
            onIncrement={() => stepHours('active_hours_start', 1)}
            decrementLabel={copy.earlier(copy.from)}
            incrementLabel={copy.later(copy.from)}
            testID="proactive-care-from"
          />
          <SettingsStepperRow
            title={copy.until}
            value={formatCareClock(draft.active_hours_end)}
            onDecrement={() => stepHours('active_hours_end', -1)}
            onIncrement={() => stepHours('active_hours_end', 1)}
            decrementLabel={copy.earlier(copy.until)}
            incrementLabel={copy.later(copy.until)}
            testID="proactive-care-until"
          />
          <SettingsStepperRow
            title={copy.minInterval}
            value={copy.hours(draft.min_interval_hours)}
            onDecrement={() => stepInterval('min_interval_hours', -1)}
            onIncrement={() => stepInterval('min_interval_hours', 1)}
            canDecrement={canStepCareInterval(draft, 'min_interval_hours', -1)}
            canIncrement={canStepCareInterval(draft, 'min_interval_hours', 1)}
            decrementLabel={copy.earlier(copy.minInterval)}
            incrementLabel={copy.later(copy.minInterval)}
            testID="proactive-care-min"
          />
          <SettingsStepperRow
            title={copy.maxInterval}
            value={copy.hours(draft.max_interval_hours)}
            onDecrement={() => stepInterval('max_interval_hours', -1)}
            onIncrement={() => stepInterval('max_interval_hours', 1)}
            canDecrement={canStepCareInterval(draft, 'max_interval_hours', -1)}
            canIncrement={canStepCareInterval(draft, 'max_interval_hours', 1)}
            decrementLabel={copy.earlier(copy.maxInterval)}
            incrementLabel={copy.later(copy.maxInterval)}
            last
            testID="proactive-care-max"
          />
        </>
      ) : null}
    </SettingsSection>
  );
}
