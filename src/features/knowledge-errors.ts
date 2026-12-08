import { describeKnowledgeError, type KnowledgeErrorInfo } from '@/core/knowledge/errors';
import type { Dict } from '@/i18n/strings';

/** Localized one-line explanation of a classified knowledge failure. */
export function knowledgeErrorInfoMessage(strings: Dict, info: KnowledgeErrorInfo): string {
  if (info.kind === 'tooLarge') {
    return strings.knowledge.errors.tooLarge(info.maxMb);
  }
  return strings.knowledge.errors[info.kind];
}

/** Localized one-line explanation of a failed knowledge request. */
export function knowledgeErrorMessage(strings: Dict, error: unknown): string {
  return knowledgeErrorInfoMessage(strings, describeKnowledgeError(error));
}
