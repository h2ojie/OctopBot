/**
 * Platform file actions on already-local files: system share sheet (`expo-sharing`
 * with iOS `Share.share` fallback) and user-chosen folder saving via SAF /
 * system document picker (`expo-file-system`).
 */

import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform, Share } from 'react-native';

import { pickUniqueFileName, safeAttachmentExportName } from '@/core/chat/export-filename';
import {
  ExportError,
  SAVE_STAGING_FOLDER,
  withSystemFileModalLock,
  type LocalFile,
} from '@/platform/local-file';

type FileSystemModule = typeof import('expo-file-system');
type SharingModule = typeof import('expo-sharing');

const MIME_TO_UTI: Record<string, string> = {
  'application/pdf': 'com.adobe.pdf',
  'text/plain': 'public.plain-text',
  'text/csv': 'public.comma-separated-values-text',
};

const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

function loadFileSystem(): FileSystemModule {
  if (!requireOptionalNativeModule('FileSystem')) {
    throw new ExportError('unavailable');
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-file-system') as FileSystemModule;
  } catch {
    throw new ExportError('unavailable');
  }
}

function loadSharing(): SharingModule | null {
  if (!requireOptionalNativeModule('ExpoSharing')) {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-sharing') as SharingModule;
  } catch {
    return null;
  }
}

function isPickerCancelled(cause: unknown): boolean {
  if (!cause || typeof cause !== 'object') {
    return false;
  }
  const maybe = cause as { code?: unknown; message?: unknown; name?: unknown };
  const haystack =
    `${String(maybe.name ?? '')} ${String(maybe.code ?? '')} ${String(maybe.message ?? '')}`.toLowerCase();
  return haystack.includes('cancel');
}

function isDestinationExistsError(cause: unknown): boolean {
  if (!cause || typeof cause !== 'object') {
    return false;
  }
  const maybe = cause as { code?: unknown; message?: unknown; name?: unknown };
  const haystack =
    `${String(maybe.name ?? '')} ${String(maybe.code ?? '')} ${String(maybe.message ?? '')}`.toLowerCase();
  return (
    haystack.includes('destinationalreadyexists') ||
    haystack.includes('already exists') ||
    haystack.includes('eexist')
  );
}

function hasCaseInsensitiveMatchingExt(uri: string, mimeType: string): boolean {
  const expectedExt = MIME_TO_EXT[mimeType];
  if (!expectedExt) return false;
  const cleanUri = uri.split('?')[0].split('#')[0];
  const dot = cleanUri.lastIndexOf('.');
  if (dot <= 0) return false;
  return cleanUri.slice(dot + 1).toLowerCase() === expectedExt;
}

/** Whether sharing a local file can run on this binary/platform. */
export function canShareFile(): boolean {
  return loadSharing() !== null || Platform.OS === 'ios';
}

/** Whether saving a local file to a user-chosen folder can run on this binary. */
export function canSaveFileToDirectory(): boolean {
  return requireOptionalNativeModule('FileSystem') !== null;
}

/**
 * Presents the platform share sheet for a local file (`ACTION_SEND` with
 * FileProvider on Android, `UIActivityViewController` on iOS).
 * Note: Android share resolution only tells us the chooser/sheet closed, not
 * whether the target app completed importing the file.
 */
export function shareLocalFile(
  file: LocalFile,
  options?: { dialogTitle?: string; shouldContinue?: () => boolean },
): Promise<'done' | 'cancelled'> {
  return withSystemFileModalLock(async () => {
    if (options?.shouldContinue && !options.shouldContinue()) {
      return 'cancelled';
    }

    const sharing = loadSharing();
    if (sharing) {
      let available = false;
      try {
        available = await sharing.isAvailableAsync();
      } catch {
        available = false;
      }
      if (options?.shouldContinue && !options.shouldContinue()) {
        return 'cancelled';
      }
      if (available) {
        const normalizedMime = file.mimeType
          ? file.mimeType.toLowerCase().split(';')[0].trim()
          : '';
        // On iOS, expo-sharing appends preferred ext if case differs (e.g. .PDF -> .PDF.pdf).
        const skipIosTypeHint =
          Platform.OS === 'ios' &&
          normalizedMime &&
          hasCaseInsensitiveMatchingExt(file.uri, normalizedMime);
        const uti = !skipIosTypeHint && normalizedMime ? MIME_TO_UTI[normalizedMime] : undefined;
        try {
          await sharing.shareAsync(file.uri, {
            ...(!skipIosTypeHint && normalizedMime ? { mimeType: normalizedMime } : {}),
            ...(uti ? { UTI: uti } : {}),
            ...(options?.dialogTitle ? { dialogTitle: options.dialogTitle } : {}),
          });
          return 'done';
        } catch {
          throw new ExportError('share');
        }
      }
    }

    if (Platform.OS === 'ios') {
      try {
        const result = await Share.share({ url: file.uri });
        return result.action === Share.dismissedAction ? 'cancelled' : 'done';
      } catch {
        throw new ExportError('share');
      }
    }

    throw new ExportError('unavailable');
  });
}

/**
 * Prompts the user to pick a destination folder and copies the local file into
 * it without overwriting any existing file.
 */
export function saveLocalFileToDirectory(
  file: LocalFile,
  options?: { shouldContinue?: () => boolean },
): Promise<'saved' | 'cancelled'> {
  return withSystemFileModalLock(async () => {
    if (options?.shouldContinue && !options.shouldContinue()) {
      return 'cancelled';
    }

    const fs = loadFileSystem();
    let directory: InstanceType<FileSystemModule['Directory']>;
    try {
      directory = await fs.Directory.pickDirectoryAsync();
    } catch (cause) {
      if (isPickerCancelled(cause)) {
        return 'cancelled';
      }
      throw new ExportError('storage');
    }

    if (options?.shouldContinue && !options.shouldContinue()) {
      return 'cancelled';
    }

    const existingNames = new Set<string>();
    try {
      for (const entry of directory.list()) {
        if (entry.name) {
          existingNames.add(entry.name);
        }
      }
    } catch {
      // Some providers restrict listing before creation; copy still checks collisions.
    }

    const source = new fs.File(file.uri);
    if (!source.exists) {
      throw new ExportError('storage');
    }

    const desiredName = safeAttachmentExportName(file.fileName || source.name || 'file');
    let targetName = pickUniqueFileName(desiredName, name => existingNames.has(name));

    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (options?.shouldContinue && !options.shouldContinue()) {
        return 'cancelled';
      }
      if (targetName === source.name) {
        try {
          await source.copy(directory, { overwrite: false });
          return 'saved';
        } catch (cause) {
          if (!isDestinationExistsError(cause)) {
            throw new ExportError('storage');
          }
          existingNames.add(targetName);
          targetName = pickUniqueFileName(desiredName, name => existingNames.has(name));
          continue;
        }
      }

      const stagingId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const stagingDir = new fs.Directory(fs.Paths.cache, SAVE_STAGING_FOLDER, stagingId);
      let stagedReady = false;
      try {
        stagingDir.create({ intermediates: true, idempotent: true });
        const staged = new fs.File(stagingDir, targetName);
        await source.copy(staged, { overwrite: true });
        stagedReady = true;
        if (options?.shouldContinue && !options.shouldContinue()) {
          return 'cancelled';
        }
        await staged.copy(directory, { overwrite: false });
        return 'saved';
      } catch (cause) {
        if (!stagedReady || !isDestinationExistsError(cause)) {
          throw new ExportError('storage');
        }
        existingNames.add(targetName);
        targetName = pickUniqueFileName(desiredName, name => existingNames.has(name));
      } finally {
        try {
          if (stagingDir.exists) {
            stagingDir.delete();
          }
        } catch {
          // Ignore staging cleanup errors.
        }
      }
    }

    throw new ExportError('storage');
  });
}
