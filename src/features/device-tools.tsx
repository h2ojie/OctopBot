import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  DEVICE_APPROVAL_TIMEOUT_MS,
  enqueueApproval,
  removeApproval,
  unpresentedApprovals,
} from '@/core/device-approval-queue';
import { formatDeviceToolCall } from '@/core/device-tool-summary';
import {
  consentedDeviceTools,
  deviceToolRegisterPayload,
  dispatchDeviceTool,
} from '@/core/device-tools';
import { useAuth } from '@/features/auth';
import { useSessionSocket } from '@/features/session-socket-context';
import { useCalendarSync } from '@/features/calendar-sync-context';
import {
  DeviceToolsContext,
  type DeviceConfirmRequest,
  type DeviceToolsValue,
} from '@/features/device-tools-context';
import { useI18n } from '@/i18n/I18nProvider';
import { buildDeviceTools } from '@/platform/device-tools';
import { haptics } from '@/platform/haptics';

/**
 * The device presence node: one persistent authenticated socket per user on
 * which this phone advertises its consented device tools. ANY of the user's
 * sessions (web, desktop, mobile) can then delegate a tool call here; reads
 * execute immediately, writes/actions park for an INLINE approval card in
 * the owning thread's transcript (the thread screen renders it via the HITL
 * card mechanism — never a popup).
 *
 * Waiting calls form a queue, so a second call never drops the first. A call
 * no focused thread is showing is surfaced by the app banner, and one left
 * unanswered is denied before the server gives up on it.
 */
export function DeviceToolsProvider({ children }: { children: ReactNode }) {
  const { t: strings } = useI18n();
  const { consent } = useCalendarSync();
  const { user } = useAuth();
  const { status, send, subscribe } = useSessionSocket();
  const [queue, setQueue] = useState<DeviceConfirmRequest[]>([]);
  // Mirrors `queue` synchronously so a double tap cannot answer a call twice.
  const queueRef = useRef<DeviceConfirmRequest[]>([]);
  const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // Thread id → number of focused thread screens showing that thread.
  const [presented, setPresented] = useState<ReadonlyMap<string, number>>(() => new Map());

  const stringsRef = useRef(strings);
  useEffect(() => {
    stringsRef.current = strings;
  }, [strings]);

  const tools = useMemo(() => consentedDeviceTools(buildDeviceTools(), consent), [consent]);
  const toolsRef = useRef(tools);
  useEffect(() => {
    toolsRef.current = tools;
  }, [tools]);

  const sendResult = useCallback(
    (callId: string, result: { output?: unknown; error?: string }) => {
      send({ type: 'device_tool_result', call_id: callId, ...result });
    },
    [send],
  );

  const execute = useCallback(
    async (callId: string, name: string, input: unknown) => {
      const dispatched = await dispatchDeviceTool(toolsRef.current, name, input);
      if (dispatched.ok) {
        sendResult(callId, { output: dispatched.output });
      } else {
        sendResult(callId, { error: dispatched.error });
      }
    },
    [sendResult],
  );

  /** Removes a waiting call and its timer; null when it was already answered. */
  const take = useCallback((callId: string): DeviceConfirmRequest | null => {
    const request = queueRef.current.find(item => item.callId === callId) ?? null;
    if (!request) {
      return null;
    }
    const timer = timersRef.current.get(callId);
    if (timer !== undefined) {
      clearTimeout(timer);
      timersRef.current.delete(callId);
    }
    queueRef.current = removeApproval(queueRef.current, callId);
    setQueue(queueRef.current);
    return request;
  }, []);

  const enqueue = useCallback(
    (request: DeviceConfirmRequest) => {
      queueRef.current = enqueueApproval(queueRef.current, request);
      setQueue(queueRef.current);
      if (timersRef.current.has(request.callId)) {
        return;
      }
      timersRef.current.set(
        request.callId,
        setTimeout(() => {
          timersRef.current.delete(request.callId);
          if (take(request.callId)) {
            sendResult(request.callId, { error: stringsRef.current.deviceTools.timedOut });
          }
        }, DEVICE_APPROVAL_TIMEOUT_MS),
      );
    },
    [take, sendResult],
  );

  // Timers must not fire into an unmounted provider.
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach(timer => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // Sign-out drops waiting calls: the next account must never see or answer
  // them. The state flips in a microtask (set-state-in-effect).
  useEffect(() => {
    if (user) {
      return;
    }
    timersRef.current.forEach(timer => clearTimeout(timer));
    timersRef.current.clear();
    queueRef.current = [];
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        setQueue([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleFrame = useCallback(
    (frame: { type: string; [key: string]: unknown }) => {
      if (frame.type !== 'device_tool_call') {
        return;
      }
      const callId = typeof frame.call_id === 'string' ? frame.call_id : '';
      const name = typeof frame.name === 'string' ? frame.name : '';
      if (!callId || !name) {
        return;
      }
      const tool = toolsRef.current.find(candidate => candidate.name === name);
      if (!tool) {
        sendResult(callId, { error: `unknown device tool: ${name}` });
        return;
      }
      if (tool.requiresConfirmation) {
        haptics.notify('warning');
        const text = formatDeviceToolCall(
          tool.name,
          frame.input,
          stringsRef.current.deviceTools.card,
        );
        enqueue({
          callId,
          name,
          input: frame.input,
          summary: text.summary,
          detail: text.detail,
          threadId: typeof frame.thread_id === 'string' ? frame.thread_id : null,
          agentId: typeof frame.agent_id === 'string' ? frame.agent_id : null,
        });
      } else {
        void execute(callId, name, frame.input);
      }
    },
    [execute, sendResult, enqueue],
  );
  const handleFrameRef = useRef(handleFrame);
  useEffect(() => {
    handleFrameRef.current = handleFrame;
  }, [handleFrame]);

  // Routed calls arrive on the shared session socket; reconnect/heartbeat and
  // foreground resume are owned by SessionSocketProvider.
  useEffect(
    () =>
      subscribe(frame => {
        if (frame.type === 'device_tool_call') {
          handleFrameRef.current(frame);
        }
      }),
    [subscribe],
  );

  // (Re)advertise the consented tool set on open and whenever consent changes.
  useEffect(() => {
    if (status === 'open') {
      send({ type: 'device_tools.register', tools: deviceToolRegisterPayload(tools) });
    }
  }, [status, tools, send]);

  const approve = useCallback(
    (callId: string) => {
      const request = take(callId);
      if (!request) {
        return;
      }
      haptics.selection();
      void execute(request.callId, request.name, request.input);
    },
    [take, execute],
  );

  const cancel = useCallback(
    (callId: string) => {
      if (take(callId)) {
        sendResult(callId, { error: stringsRef.current.deviceTools.cancelled });
      }
    },
    [take, sendResult],
  );

  const present = useCallback((threadId: string) => {
    const shift = (delta: number) =>
      setPresented(prev => {
        const next = new Map(prev);
        const count = (prev.get(threadId) ?? 0) + delta;
        if (count > 0) {
          next.set(threadId, count);
        } else {
          next.delete(threadId);
        }
        return next;
      });
    shift(1);
    return () => shift(-1);
  }, []);

  const unpresented = useMemo(() => unpresentedApprovals(queue, presented), [queue, presented]);

  const value = useMemo<DeviceToolsValue>(
    () => ({ queue, unpresented, approve, cancel, present, online: status === 'open' }),
    [queue, unpresented, approve, cancel, present, status],
  );

  return <DeviceToolsContext.Provider value={value}>{children}</DeviceToolsContext.Provider>;
}
