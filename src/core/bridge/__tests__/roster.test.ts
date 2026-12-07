import type { HttpClient } from '@/core/api/http';
import type { AgentSummary } from '@/core/api/types';

import {
  canListBridgeExperts,
  fetchBridgeRoster,
  groupExpertsByConnection,
  mapBridgeAgent,
  mergeAgentRosters,
} from '../roster';

const conn = {
  connection_id: 'cid',
  display_name: 'Lab',
  status: 'connected',
  icon_name: 'cloud',
  is_owner: true,
};

function local(agentId: string, name: string): AgentSummary {
  return {
    id: agentId,
    agent_id: agentId,
    name,
    description: null,
    kind: 'expert',
    state: 'running',
    default_model: null,
    icon_name: null,
    icon_url: null,
    color: null,
    welcome_message: null,
    is_shared: false,
    owner_username: null,
    unread_count: 0,
  };
}

describe('canListBridgeExperts', () => {
  it('allows admins and holders of the bridge permission', () => {
    expect(canListBridgeExperts(null)).toBe(false);
    expect(canListBridgeExperts({ role: 'user', permissions: [] })).toBe(false);
    expect(canListBridgeExperts({ role: 'user', permissions: ['bridge'] })).toBe(true);
    expect(canListBridgeExperts({ role: 'admin', permissions: [] })).toBe(true);
  });
});

describe('mapBridgeAgent', () => {
  it('keeps the shadow id, connection, and a trimmed runtime state', () => {
    const mapped = mapBridgeAgent(
      {
        agent_id: 'bridge:cid:01AGENT',
        name: 'Peer',
        description: 'Remote ops',
        state: ' running ',
        kind: 'expert',
        icon_name: 'bot',
        unread_count: 2,
      },
      conn,
    );
    expect(mapped).toMatchObject({
      agent_id: 'bridge:cid:01AGENT',
      name: 'Peer',
      description: 'Remote ops',
      state: 'running',
      bridge: true,
      bridge_connection_id: 'cid',
      bridge_connection_name: 'Lab',
      bridge_connection_icon: 'cloud',
      unread_count: 2,
    });
  });

  it('reads a missing state as stopped and drops rows without an id', () => {
    expect(mapBridgeAgent({ name: 'Nameless' }, conn)).toBeNull();
    expect(mapBridgeAgent({ agent_id: 'bridge:cid:down' }, conn)?.state).toBe('stopped');
  });

  it('treats a shared cloud-collab link as belonging to the link owner', () => {
    const mapped = mapBridgeAgent(
      { agent_id: 'bridge:cid:01AGENT', name: 'Peer', is_owner: true, is_shared: false },
      {
        ...conn,
        is_owner: false,
        owner_username: 'alice',
        owner_display_name: 'Alice',
      },
    );
    expect(mapped?.is_shared).toBe(true);
    expect(mapped?.owner_username).toBe('Alice');
  });
});

describe('mergeAgentRosters', () => {
  it('appends remote experts and lets a local id win', () => {
    const remote = mapBridgeAgent({ agent_id: 'bridge:cid:peer', name: 'Peer' }, conn);
    const shadowOfLocal = mapBridgeAgent({ agent_id: 'main', name: 'Shadow' }, conn);
    expect(remote && shadowOfLocal).toBeTruthy();
    const merged = mergeAgentRosters(
      [local('main', 'Local')],
      [shadowOfLocal as AgentSummary, remote as AgentSummary],
    );
    expect(merged.map(agent => agent.name)).toEqual(['Local', 'Peer']);
  });
});

describe('groupExpertsByConnection', () => {
  it('puts this instance first, then one group per connection', () => {
    const lab = mapBridgeAgent({ agent_id: 'bridge:cid:a', name: 'A' }, conn);
    const other = mapBridgeAgent(
      { agent_id: 'bridge:other:b', name: 'B' },
      { ...conn, connection_id: 'other', display_name: 'Other lab' },
    );
    const groups = groupExpertsByConnection(
      [other as AgentSummary, local('main', 'Local'), lab as AgentSummary],
      'This instance',
    );
    expect(groups.map(group => [group.key, group.label, group.agents.map(a => a.name)])).toEqual([
      ['local', 'This instance', ['Local']],
      ['other', 'Other lab', ['B']],
      ['cid', 'Lab', ['A']],
    ]);
  });
});

describe('fetchBridgeRoster', () => {
  it('loads agents only for connected links and skips a link that fails', async () => {
    const http = {
      get: (path: string) => {
        if (path === '/api/bridge/connections') {
          return Promise.resolve([
            conn,
            { ...conn, connection_id: 'down', display_name: 'Down', status: 'disconnected' },
            { ...conn, connection_id: 'bad', display_name: 'Bad', status: 'connected' },
          ]);
        }
        if (path === '/api/bridge/connections/cid/agents') {
          return Promise.resolve([{ agent_id: 'bridge:cid:peer', name: 'Peer', state: 'running' }]);
        }
        return Promise.reject(new Error('tunnel down'));
      },
    } as unknown as HttpClient;
    const roster = await fetchBridgeRoster(http);
    expect(roster.map(agent => agent.agent_id)).toEqual(['bridge:cid:peer']);
  });

  it('returns nothing when the connection list itself fails', async () => {
    const http = {
      get: () => Promise.reject(new Error('forbidden')),
    } as unknown as HttpClient;
    await expect(fetchBridgeRoster(http)).resolves.toEqual([]);
  });
});
