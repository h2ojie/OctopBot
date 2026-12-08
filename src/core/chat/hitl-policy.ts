/**
 * Per-chat tool-approval policy (`threads.hitl_policy` on the server).
 *
 * The server keeps the policy on the thread, returns it with the thread's
 * history and list rows, accepts it on `PATCH …/threads/{id}`, and applies
 * `hitl_policy` on a HITL resume before continuing. `ask_user_question` and
 * command-guard pauses always reach the user whatever the policy says.
 */

import type { HitlActionSpec } from './turn-reducer';

export type HitlSessionMode = 'ask' | 'allow_all' | 'allow_tools' | 'smart';

export interface HitlSessionPolicy {
  mode: HitlSessionMode;
  tools?: string[];
}

/** The two session-wide choices an approval card offers next to Approve once. */
export type HitlSessionChoice = 'allow_tools' | 'allow_all';

export const ASK_POLICY: HitlSessionPolicy = { mode: 'ask' };

const ASK_USER_TOOL_NAME = 'ask_user_question';

function toolList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const names = raw
    .filter((item): item is string => typeof item === 'string')
    .map(item => item.trim())
    .filter(item => item.length > 0);
  return Array.from(new Set(names));
}

/**
 * Read the policy field of a thread payload. `null` means the field is
 * missing — the server predates session policies, so the card must not offer
 * them. Unknown modes read as `ask`, as the dashboard does.
 */
export function parseHitlSessionPolicy(value: unknown): HitlSessionPolicy | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const raw = value as { mode?: unknown; tools?: unknown };
  if (raw.mode === 'allow_all') {
    return { mode: 'allow_all' };
  }
  if (raw.mode === 'smart') {
    const tools = toolList(raw.tools);
    return tools.length > 0 ? { mode: 'smart', tools } : { mode: 'smart' };
  }
  if (raw.mode === 'allow_tools') {
    const tools = toolList(raw.tools);
    return tools.length > 0 ? { mode: 'allow_tools', tools } : ASK_POLICY;
  }
  return ASK_POLICY;
}

/** True when the chat skips some or all tool confirmations. */
export function isBypassPolicy(policy: HitlSessionPolicy | null | undefined): boolean {
  return policy?.mode === 'allow_all' || policy?.mode === 'allow_tools' || policy?.mode === 'smart';
}

/**
 * Tool names a session-wide choice would cover, or `null` when the card must
 * not offer one: questions are never auto-answered, and a tool whose review
 * config leaves out `approve` cannot be approved for the whole chat either.
 */
export function sessionApprovalTools(
  actions: readonly HitlActionSpec[] | undefined,
): string[] | null {
  if (!actions || actions.length === 0) {
    return null;
  }
  const names: string[] = [];
  for (const action of actions) {
    const name = action.name.trim();
    if (!name || name === ASK_USER_TOOL_NAME || !action.allowedDecisions.includes('approve')) {
      return null;
    }
    if (!names.includes(name)) {
      names.push(name);
    }
  }
  return names;
}

/**
 * The policy to send with a resume. "Allow these tools" adds to the tools the
 * chat already allows instead of replacing them (the server stores the policy
 * as sent); an allow-all chat stays allow-all.
 */
export function nextSessionPolicy(
  current: HitlSessionPolicy | null | undefined,
  choice: HitlSessionChoice,
  tools: readonly string[],
): HitlSessionPolicy {
  if (choice === 'allow_all' || current?.mode === 'allow_all') {
    return { mode: 'allow_all' };
  }
  const merged = toolList([...(current?.tools ?? []), ...tools]);
  if (current?.mode === 'smart') {
    return merged.length > 0 ? { mode: 'smart', tools: merged } : { mode: 'smart' };
  }
  return merged.length > 0 ? { mode: 'allow_tools', tools: merged } : ASK_POLICY;
}
