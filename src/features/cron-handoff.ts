import type { AgentSummary, CronJob } from '@/core/api/types';

export interface CronDetailSeed {
  agent: AgentSummary;
  job: CronJob;
}

const seeds = new Map<string, CronDetailSeed>();

function key(agentId: string, cronId: string): string {
  return `${agentId}\u0000${cronId}`;
}

/** Cache the tapped roster item so the detail screen renders immediately before refresh. */
export function seedCronDetail(agent: AgentSummary, job: CronJob): void {
  seeds.set(key(agent.agent_id, job.id), { agent, job });
}

/** Read a cached detail seed without clearing it (Survives Fast Refresh/StrictMode). */
export function peekCronDetail(agentId: string, cronId: string): CronDetailSeed | null {
  return seeds.get(key(agentId, cronId)) ?? null;
}

/** Drop a cached detail seed (called on delete or navigation out if needed). */
export function clearCronDetail(agentId: string, cronId: string): void {
  seeds.delete(key(agentId, cronId));
}
