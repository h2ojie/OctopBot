import type { AgentKind, ConversationMode } from '../api/types';

/**
 * Ask / Plan / Craft — how much a turn may do (server: `conversation_mode`,
 * policy in octop-harness). Ask is read-only, Plan explores read-only and
 * writes a plan to `plans/*.md`, Craft has every tool.
 */
export const DEFAULT_CONVERSATION_MODE: ConversationMode = 'craft';

/** Picker order, as in the web dashboard. */
export const CONVERSATION_MODES: readonly ConversationMode[] = ['craft', 'plan', 'ask'];

export function parseConversationMode(value: unknown): ConversationMode {
  return value === 'ask' || value === 'plan' || value === 'craft'
    ? value
    : DEFAULT_CONVERSATION_MODE;
}

/** Ask and Plan run without write tools, skills or connectors. */
export function isRestrictedMode(mode: ConversationMode): boolean {
  return mode === 'ask' || mode === 'plan';
}

/**
 * The mode a conversation opens with: a new one starts on the expert's
 * configured default (`config.conversation_mode`), an existing one on the
 * thread's sticky mode.
 */
export function initialConversationMode(input: {
  isNew: boolean;
  sticky: unknown;
  expertDefault: unknown;
}): ConversationMode {
  return parseConversationMode(input.isNew ? input.expertDefault : input.sticky);
}

/**
 * Managed experts use their runner's own session modes and bridge experts
 * belong to another server; neither takes Ask / Plan / Craft from here.
 */
export function conversationModeApplies(input: {
  agentId: string;
  agentKind: AgentKind | string | null | undefined;
}): boolean {
  return !input.agentId.startsWith('bridge:') && input.agentKind !== 'managed';
}

/** The expert's configured default mode, when its config carries one. */
export function expertDefaultMode(config: unknown): unknown {
  if (typeof config !== 'object' || config === null) {
    return undefined;
  }
  return (config as { conversation_mode?: unknown }).conversation_mode;
}

/**
 * Plan written and waiting: `done.pending_plan_path`, trimmed. A team
 * wrap-up `done` speaks for the members and leaves the plan state alone
 * (`undefined`); any other `done` without a path clears it (`null`).
 */
export function pendingPlanFromDone(frame: {
  pending_plan_path?: unknown;
  team_wrapup?: unknown;
}): string | null | undefined {
  if (frame.team_wrapup) {
    return undefined;
  }
  const path = typeof frame.pending_plan_path === 'string' ? frame.pending_plan_path.trim() : '';
  return path || null;
}

/** Show "plan ready" only while the conversation is still in Plan mode. */
export function showPlanReady(
  mode: ConversationMode | null,
  pendingPlanPath: string | null,
): boolean {
  return mode === 'plan' && pendingPlanPath !== null && pendingPlanPath.length > 0;
}

/**
 * The server recognises a "run the plan" turn by these shapes
 * (`is_plan_execute_utterance` in octop `infra/agents/conversation_mode.py`):
 * it then switches the thread to Craft, clears the pending plan and
 * rewrites the turn into its own execute instruction.
 */
const PLAN_FILE = String.raw`plans/[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}\.md`;
export const PLAN_EXECUTE_PATTERNS: readonly RegExp[] = [
  new RegExp(String.raw`请按\s*${PLAN_FILE}\s*执行`),
  new RegExp(String.raw`(?:please\s+)?execute\s+${PLAN_FILE}`, 'i'),
];

export function isPlanExecuteUtterance(text: string): boolean {
  return PLAN_EXECUTE_PATTERNS.some(pattern => pattern.test(text));
}
