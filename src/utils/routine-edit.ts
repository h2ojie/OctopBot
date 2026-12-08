/**
 * Edit-mode helpers for the routine builder: map a saved job's trigger back
 * onto the builder's schedule choices, and turn the edited draft into the
 * smallest PATCH body the server accepts (only fields that changed).
 */

import type { CronJobDraft } from '@/core/api/knowledge';
import type { CronJob } from '@/core/api/types';
import {
  CRON_PRESETS,
  cronTrigger,
  describeCronTrigger,
  isValidCronExpression,
  type CronPresetId,
} from '@/utils/cron-trigger';

/** Server limit on a routine's display name (`CRON_NAME_MAX_LEN`). */
export const ROUTINE_NAME_MAX_LENGTH = 80;

/**
 * Schedule choices offered while editing. `keep` stands for a trigger the
 * builder cannot express (intervals other than hourly, one-off dates, mail
 * events): it is left untouched unless the user picks another choice.
 */
export type EditScheduleChoice = CronPresetId | 'custom' | 'keep';

export interface EditableSchedule {
  choice: EditScheduleChoice;
  /** Prefilled custom expression; empty unless `choice` is `custom`. */
  expr: string;
}

/** Where a saved trigger lands among the builder's schedule choices. */
export function editableSchedule(trigger: string): EditableSchedule {
  const described = describeCronTrigger(trigger);
  if (described.kind === 'preset') {
    return { choice: described.preset, expr: '' };
  }
  if (described.kind === 'cron' && isValidCronExpression(described.expr)) {
    return { choice: 'custom', expr: described.expr };
  }
  return { choice: 'keep', expr: '' };
}

/** Wire trigger for a choice, or null when the current trigger is kept. */
export function triggerForChoice(choice: EditScheduleChoice, customExpr: string): string | null {
  switch (choice) {
    case 'keep':
      return null;
    case 'custom':
      return cronTrigger(customExpr);
    default:
      return CRON_PRESETS[choice];
  }
}

/** Script jobs carry code or a file path in `prompt`; the app does not edit it. */
export function isPromptEditable(job: CronJob): boolean {
  return job.task_type !== 'script';
}

export interface RoutineEditDraft {
  name: string;
  prompt: string;
  /** Null keeps the saved trigger. */
  trigger: string | null;
}

/**
 * PATCH body with only the fields that differ from the saved job, or null
 * when nothing changed. A blank name is sent as blank: the server then
 * falls back to the start of the prompt, as it does on create.
 */
export function routinePatch(job: CronJob, draft: RoutineEditDraft): Partial<CronJobDraft> | null {
  const patch: Partial<CronJobDraft> = {};
  const name = draft.name.trim();
  if (name !== (job.name ?? '').trim()) {
    patch.name = name;
  }
  if (isPromptEditable(job)) {
    const prompt = draft.prompt.trim();
    if (prompt !== job.prompt.trim()) {
      patch.prompt = prompt;
    }
  }
  if (draft.trigger !== null && draft.trigger.trim() !== job.trigger.trim()) {
    patch.trigger = draft.trigger;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * Whether closing the create builder would throw typed input away: a prompt
 * or a custom cron expression with more than whitespace in it.
 */
export function hasRoutineDraft(prompt: string, customExpr: string): boolean {
  return prompt.trim().length > 0 || customExpr.trim().length > 0;
}

/**
 * The builder's expert: the one picked in this sheet, else the one the last
 * routine was created for, else the first. Ids that are no longer in the
 * list are skipped.
 */
export function pickRoutineExpert<T extends { agent_id: string }>(
  agents: readonly T[],
  pickedId: string | null,
  lastUsedId: string | null,
): T | null {
  return (
    agents.find(agent => agent.agent_id === pickedId) ??
    agents.find(agent => agent.agent_id === lastUsedId) ??
    agents[0] ??
    null
  );
}

/**
 * Put a row back where it was after a failed delete. The index is clamped,
 * since the list may have changed while the request was in flight.
 */
export function reinsertJob<T>(jobs: readonly T[], job: T, index: number): T[] {
  const at = index < 0 ? jobs.length : Math.min(index, jobs.length);
  return [...jobs.slice(0, at), job, ...jobs.slice(at)];
}
