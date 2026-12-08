import { BridgeApi, type BridgeConnection } from '@/core/api/bridge';
import type { HttpClient } from '@/core/api/http';
import type { AgentKind, AgentSummary } from '@/core/api/types';

/** How long one link's agent list may take before it is skipped. */
export const BRIDGE_AGENTS_TIMEOUT_MS = 6_000;

export interface BridgeViewer {
  role?: string | null;
  permissions?: readonly string[] | null;
}

/**
 * Same gate as the web console: admins, and anyone holding the `bridge`
 * permission, can see experts on connected cloud-collab links.
 */
export function canListBridgeExperts(user: BridgeViewer | null | undefined): boolean {
  if (!user) {
    return false;
  }
  if (user.role === 'admin') {
    return true;
  }
  return (user.permissions ?? []).includes('bridge');
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Turn one peer agent, already rewritten by `GET …/connections/{id}/agents`,
 * into a roster row. Mirrors the web console's `mapBridgeAgent`: the shadow
 * id is `bridge:{connection}:{remote}`, a shared-link recipient is marked
 * with the link owner's name, and a missing runtime state reads as stopped.
 */
export function mapBridgeAgent(raw: unknown, conn: BridgeConnection): AgentSummary | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const agent = raw as Record<string, unknown>;
  const agentId = text(agent.agent_id) ?? text(agent.id);
  if (!agentId) {
    return null;
  }
  const kind: AgentKind = agent.kind === 'team' ? 'team' : 'expert';
  const sharedLinkViewer = conn.is_owner === false;
  const memberIds = Array.isArray(agent.member_ids)
    ? agent.member_ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : undefined;
  const connectionName = text(conn.display_name) ?? conn.connection_id;
  return {
    id: agentId,
    agent_id: agentId,
    name: text(agent.name) ?? agentId,
    description: typeof agent.description === 'string' ? agent.description : null,
    kind,
    state: text(agent.state) ?? 'stopped',
    default_model: text(agent.default_model),
    icon_name: typeof agent.icon_name === 'string' ? agent.icon_name : null,
    icon_url: typeof agent.icon_url === 'string' ? agent.icon_url : null,
    color: typeof agent.color === 'string' ? agent.color : null,
    welcome_message: typeof agent.welcome_message === 'string' ? agent.welcome_message : null,
    is_shared: sharedLinkViewer || agent.is_shared === true,
    owner_username: sharedLinkViewer
      ? (text(conn.owner_display_name) ?? text(conn.owner_username))
      : typeof agent.owner_username === 'string'
        ? agent.owner_username
        : null,
    member_ids: memberIds,
    unread_count: typeof agent.unread_count === 'number' ? agent.unread_count : 0,
    persona_mbti: typeof agent.persona_mbti === 'string' ? agent.persona_mbti : null,
    bridge: true,
    bridge_connection_id: conn.connection_id,
    bridge_connection_name: connectionName,
    bridge_connection_icon: text(conn.icon_name),
    bridge_disconnected: false,
  };
}

/** Local rows win on id. Remote rows keep the order connections returned them. */
export function mergeAgentRosters(local: AgentSummary[], remote: AgentSummary[]): AgentSummary[] {
  const localIds = new Set(local.map(agent => agent.agent_id));
  return [...local, ...remote.filter(agent => !localIds.has(agent.agent_id))];
}

export interface ExpertConnectionGroup {
  key: string;
  label: string;
  disconnected: boolean;
  agents: AgentSummary[];
}

/** Local experts first, then one group per cloud-collab connection. */
export function groupExpertsByConnection(
  agents: AgentSummary[],
  localLabel: string,
): ExpertConnectionGroup[] {
  const local: AgentSummary[] = [];
  const remoteOrder: string[] = [];
  const remoteByConn = new Map<string, AgentSummary[]>();
  for (const agent of agents) {
    if (!agent.bridge) {
      local.push(agent);
      continue;
    }
    const key = (agent.bridge_connection_id ?? '').trim() || '_';
    if (!remoteByConn.has(key)) {
      remoteOrder.push(key);
      remoteByConn.set(key, []);
    }
    remoteByConn.get(key)?.push(agent);
  }
  const groups: ExpertConnectionGroup[] = [];
  if (local.length > 0) {
    groups.push({ key: 'local', label: localLabel, disconnected: false, agents: local });
  }
  for (const key of remoteOrder) {
    const list = remoteByConn.get(key) ?? [];
    const head = list[0];
    groups.push({
      key,
      label: (head?.bridge_connection_name ?? '').trim() || key,
      disconnected: list.every(item => Boolean(item.bridge_disconnected)),
      agents: list,
    });
  }
  return groups;
}

/**
 * Experts on cloud-collab links that are currently connected.
 * A failed connection list, or one link whose agent list fails, leaves the
 * rest of the roster intact — same as the web console.
 */
export async function fetchBridgeRoster(http: HttpClient): Promise<AgentSummary[]> {
  const api = new BridgeApi(http);
  let connections: BridgeConnection[];
  try {
    const listed = await api.list();
    connections = Array.isArray(listed) ? listed : [];
  } catch {
    return [];
  }
  const connected = connections.filter(
    connection => connection.status === 'connected' && connection.connection_id.trim(),
  );
  const batches = await Promise.all(
    connected.map(async connection => {
      try {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const rows = await Promise.race([
            api.listAgents(connection.connection_id, controller.signal),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                controller.abort();
                reject(new Error('bridge link timed out'));
              }, BRIDGE_AGENTS_TIMEOUT_MS);
            }),
          ]);
          return rows.flatMap(row => {
            const mapped = mapBridgeAgent(row, connection);
            return mapped ? [mapped] : [];
          });
        } finally {
          clearTimeout(timer);
        }
      } catch {
        return [];
      }
    }),
  );
  return batches.flat();
}
