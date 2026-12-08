/**
 * `/api/agents/{id}` with the id percent-encoded. Bridge shadow experts use
 * `bridge:{connection_id}:{agent_id}` ids; the server accepts the colons raw
 * or encoded, and encoding keeps any other reserved character out of the path.
 */
export function agentPath(agentId: string): string {
  return `/api/agents/${encodeURIComponent(agentId)}`;
}
