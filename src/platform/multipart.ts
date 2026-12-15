/**
 * Multipart file parts for Expo's WinterCG fetch.
 *
 * Expo SDK 58's global fetch rejects React Native's `{ uri, name, type }`
 * FormData descriptors ("Unsupported FormDataPart implementation"). It does
 * serialize any object exposing `bytes()`, taking the part's filename from
 * `name` and its Content-Type from `type`. This is the ONLY place such parts
 * are constructed for uploads (AGENTS.md wrapper hygiene).
 */

import type { MultipartUpload } from '@/core/api/http';

export interface LocalFilePart {
  uri: string;
  name: string;
  type: string;
}

/** The byte source behind a part — an `expo-file-system` `File` in the app. */
export interface PartBytesSource {
  bytes: () => Promise<Uint8Array>;
}

type FileModule = typeof import('expo-file-system');

function loadFileSystem(): FileModule | null {
  try {
    // Lazy: avoid hard-failing Jest / web when the native module is absent.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-file-system') as FileModule;
    return mod;
  } catch {
    return null;
  }
}

/**
 * Wraps a byte source with the caller's filename and MIME type.
 *
 * A bare `File` would send its own basename and a MIME type the OS guesses
 * from the extension (Android's MimeTypeMap, iOS UTType), which differ per
 * platform and can disagree with what was recorded or picked — the server
 * picks a decoder from that Content-Type.
 */
export function namedFilePart(source: PartBytesSource, part: LocalFilePart): Blob {
  const named = {
    name: part.name,
    type: part.type,
    bytes: () => source.bytes(),
  };
  // Not a real Blob: Expo fetch serializes it through `bytes()` (see header).
  // The cast keeps FormData.append's DOM signature at the call sites.
  return named as unknown as Blob;
}

/**
 * Turns a local file URI into a FormData-compatible part for Expo fetch.
 * Falls back to a tiny Blob in non-native environments so unit tests can
 * still exercise the upload API without the filesystem module.
 */
export function localFilePart(part: LocalFilePart): Blob {
  const FileClass = loadFileSystem()?.File;
  if (FileClass) {
    return namedFilePart(new FileClass(part.uri), part);
  }
  return new Blob([], { type: part.type });
}

/** Native upload avoids materializing the entire file in Expo fetch's JS FormData encoder. */
export function streamFilePart(part: LocalFilePart): MultipartUpload | Blob {
  const fs = loadFileSystem();
  if (!fs?.File || typeof fs.File.prototype.upload !== 'function') {
    return localFilePart(part);
  }
  return async (url, headers, signal) => {
    const result = await new fs.File(part.uri).upload(url, {
      uploadType: fs.UploadType.MULTIPART,
      fieldName: 'file',
      mimeType: part.type,
      parameters: { filename: part.name },
      headers,
      signal,
    });
    return new Response(result.body || null, { status: result.status, headers: result.headers });
  };
}
