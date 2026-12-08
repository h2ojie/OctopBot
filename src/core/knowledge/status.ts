import type { KnowledgeDocument, KnowledgeDocumentStatus } from '../api/types';

type StatusFields = Pick<KnowledgeDocument, 'status' | 'is_dir'>;

/**
 * Indexing state worth showing for a row, or `null` for folders and for
 * payloads that carry no (or an unknown) status — an older server simply
 * shows no badge instead of a wrong one.
 */
export function knowledgeDocState(doc: StatusFields): KnowledgeDocumentStatus | null {
  if (doc.is_dir === true || !isKnownStatus(doc.status)) {
    return null;
  }
  return doc.status;
}

const KNOWN_STATUSES: readonly string[] = ['pending', 'processing', 'ready', 'failed'];

function isKnownStatus(status: string | undefined): status is KnowledgeDocumentStatus {
  return status !== undefined && KNOWN_STATUSES.includes(status);
}

/** True while the indexer has not finished with this file. */
export function isKnowledgeDocIndexing(doc: StatusFields): boolean {
  const state = knowledgeDocState(doc);
  return state === 'pending' || state === 'processing';
}

/** Whether a listing should be polled until its files settle. */
export function hasIndexingDocuments(docs: readonly StatusFields[]): boolean {
  return docs.some(isKnowledgeDocIndexing);
}

/**
 * Poll cadence while files are indexing: quick at first, when a small note
 * or document usually finishes, then slower so a long PDF does not keep the
 * radio busy.
 */
export function knowledgePollDelayMs(elapsedMs: number): number {
  if (elapsedMs < 30_000) {
    return 2_500;
  }
  if (elapsedMs < 120_000) {
    return 5_000;
  }
  return 10_000;
}
