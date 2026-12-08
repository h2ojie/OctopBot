import type { AgentSummary } from '@/core/api/types';

/**
 * Caption that marks an expert reached through a bridge link to another
 * Octop ("Remote · Lab"), or undefined for a local expert. `label` is the
 * localized formatter, so this stays free of UI imports.
 */
export function remoteExpertTag(
  agent: Pick<AgentSummary, 'bridge' | 'bridge_connection_name'>,
  label: (connection: string) => string,
): string | undefined {
  if (agent.bridge !== true) {
    return undefined;
  }
  return label(agent.bridge_connection_name?.trim() ?? '');
}
