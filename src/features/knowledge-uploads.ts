import { useSyncExternalStore } from 'react';

import type { HttpClient } from '@/core/api/http';
import { KnowledgeApi } from '@/core/api/knowledge';
import { describeKnowledgeError } from '@/core/knowledge/errors';
import {
  enqueueUploads,
  knowledgeUploadPath,
  markUploadFailed,
  markUploading,
  nextQueuedUpload,
  removeUpload,
  retryUpload,
  uploadsIn,
  type KnowledgeUploadFile,
  type KnowledgeUploadItem,
} from '@/core/knowledge/upload-queue';
import { localFilePart } from '@/platform/multipart';

/**
 * App-wide knowledge upload queue. It lives outside any screen so files keep
 * uploading when the user leaves the folder they were added to, and the
 * folder shows their progress again on return.
 *
 * The queue belongs to one session: it is bound to the `HttpClient` that
 * added the files, and a client from a new sign-in starts an empty queue.
 */
interface UploadStore {
  client: HttpClient | null;
  queue: KnowledgeUploadItem[];
  /** Uploads finished per base, so an open listing knows to reload. */
  completed: Readonly<Record<string, number>>;
}

let store: UploadStore = { client: null, queue: [], completed: {} };
const listeners = new Set<() => void>();
let pumping = false;
let idSeq = 0;

function setStore(next: UploadStore): void {
  store = next;
  listeners.forEach(listener => {
    listener();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): UploadStore {
  return store;
}

function adopt(client: HttpClient): void {
  if (store.client !== client) {
    setStore({ client, queue: [], completed: {} });
  }
}

/** Sends queued files one at a time until none is left. */
async function pump(): Promise<void> {
  if (pumping) {
    return;
  }
  pumping = true;
  try {
    for (;;) {
      const { client } = store;
      const item = nextQueuedUpload(store.queue);
      if (!client || !item) {
        return;
      }
      setStore({ ...store, queue: markUploading(store.queue, item.id) });
      try {
        await new KnowledgeApi(client).upload(
          item.kbId,
          localFilePart({ uri: item.uri, name: item.filename, type: item.mimeType }),
          knowledgeUploadPath(item.folder, item.filename),
        );
        if (store.client === client) {
          setStore({
            ...store,
            queue: removeUpload(store.queue, item.id),
            completed: { ...store.completed, [item.kbId]: (store.completed[item.kbId] ?? 0) + 1 },
          });
        }
      } catch (error) {
        if (store.client === client) {
          setStore({
            ...store,
            queue: markUploadFailed(store.queue, item.id, describeKnowledgeError(error)),
          });
        }
      }
    }
  } finally {
    pumping = false;
  }
}

/** Queues picked files for `folder` of a base and starts sending them. */
export function enqueueKnowledgeUploads(
  client: HttpClient,
  files: readonly KnowledgeUploadFile[],
  target: { kbId: string; folder: string; maxBytes?: number },
): void {
  adopt(client);
  setStore({
    ...store,
    queue: enqueueUploads(store.queue, files, {
      ...target,
      makeId: () => `upload-${String(Date.now())}-${String((idSeq += 1))}`,
    }),
  });
  void pump();
}

/** Puts a failed file back in line. */
export function retryKnowledgeUpload(client: HttpClient, id: string): void {
  if (store.client !== client) {
    return;
  }
  setStore({ ...store, queue: retryUpload(store.queue, id) });
  void pump();
}

/** Cancels a queued file or dismisses a failed one; a running upload is left to finish. */
export function removeKnowledgeUpload(client: HttpClient, id: string): void {
  if (store.client !== client) {
    return;
  }
  const item = store.queue.find(entry => entry.id === id);
  if (!item || item.state === 'uploading') {
    return;
  }
  setStore({ ...store, queue: removeUpload(store.queue, id) });
}

/**
 * Files queued for one folder of a base, plus a counter of finished uploads
 * into that base that bumps when one lands.
 */
export function useKnowledgeUploads(
  client: HttpClient,
  kbId: string,
  folder: string,
): { items: KnowledgeUploadItem[]; completed: number } {
  const current = useSyncExternalStore(subscribe, snapshot);
  if (current.client !== client) {
    return { items: [], completed: 0 };
  }
  return {
    items: uploadsIn(current.queue, kbId, folder),
    completed: current.completed[kbId] ?? 0,
  };
}
