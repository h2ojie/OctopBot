import type { KnowledgeErrorInfo } from './errors';

/**
 * Per-file upload states. A file that uploaded is dropped from the queue:
 * from then on it is a document row with its own indexing status.
 */
export type KnowledgeUploadState = 'queued' | 'uploading' | 'failed';

/** A file the user picked, as the document picker returns it. */
export interface KnowledgeUploadFile {
  uri: string;
  filename: string;
  mimeType: string;
  byteSize?: number;
}

export interface KnowledgeUploadItem extends KnowledgeUploadFile {
  id: string;
  kbId: string;
  /** Folder the file goes into; empty for the base root. */
  folder: string;
  state: KnowledgeUploadState;
  error?: KnowledgeErrorInfo;
}

export interface EnqueueOptions {
  kbId: string;
  folder: string;
  /** Server cap in bytes; larger files fail at once instead of uploading in vain. */
  maxBytes?: number;
  makeId: () => string;
}

const MB = 1024 * 1024;

/** Appends picked files in pick order. Files over a known cap are failed up front. */
export function enqueueUploads(
  queue: readonly KnowledgeUploadItem[],
  files: readonly KnowledgeUploadFile[],
  { kbId, folder, maxBytes, makeId }: EnqueueOptions,
): KnowledgeUploadItem[] {
  const added = files.map((file): KnowledgeUploadItem => {
    const oversize =
      maxBytes !== undefined && file.byteSize !== undefined && file.byteSize > maxBytes;
    return {
      ...file,
      id: makeId(),
      kbId,
      folder,
      state: oversize ? 'failed' : 'queued',
      ...(oversize ? { error: { kind: 'tooLarge', maxMb: Math.floor(maxBytes / MB) } } : {}),
    };
  });
  return [...queue, ...added];
}

/**
 * The next file to send, or `undefined`. Uploads run one at a time: a phone
 * uplink gains nothing from parallel requests, and order stays predictable.
 */
export function nextQueuedUpload(
  queue: readonly KnowledgeUploadItem[],
): KnowledgeUploadItem | undefined {
  if (queue.some(item => item.state === 'uploading')) {
    return undefined;
  }
  return queue.find(item => item.state === 'queued');
}

function update(
  queue: readonly KnowledgeUploadItem[],
  id: string,
  change: (item: KnowledgeUploadItem) => KnowledgeUploadItem,
): KnowledgeUploadItem[] {
  return queue.map(item => (item.id === id ? change(item) : item));
}

export function markUploading(
  queue: readonly KnowledgeUploadItem[],
  id: string,
): KnowledgeUploadItem[] {
  return update(queue, id, ({ error: _error, ...item }) => ({ ...item, state: 'uploading' }));
}

export function markUploadFailed(
  queue: readonly KnowledgeUploadItem[],
  id: string,
  error: KnowledgeErrorInfo,
): KnowledgeUploadItem[] {
  return update(queue, id, item => ({ ...item, state: 'failed', error }));
}

/** Puts a failed file back in line. Other states are left alone. */
export function retryUpload(
  queue: readonly KnowledgeUploadItem[],
  id: string,
): KnowledgeUploadItem[] {
  return update(queue, id, item => {
    if (item.state !== 'failed') {
      return item;
    }
    const { error: _error, ...rest } = item;
    return { ...rest, state: 'queued' };
  });
}

/** Drops a file: uploaded, cancelled while queued, or a failure dismissed. */
export function removeUpload(
  queue: readonly KnowledgeUploadItem[],
  id: string,
): KnowledgeUploadItem[] {
  return queue.filter(item => item.id !== id);
}

/** The files shown in one folder of one base, in pick order. */
export function uploadsIn(
  queue: readonly KnowledgeUploadItem[],
  kbId: string,
  folder: string,
): KnowledgeUploadItem[] {
  return queue.filter(item => item.kbId === kbId && item.folder === folder);
}

/** Relative path the upload form sends, so the document lands in `folder`. */
export function knowledgeUploadPath(folder: string, filename: string): string {
  const parent = folder.replace(/^\/+|\/+$/g, '');
  return parent ? `${parent}/${filename}` : filename;
}
