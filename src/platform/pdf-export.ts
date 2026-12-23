/**
 * Local HTML -> PDF generation behind `expo-print` + `expo-file-system`.
 * Keeps generated PDFs in an isolated cache directory with named files and
 * expires stale temporary exports.
 */

import { requireOptionalNativeModule } from 'expo-modules-core';

import {
  ExportError,
  PDF_EXPORTS_FOLDER,
  SAVE_STAGING_FOLDER,
  type LocalFile,
} from '@/platform/local-file';

type PrintModule = typeof import('expo-print');
type FileSystemModule = typeof import('expo-file-system');

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_TTL_MS = 60 * 60 * 1000;

// A4 page size in 72 PPI points.
const A4_WIDTH_PT = 595;
const A4_HEIGHT_PT = 842;

function loadPrint(): PrintModule {
  if (!requireOptionalNativeModule('ExpoPrint')) {
    throw new ExportError('unavailable');
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-print') as PrintModule;
  } catch {
    throw new ExportError('unavailable');
  }
}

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

/** Whether local PDF generation is linked into this native binary. */
export function canExportPdf(): boolean {
  return (
    requireOptionalNativeModule('ExpoPrint') !== null &&
    requireOptionalNativeModule('FileSystem') !== null
  );
}

function deleteFileQuietly(fs: FileSystemModule, uri: string | undefined): void {
  if (!uri) return;
  try {
    const file = new fs.File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Ignore cleanup errors.
  }
}

/** Deletes a generated PDF export folder or file best-effort. */
export function deletePdfFile(uri: string): void {
  try {
    const fs = loadFileSystem();
    const file = new fs.File(uri);
    const parent = file.parentDirectory;
    if (file.exists) {
      file.delete();
    }
    if (parent.exists && parent.uri.includes(`/${PDF_EXPORTS_FOLDER}/`)) {
      const remaining = parent.list();
      if (remaining.length === 0) {
        parent.delete();
      }
    }
  } catch {
    // Ignore cleanup errors.
  }
}

/** Removes all cached exported PDFs and staging files (e.g., on logout or account switch). */
export function cleanupAllPdfExports(): void {
  let fs: FileSystemModule;
  try {
    fs = loadFileSystem();
  } catch {
    return;
  }

  for (const folderName of [PDF_EXPORTS_FOLDER, SAVE_STAGING_FOLDER]) {
    try {
      const root = new fs.Directory(fs.Paths.cache, folderName);
      if (root.exists) {
        root.delete();
      }
    } catch {
      // Ignore cleanup errors.
    }
  }
}

/** Sweeps stale exported PDFs and save-staging directories from cache. */
export function cleanupExpiredPdfExports(maxAgeMs = DEFAULT_TTL_MS): void {
  let fs: FileSystemModule;
  try {
    fs = loadFileSystem();
  } catch {
    return;
  }

  const cutoff = Date.now() - maxAgeMs;
  for (const folderName of [PDF_EXPORTS_FOLDER, SAVE_STAGING_FOLDER]) {
    try {
      const root = new fs.Directory(fs.Paths.cache, folderName);
      if (!root.exists) continue;
      for (const entry of root.list()) {
        try {
          if (entry instanceof fs.Directory) {
            const stamp = Number(entry.name.split('-')[0]);
            if (Number.isFinite(stamp) && stamp > 0 && stamp < cutoff) {
              entry.delete();
            }
          } else if (entry instanceof fs.File) {
            const mtime = entry.modificationTime;
            if (typeof mtime === 'number' && mtime < cutoff) {
              entry.delete();
            }
          }
        } catch {
          // Skip locked or vanishing entry.
        }
      }
    } catch {
      // Ignore missing or unreadable root.
    }
  }
}

/**
 * Renders self-contained HTML into a named PDF file in `cache/pdf-exports/`.
 * Enforces a soft timeout and cleans up late results if the caller already
 * timed out or switched sessions / unmounted.
 */
export async function renderHtmlToPdf(options: {
  html: string;
  fileName: string;
  timeoutMs?: number;
  shouldKeep?: () => boolean;
}): Promise<LocalFile> {
  const print = loadPrint();
  const fs = loadFileSystem();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const printPromise = print.printToFileAsync({
    html: options.html,
    width: A4_WIDTH_PT,
    height: A4_HEIGHT_PT,
    base64: false,
  });

  // Never leave an unhandled rejection if print rejects after timeout.
  printPromise.then(
    result => {
      if (timedOut || (options.shouldKeep && !options.shouldKeep())) {
        deleteFileQuietly(fs, result.uri);
      }
    },
    () => undefined,
  );

  let printedUri: string;
  try {
    const result = await Promise.race([
      printPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          reject(new ExportError('timeout'));
        }, timeoutMs);
      }),
    ]);
    printedUri = result.uri;
  } catch (cause) {
    if (cause instanceof ExportError) {
      throw cause;
    }
    throw new ExportError('render');
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }

  if (options.shouldKeep && !options.shouldKeep()) {
    deleteFileQuietly(fs, printedUri);
    throw new ExportError('render');
  }

  const runFolder = new fs.Directory(
    fs.Paths.cache,
    PDF_EXPORTS_FOLDER,
    `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );

  try {
    runFolder.create({ intermediates: true, idempotent: true });
    const source = new fs.File(printedUri);
    if (!source.exists || source.size <= 0) {
      throw new ExportError('render');
    }
    const targetName = options.fileName.endsWith('.pdf')
      ? options.fileName
      : `${options.fileName}.pdf`;
    const target = new fs.File(runFolder, targetName);
    await source.move(target, { overwrite: true });
    if (!target.exists || target.size <= 0) {
      throw new ExportError('render');
    }
    if (options.shouldKeep && !options.shouldKeep()) {
      deleteFileQuietly(fs, target.uri);
      throw new ExportError('render');
    }
    return {
      uri: target.uri,
      fileName: target.name,
      mimeType: 'application/pdf',
      size: target.size,
    };
  } catch (cause) {
    deleteFileQuietly(fs, printedUri);
    try {
      if (runFolder.exists) runFolder.delete();
    } catch {
      // Ignore cleanup errors.
    }
    if (cause instanceof ExportError) {
      throw cause;
    }
    throw new ExportError('storage');
  }
}
