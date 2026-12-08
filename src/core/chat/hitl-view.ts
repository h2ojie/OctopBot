/**
 * What an approval card shows for one paused tool call: the tool, the human
 * explanation when there is one, the few arguments worth reading at a glance,
 * and the rest behind a disclosure. Approval cards never lead with a raw JSON
 * dump of the arguments.
 */

import type { HitlRequest } from '../api/types';

/** One argument, already formatted and truncated for display. */
export interface HitlArgRow {
  key: string;
  value: string;
}

export interface HitlCallView {
  /** Raw tool name; the screen maps it to the localized label. */
  name: string;
  /** Index into the pause's `action_requests`; absent for legacy payloads. */
  actionIndex?: number;
  /** The tool's own explanation, unless it is the machine "Tool: … Args: …" dump. */
  description?: string;
  /** Arguments that say what will happen (command, URL, path, query, …). */
  primary: HitlArgRow[];
  /** Everything else, shown on demand. */
  extra: HitlArgRow[];
}

/** Arguments that identify the action, most telling first. */
const PRIMARY_KEYS = [
  'command',
  'cmd',
  'url',
  'file_path',
  'path',
  'file',
  'query',
  'pattern',
  'selector',
  'action',
];
const MAX_PRIMARY = 3;
/** Plumbing the user cannot act on. */
const HIDDEN_KEYS = new Set(['session_id', 'profile']);
const PRIMARY_MAX_CHARS = 300;
const EXTRA_MAX_CHARS = 600;
const ASK_USER_TOOL_NAME = 'ask_user_question';

const MACHINE_DESCRIPTION = /tool execution requires approval/i;
const TOOL_ARGS_DUMP = /\bTool:\s+\S[\s\S]*\bArgs:\s*[{'"[]/;

/** True when the description is the harness's English args dump, not prose. */
export function isMachineHitlDescription(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && (MACHINE_DESCRIPTION.test(trimmed) || TOOL_ARGS_DUMP.test(trimmed));
}

export function truncateValue(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** Display text of an argument value; `null` hides the argument. */
function formatValue(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    return value.trim() ? value : null;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value) && value.length === 0) {
    return null;
  }
  if (typeof value === 'object' && Object.keys(value).length === 0) {
    return null;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

function isPrimitive(value: unknown): boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/** Coerce an args payload (object, or a JSON object string) into a record. */
function argsRecord(raw: unknown): Record<string, unknown> | null {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      return raw.trim() ? { args: raw } : null;
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/**
 * Split a tool call's arguments into the ones to show up front and the rest.
 * When none of the well-known keys is present, the first plain (non-object)
 * argument is promoted so the card still says something concrete.
 */
export function summarizeHitlArgs(raw: unknown): { primary: HitlArgRow[]; extra: HitlArgRow[] } {
  const args = argsRecord(raw);
  if (!args) {
    return { primary: [], extra: [] };
  }
  const primary: HitlArgRow[] = [];
  const taken = new Set<string>();
  for (const key of PRIMARY_KEYS) {
    if (primary.length >= MAX_PRIMARY || !(key in args)) {
      continue;
    }
    const value = formatValue(args[key]);
    if (value === null) {
      continue;
    }
    primary.push({ key, value: truncateValue(value, PRIMARY_MAX_CHARS) });
    taken.add(key);
  }
  const extra: HitlArgRow[] = [];
  let promoted = primary.length > 0;
  for (const [key, rawValue] of Object.entries(args)) {
    if (taken.has(key) || HIDDEN_KEYS.has(key)) {
      continue;
    }
    const value = formatValue(rawValue);
    if (value === null) {
      continue;
    }
    if (!promoted && isPrimitive(rawValue)) {
      primary.push({ key, value: truncateValue(value, PRIMARY_MAX_CHARS) });
      promoted = true;
      continue;
    }
    extra.push({ key, value: truncateValue(value, EXTRA_MAX_CHARS) });
  }
  return { primary, extra };
}

function humanDescription(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const text = raw.trim();
  return text && !isMachineHitlDescription(text) ? text : undefined;
}

/**
 * The tool calls of a pause, as the approval card shows them. Questions are
 * left out (the question flow renders those). A legacy pause without
 * `action_requests` that names its tool at the top level still gets a row.
 */
export function hitlCallViews(request: HitlRequest): HitlCallView[] {
  const actionRequests = Array.isArray(request.action_requests) ? request.action_requests : [];
  const calls: HitlCallView[] = [];
  actionRequests.forEach((action, actionIndex) => {
    const name = typeof action?.name === 'string' ? action.name.trim() : '';
    if (!name || name === ASK_USER_TOOL_NAME) {
      return;
    }
    calls.push({
      name,
      actionIndex,
      description: humanDescription(action.description),
      ...summarizeHitlArgs(action.args),
    });
  });
  if (actionRequests.length > 0) {
    return calls;
  }
  const legacyName =
    typeof request.tool === 'string' && request.tool.trim()
      ? request.tool.trim()
      : typeof request.name === 'string' && request.name.trim()
        ? request.name.trim()
        : '';
  if (!legacyName) {
    return calls;
  }
  calls.push({ name: legacyName, ...summarizeHitlArgs(request.arguments ?? request.args) });
  return calls;
}
