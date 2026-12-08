import { describeKnowledgeError } from '@/core/knowledge/errors';
import type { Dict } from '@/i18n/strings';

/** Localized one-line explanation of a failed knowledge request. */
export function knowledgeErrorMessage(strings: Dict, error: unknown): string {
  const info = describeKnowledgeError(error);
  if (info.kind === 'tooLarge') {
    return strings.knowledge.errors.tooLarge(info.maxMb);
  }
  return strings.knowledge.errors[info.kind];
}
