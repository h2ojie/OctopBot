/**
 * Quick expert creation from the phone. The body targets `POST /api/agents`
 * with the server's blank `default` template — the same seed the web
 * console's "new expert" starts from (one editable AGENTS.md plus its
 * welcome prompts). A server whose library lacks the template skips the copy
 * and still creates the expert.
 */
export const BLANK_EXPERT_TEMPLATE = 'default';

export interface ExpertCreateDraft {
  name: string;
  description: string;
  /** Role / instructions; stored as the expert's `system_prompt`. */
  rolePrompt: string;
}

export interface ExpertCreateBody {
  name: string;
  description?: string;
  system_prompt?: string;
  template_name?: string;
}

export function buildExpertCreateBody(draft: ExpertCreateDraft): ExpertCreateBody {
  const description = draft.description.trim();
  const rolePrompt = draft.rolePrompt.trim();
  return {
    name: draft.name.trim(),
    ...(description ? { description } : {}),
    ...(rolePrompt ? { system_prompt: rolePrompt } : {}),
    template_name: BLANK_EXPERT_TEMPLATE,
  };
}

export function canSubmitExpertDraft(draft: ExpertCreateDraft): boolean {
  return draft.name.trim().length > 0;
}

export type ExpertCreateFailure = 'nameTaken' | 'quota' | 'notAllowed' | 'unconfirmed' | 'generic';

/** Maps a failed create to the copy the sheet shows. */
export function expertCreateFailure(code: string | null | undefined): ExpertCreateFailure {
  switch (code) {
    case 'AGENT_NAME_TAKEN':
      return 'nameTaken';
    case 'AGENT_QUOTA_EXCEEDED':
      return 'quota';
    case 'FORBIDDEN':
    case 'BACKEND_TYPE_NOT_ALLOWED':
      return 'notAllowed';
    case 'NETWORK_ERROR':
      // A dropped or timed-out answer may still have created the expert
      // (the server finishes what it accepted): ask for a refresh, not a retry.
      return 'unconfirmed';
    default:
      return 'generic';
  }
}
