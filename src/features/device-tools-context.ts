import { createContext, useContext } from 'react';

/** A device-tool call awaiting the user's inline in-conversation approval. */
export interface DeviceConfirmRequest {
  callId: string;
  name: string;
  input: unknown;
  summary: string;
  detail?: string;
  /** Thread the call belongs to; the inline approval card renders there. */
  threadId: string | null;
  /** Expert that owns the thread, when the server sent it. */
  agentId: string | null;
}

export interface DeviceToolsValue {
  /** Write/action calls waiting for approval, oldest first. */
  queue: DeviceConfirmRequest[];
  /** Waiting calls whose thread is not on screen; the app banner surfaces them. */
  unpresented: DeviceConfirmRequest[];
  approve: (callId: string) => void;
  cancel: (callId: string) => void;
  /**
   * A focused thread screen reports its thread id, so the banner stays
   * hidden for every call that thread owns. Returns the release for
   * blur/unmount.
   */
  present: (threadId: string) => () => void;
  /** Whether the device presence socket is connected. */
  online: boolean;
}

export const DeviceToolsContext = createContext<DeviceToolsValue | null>(null);

export function useDeviceTools(): DeviceToolsValue {
  const value = useContext(DeviceToolsContext);
  if (!value) {
    throw new Error('useDeviceTools must be used inside DeviceToolsProvider');
  }
  return value;
}
