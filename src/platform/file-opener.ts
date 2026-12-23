/**
 * Opens files the assistant sent: download once into the cache directory
 * with the session's auth header, then hand the local copy to the system
 * viewer (Quick Look on iOS, an app chooser for ACTION_VIEW on Android).
 *
 * The ONLY place chat files touch `expo-file-system` (AGENTS.md wrapper
 * hygiene). The native module is probed before the JS package is required,
 * so a stale binary fails closed with `FileOpenError('unavailable')`.
 */

import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform, Share } from 'react-native';

import { canShareFile, saveLocalFileToDirectory, shareLocalFile } from '@/platform/file-actions';
import { ExportError, withSystemFileModalLock, type LocalFile } from '@/platform/local-file';

type FileSystemModule = typeof import('expo-file-system');
type FsFile = InstanceType<FileSystemModule['File']>;

export type FileOpenFailure = 'unavailable' | 'download' | 'no-app' | 'too-large';

export class FileOpenError extends Error {
  constructor(readonly reason: FileOpenFailure) {
    super(reason);
    this.name = 'FileOpenError';
  }
}

/** Where a file comes from and where its cached copy lives. */
export interface FileSource {
  /** Absolute URL of a server file; fetched with `headers`. */
  url?: string;
  headers?: Record<string, string>;
  /** Inline base64 bytes (no server copy). */
  data?: string;
  /** Cache folder for this file; scope it to server + account + file + delivery. */
  cacheKey: string;
  /** File name in the cache, so the viewer shows it and picks the type. */
  fileName: string;
  /** Original sanitized name for saving/sharing when distinct from cache key name. */
  exportName?: string;
  mimeType?: string;
}

const CACHE_FOLDER = 'chat-files';
export const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const inflightDownloads = new Map<string, Promise<{ uri: string; size: number }>>();

function loadFileSystem(): FileSystemModule {
  if (!requireOptionalNativeModule('FileSystem')) {
    throw new FileOpenError('unavailable');
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-file-system') as FileSystemModule;
  } catch {
    throw new FileOpenError('unavailable');
  }
}

function cacheTarget(fs: FileSystemModule, source: FileSource): FsFile {
  return new fs.File(fs.Paths.cache, CACHE_FOLDER, source.cacheKey, source.fileName);
}

function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, '');
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

/** Size of an already cached copy, or undefined. Never touches the network. */
export function cachedFileSize(source: FileSource): number | undefined {
  try {
    const file = cacheTarget(loadFileSystem(), source);
    return file.exists && file.size > 0 && file.size <= MAX_DOWNLOAD_BYTES ? file.size : undefined;
  } catch {
    return undefined;
  }
}

/** Local copy of the file, downloading (or decoding) it on first use. */
export async function fetchToCache(source: FileSource): Promise<{ uri: string; size: number }> {
  const fs = loadFileSystem();
  const target = cacheTarget(fs, source);
  if (target.exists && target.size > 0) {
    if (target.size > MAX_DOWNLOAD_BYTES) {
      throw new FileOpenError('too-large');
    }
    return { uri: target.uri, size: target.size };
  }

  const inflightKey = `${source.cacheKey}/${source.fileName}`;
  const existing = inflightDownloads.get(inflightKey);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<{ uri: string; size: number }> => {
    const folder = new fs.Directory(fs.Paths.cache, CACHE_FOLDER, source.cacheKey);
    const partial = new fs.File(folder, `${source.fileName}.part`);
    let abortReason: FileOpenFailure | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      folder.create({ intermediates: true, idempotent: true });
      // Write next to the target and move it in, so an interrupted transfer
      // never leaves a truncated file that later reads as cached.
      if (source.data) {
        if (estimateBase64Bytes(source.data) > MAX_DOWNLOAD_BYTES) {
          throw new FileOpenError('too-large');
        }
        await partial.write(source.data, { encoding: 'base64' });
      } else if (source.url) {
        const controller =
          typeof AbortController !== 'undefined' ? new AbortController() : undefined;
        if (controller) {
          timeoutId = setTimeout(() => {
            abortReason = 'download';
            controller.abort();
          }, DOWNLOAD_TIMEOUT_MS);
        }
        await fs.File.downloadFileAsync(source.url, partial, {
          headers: source.headers,
          idempotent: true,
          ...(controller ? { signal: controller.signal } : {}),
          onProgress: progress => {
            if (
              progress.bytesWritten > MAX_DOWNLOAD_BYTES ||
              (progress.totalBytes > 0 && progress.totalBytes > MAX_DOWNLOAD_BYTES)
            ) {
              abortReason = 'too-large';
              controller?.abort();
            }
          },
        });
      } else {
        throw new FileOpenError('download');
      }

      if (!partial.exists || partial.size <= 0) {
        throw new FileOpenError('download');
      }
      if (partial.size > MAX_DOWNLOAD_BYTES) {
        throw new FileOpenError('too-large');
      }
      await partial.move(target, { overwrite: true });
      return { uri: target.uri, size: target.size };
    } catch (cause) {
      try {
        if (partial.exists) {
          partial.delete();
        }
      } catch {
        // Ignore cleanup errors.
      }
      if (abortReason !== null) {
        throw new FileOpenError(abortReason);
      }
      if (cause instanceof FileOpenError) {
        throw cause;
      }
      throw new FileOpenError('download');
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }
  })().finally(() => {
    inflightDownloads.delete(inflightKey);
  });

  inflightDownloads.set(inflightKey, task);
  return task;
}

/** Downloads (once) and returns a `LocalFile` descriptor ready for preview, share, or save. */
export async function ensureCachedLocalFile(source: FileSource): Promise<LocalFile> {
  const cached = await fetchToCache(source);
  return {
    uri: cached.uri,
    fileName: source.exportName ?? source.fileName,
    mimeType: source.mimeType ?? 'application/octet-stream',
    size: cached.size,
  };
}

/** Opens an already-cached `LocalFile` in the system viewer. */
export function openLocalFile(
  localFile: LocalFile,
  options?: { shouldContinue?: () => boolean },
): Promise<void> {
  return withSystemFileModalLock(async () => {
    if (options?.shouldContinue && !options.shouldContinue()) {
      return;
    }
    const fs = loadFileSystem();
    const file = new fs.File(localFile.uri);
    const previewOptions =
      localFile.mimeType && localFile.mimeType !== 'application/octet-stream'
        ? { mimeType: localFile.mimeType }
        : undefined;
    let previewable = false;
    try {
      previewable = await file.canPreview(previewOptions);
    } catch {
      previewable = false;
    }
    if (options?.shouldContinue && !options.shouldContinue()) {
      return;
    }
    if (previewable) {
      try {
        await file.preview({ ...previewOptions, title: localFile.fileName });
        return;
      } catch {
        // Android can return canPreview=true yet fail when launching the viewer.
        if (Platform.OS !== 'ios') {
          throw new FileOpenError('no-app');
        }
      }
    }
    // Quick Look declined the type: the share sheet still offers "Save to
    // Files" and every app that accepts it.
    if (options?.shouldContinue && !options.shouldContinue()) {
      return;
    }
    if (Platform.OS === 'ios') {
      await Share.share({ url: file.uri });
      return;
    }
    throw new FileOpenError('no-app');
  });
}

/**
 * Downloads (once) and opens the file in the system viewer. Quick Look
 * carries its own share and save actions on iOS; Android hands the file to
 * whichever installed app opens the type.
 */
export async function openFile(
  source: FileSource,
  options?: { shouldContinue?: () => boolean },
): Promise<void> {
  const localFile = await ensureCachedLocalFile(source);
  await openLocalFile(localFile, options);
}

/** Shares an already-cached `LocalFile`, falling back to `openLocalFile` on stale Android binaries. */
export async function shareCachedFile(
  localFile: LocalFile,
  options?: { shouldContinue?: () => boolean },
): Promise<'done' | 'cancelled'> {
  if (options?.shouldContinue && !options.shouldContinue()) {
    return 'cancelled';
  }
  if (canShareFile()) {
    try {
      return await shareLocalFile(localFile, { shouldContinue: options?.shouldContinue });
    } catch (cause) {
      if (cause instanceof ExportError && cause.reason === 'unavailable') {
        await openLocalFile(localFile, options);
        return 'done';
      }
      throw cause;
    }
  }
  await openLocalFile(localFile, options);
  return 'done';
}

/**
 * Downloads (once) and presents the system share sheet for the file (`ACTION_SEND`
 * on Android via `expo-sharing`, `UIActivityViewController` on iOS). Falls back
 * to the system viewer on older Android binaries without `ExpoSharing`.
 */
export async function shareFile(
  source: FileSource,
  options?: { shouldContinue?: () => boolean },
): Promise<'done' | 'cancelled'> {
  const localFile = await ensureCachedLocalFile(source);
  return shareCachedFile(localFile, options);
}

/** Downloads (once) and saves the file into a user-selected folder. */
export async function saveFileToDirectory(
  source: FileSource,
  options?: { shouldContinue?: () => boolean },
): Promise<{
  outcome: 'saved' | 'cancelled';
  size: number;
}> {
  const localFile = await ensureCachedLocalFile(source);
  const outcome = await saveLocalFileToDirectory(localFile, options);
  return { outcome, size: localFile.size ?? 0 };
}
