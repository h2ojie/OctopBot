import type { HttpClient } from './http';

/** One cloud-collab link from `GET /api/bridge/connections`. */
export interface BridgeConnection {
  connection_id: string;
  display_name: string;
  status: string;
  icon_name?: string | null;
  inbound?: boolean;
  has_password?: boolean;
  /** False when this user only received the link. Missing means owned. */
  is_owner?: boolean;
  owner_username?: string | null;
  owner_display_name?: string | null;
}

/**
 * Cloud-collab reads the mobile roster needs. Managing links stays on the
 * web console; this client only lists connections and their remote experts.
 */
export class BridgeApi {
  constructor(private readonly http: HttpClient) {}

  list(): Promise<BridgeConnection[]> {
    return this.http.get('/api/bridge/connections');
  }

  listAgents(connectionId: string, signal?: AbortSignal): Promise<unknown[]> {
    return this.http.get(`/api/bridge/connections/${encodeURIComponent(connectionId)}/agents`, {
      signal,
    });
  }
}
