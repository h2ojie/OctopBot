import type { SendOptions, ThreadUpdate } from '../api/threads';
import type {
  AgentKind,
  ModelReasoningPreference,
  ReasoningCapability,
  ReasoningMode,
  ResolvedModel,
} from '../api/types';

/**
 * Per-conversation model + thinking choice, mirroring the web dashboard's
 * composer (`useChatComposerResources`). `model` is a `provider/model` ref;
 * `null` is Auto (the server routes: the thread's model, the expert's
 * default, the account's preferred model, then the global fallback).
 */
export interface ModelChoice {
  model: string | null;
  reasoningMode: ReasoningMode;
  reasoningEffort: string | null;
}

/** Thread-sticky settings as the thread list reports them. */
export interface StickyModelSettings {
  model_ref?: string | null;
  reasoning_mode?: ReasoningMode | null;
  reasoning_effort?: string | null;
}

export type ModelPreferences = Record<string, ModelReasoningPreference>;

/** The wire ref of a catalog row. */
export function modelRef(model: Pick<ResolvedModel, 'provider_name' | 'model'>): string {
  return `${model.provider_name}/${model.model}`;
}

export function findModel(
  catalog: readonly ResolvedModel[],
  ref: string | null | undefined,
): ResolvedModel | undefined {
  if (!ref) {
    return undefined;
  }
  return catalog.find(model => modelRef(model) === ref);
}

/** Display name for a ref: the catalog name, else the part after the provider. */
export function modelName(ref: string, catalog: readonly ResolvedModel[]): string {
  const match = findModel(catalog, ref);
  if (match) {
    return match.name || match.model;
  }
  const slash = ref.indexOf('/');
  return slash > 0 && slash < ref.length - 1 ? ref.slice(slash + 1) : ref;
}

/** Thinking capability of a ref, or null when the model has none. */
export function reasoningOf(
  catalog: readonly ResolvedModel[],
  ref: string | null | undefined,
): ReasoningCapability | null {
  const capability = findModel(catalog, ref)?.reasoning_config;
  return capability?.supported ? capability : null;
}

/** A model that always thinks and accepts no thinking settings. */
export function isAlwaysReasoning(capability: ReasoningCapability | null): boolean {
  return capability?.adapter === 'status_only';
}

/** Thinking modes the model offers; `disabled` only when it can be turned off. */
export function reasoningModes(capability: ReasoningCapability | null): ReasoningMode[] {
  if (!capability || isAlwaysReasoning(capability)) {
    return [];
  }
  return capability.toggle ? ['auto', 'enabled', 'disabled'] : ['auto', 'enabled'];
}

/** Effort levels to offer (none for an always-thinking model). */
export function reasoningEfforts(capability: ReasoningCapability | null): string[] {
  if (!capability || isAlwaysReasoning(capability)) {
    return [];
  }
  return capability.efforts;
}

/** Defaults for a freshly picked model: the account's saved choice, then the model's own. */
export function reasoningDefaults(
  ref: string | null,
  catalog: readonly ResolvedModel[],
  preferences: ModelPreferences,
): { mode: ReasoningMode; effort: string | null } {
  const saved = ref ? preferences[ref] : undefined;
  const capability = reasoningOf(catalog, ref);
  return {
    mode: saved?.mode || capability?.default_mode || 'auto',
    effort: saved?.effort || capability?.default_effort || null,
  };
}

/**
 * The choice a conversation opens with: the thread's sticky model, else the
 * expert's default, else Auto. Sticky thinking wins over defaults.
 */
export function initialModelChoice(input: {
  sticky?: StickyModelSettings | null;
  expertDefault: string | null;
  catalog: readonly ResolvedModel[];
  preferences: ModelPreferences;
}): ModelChoice {
  const model = input.sticky?.model_ref || input.expertDefault || null;
  const defaults = reasoningDefaults(model, input.catalog, input.preferences);
  return {
    model,
    reasoningMode: input.sticky?.reasoning_mode || defaults.mode,
    reasoningEffort: input.sticky?.reasoning_effort || defaults.effort,
  };
}

/** Picking a model resets thinking to that model's defaults. */
export function chooseModel(
  ref: string | null,
  catalog: readonly ResolvedModel[],
  preferences: ModelPreferences,
): ModelChoice {
  const defaults = reasoningDefaults(ref, catalog, preferences);
  return { model: ref, reasoningMode: defaults.mode, reasoningEffort: defaults.effort };
}

export function withReasoningMode(choice: ModelChoice, mode: ReasoningMode): ModelChoice {
  return { ...choice, reasoningMode: mode };
}

/** An effort implies thinking: picking one while thinking is off turns it on. */
export function withReasoningEffort(choice: ModelChoice, effort: string): ModelChoice {
  return {
    ...choice,
    reasoningMode: choice.reasoningMode === 'disabled' ? 'enabled' : choice.reasoningMode,
    reasoningEffort: effort,
  };
}

/**
 * A saved override the catalog no longer offers (model disabled or hidden).
 * The expert's own default is kept even when this viewer's catalog lacks it.
 */
export function isStaleModel(
  ref: string | null,
  expertDefault: string | null,
  catalog: readonly ResolvedModel[],
): boolean {
  return ref !== null && ref !== expertDefault && findModel(catalog, ref) === undefined;
}

/**
 * Turn fields for `user_turn`. The model is sent only when it differs from
 * the expert's default (the default needs no override); thinking is always
 * stated so the server can keep it on the thread.
 */
export function modelTurnFields(
  choice: ModelChoice | null,
  expertDefault: string | null,
): Pick<SendOptions, 'model' | 'reasoning_mode' | 'reasoning_effort'> {
  if (!choice) {
    return {};
  }
  return {
    ...(choice.model && choice.model !== expertDefault ? { model: choice.model } : {}),
    reasoning_mode: choice.reasoningMode,
    ...(choice.reasoningEffort ? { reasoning_effort: choice.reasoningEffort } : {}),
  };
}

/** Thread PATCH that makes the choice sticky for later turns. */
export function modelThreadPatch(choice: ModelChoice): ThreadUpdate {
  return {
    model_ref: choice.model,
    reasoning_mode: choice.reasoningMode,
    reasoning_effort: choice.reasoningEffort,
  };
}

/**
 * The picker applies to the server's own experts. Bridge experts (`bridge:`
 * shadow ids) and managed runners choose their model elsewhere, and an empty
 * or missing catalog leaves nothing to pick.
 */
export function modelPickerApplies(input: {
  agentId: string;
  agentKind: AgentKind | string | null | undefined;
  catalog: readonly ResolvedModel[] | null;
}): boolean {
  return (
    !input.agentId.startsWith('bridge:') &&
    input.agentKind !== 'managed' &&
    input.catalog !== null &&
    input.catalog.length > 0
  );
}

/** Case-insensitive match on the display name, model id or provider. */
export function filterModels(catalog: readonly ResolvedModel[], query: string): ResolvedModel[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [...catalog];
  }
  return catalog.filter(
    model =>
      (model.name ?? '').toLowerCase().includes(needle) ||
      model.model.toLowerCase().includes(needle) ||
      model.provider_name.toLowerCase().includes(needle),
  );
}

/** What the chip says about thinking, or null when there is nothing to say. */
export type ReasoningSummary =
  { kind: 'always' } | { kind: 'effort'; effort: string } | { kind: 'mode'; mode: ReasoningMode };

export function reasoningSummary(
  choice: ModelChoice,
  catalog: readonly ResolvedModel[],
): ReasoningSummary | null {
  const capability = reasoningOf(catalog, choice.model);
  if (!capability) {
    return null;
  }
  if (isAlwaysReasoning(capability)) {
    return { kind: 'always' };
  }
  if (choice.reasoningEffort && choice.reasoningMode !== 'disabled') {
    return { kind: 'effort', effort: choice.reasoningEffort };
  }
  return { kind: 'mode', mode: choice.reasoningMode };
}
