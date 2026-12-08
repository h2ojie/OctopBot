import { useEffect, useRef, useState } from 'react';

import type { SendOptions } from '@/core/api/threads';
import type { ReasoningMode, ResolvedModel } from '@/core/api/types';
import {
  chooseModel,
  initialModelChoice,
  isStaleModel,
  modelPickerApplies,
  modelThreadPatch,
  modelTurnFields,
  withReasoningEffort,
  withReasoningMode,
  type ModelChoice,
} from '@/core/composer/model-choice';
import type { ComposerContext } from '@/features/useComposerContext';

export interface ModelChoiceOptions {
  /** A choice carried over from the chat home into this new conversation. */
  seed?: ModelChoice | null;
  /** Changing this drops the user's picks (a new conversation). */
  resetKey?: number;
}

export interface ModelChoiceState {
  /** True when the picker applies to this expert on this server. */
  available: boolean;
  catalog: readonly ResolvedModel[];
  choice: ModelChoice | null;
  selectModel: (ref: string | null) => void;
  selectMode: (mode: ReasoningMode) => void;
  selectEffort: (effort: string) => void;
  /** Fields to merge into the next `user_turn`. */
  turnFields: Pick<SendOptions, 'model' | 'reasoning_mode' | 'reasoning_effort'>;
}

const NO_MODELS: readonly ResolvedModel[] = [];

/**
 * Per-conversation model + thinking choice, with the web dashboard's
 * semantics: it opens on the thread's sticky model, else the expert's
 * default, else Auto; a change on an existing thread is saved to it
 * (`PATCH …/threads/{id}`), and every turn states the choice. The picker
 * stays hidden on servers without `/api/providers/resolved`, for bridge and
 * managed experts, and on conversations another user owns.
 */
export function useModelChoice(
  context: ComposerContext,
  { seed = null, resetKey = 0 }: ModelChoiceOptions = {},
): ModelChoiceState {
  const { agentId, agent, ready, sticky, preferences, patchThread } = context;
  const [picked, setPicked] = useState<{ key: string; choice: ModelChoice } | null>(null);
  const pickKey = `${context.scope}|${resetKey}`;

  const expertDefault = agent?.default_model?.trim() || null;
  const catalog = context.catalog ?? NO_MODELS;
  const applies =
    ready &&
    agentId !== null &&
    agent !== null &&
    !context.locked &&
    modelPickerApplies({ agentId, agentKind: agent.kind, catalog: context.catalog });

  const userChoice = picked?.key === pickKey ? picked.choice : null;
  let choice: ModelChoice | null = userChoice ?? seed;
  if (!choice && applies) {
    choice = initialModelChoice({ sticky, expertDefault, catalog, preferences });
  }
  // A saved model the catalog no longer offers falls back to Auto.
  const stale =
    applies && !userChoice && choice !== null && isStaleModel(choice.model, expertDefault, catalog);
  if (stale) {
    choice = chooseModel(null, catalog, preferences);
  }
  // Before the catalog arrives only a carried-over choice is trusted.
  const active = ready ? applies : seed !== null;

  // Write the Auto fallback back once, so reopening the thread cannot
  // restore the disabled model.
  const healedRef = useRef<string | null>(null);
  const staleChoice = stale ? choice : null;
  const stickyThreadId = sticky?.thread_id ?? null;
  useEffect(() => {
    if (staleChoice && stickyThreadId && healedRef.current !== context.scope) {
      healedRef.current = context.scope;
      patchThread(modelThreadPatch(staleChoice), stickyThreadId);
    }
  }, [staleChoice, stickyThreadId, context.scope, patchThread]);

  const commit = (next: ModelChoice) => {
    setPicked({ key: pickKey, choice: next });
    patchThread(modelThreadPatch(next));
  };

  return {
    available: applies,
    catalog,
    choice: active ? choice : null,
    selectModel: ref => commit(chooseModel(ref, catalog, preferences)),
    selectMode: mode => {
      if (choice) {
        commit(withReasoningMode(choice, mode));
      }
    },
    selectEffort: effort => {
      if (choice) {
        commit(withReasoningEffort(choice, effort));
      }
    },
    turnFields: active ? modelTurnFields(choice, expertDefault) : {},
  };
}
