import { AgentsApi } from '../api/agents';
import { AuthApi } from '../api/auth';
import { OctopApiError } from '../api/errors';
import type { HttpClient } from '../api/http';

/**
 * Why the server refused a WebSocket handshake. The server checks the token
 * (close 4001) and the agent (4003 / 4404) before it accepts, and a close
 * before accept reaches the client as a codeless 1006. An authenticated
 * HTTP call recovers the reason the web would have ignored and retried.
 */
export type HandshakeRejection = 'unauthorized' | 'forbidden' | 'not_found';

/** The rejection an error from a probe call reveals; null when it says nothing (network, 5xx). */
export function rejectionFromProbe(error: unknown): HandshakeRejection | null {
  if (!(error instanceof OctopApiError)) {
    return null;
  }
  if (error.isAuthFailure) {
    return 'unauthorized';
  }
  if (error.status === 403) {
    return 'forbidden';
  }
  if (error.status === 404) {
    return 'not_found';
  }
  return null;
}

async function probe(call: () => Promise<unknown>): Promise<HandshakeRejection | null> {
  try {
    await call();
    return null;
  } catch (error) {
    return rejectionFromProbe(error);
  }
}

/** Bridge experts (`bridge:<connection>:<agent>`) have no agent row to read. */
const BRIDGE_AGENT_PREFIX = 'bridge:';

/**
 * Probe for a per-agent chat socket. Reading the agent runs the same token
 * and access checks as the handshake; a bridge expert only has its token
 * checked.
 */
export function chatSocketProbe(
  http: () => HttpClient,
  agentId: string,
): () => Promise<HandshakeRejection | null> {
  if (agentId.startsWith(BRIDGE_AGENT_PREFIX)) {
    return () => sessionSocketProbe(http)();
  }
  return () => probe(() => new AgentsApi(http()).get(agentId));
}

/** Probe for the user-scoped session socket: only the token is checked there. */
export function sessionSocketProbe(
  http: () => HttpClient,
): () => Promise<HandshakeRejection | null> {
  return async () => {
    const rejection = await probe(() => new AuthApi(http()).me());
    return rejection === 'unauthorized' ? rejection : null;
  };
}
