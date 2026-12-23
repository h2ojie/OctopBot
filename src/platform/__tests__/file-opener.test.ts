import { requireOptionalNativeModule } from 'expo-modules-core';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';

import {
  FileOpenError,
  MAX_DOWNLOAD_BYTES,
  fetchToCache,
  openFile,
  shareFile,
  type FileSource,
} from '../file-opener';

const mockFiles = new Map<string, { exists: boolean; size: number }>();
const mockDownloadAsync = jest.fn();
const mockCanPreview = jest.fn();
const mockPreview = jest.fn();

jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(),
  shareAsync: jest.fn(),
}));

jest.mock('expo-file-system', () => {
  const joinMockUri = (parts: (string | { uri: string })[]) =>
    parts
      .map(part => (typeof part === 'string' ? part : part.uri))
      .join('/')
      .replace(
        /(^file:\/\/\/)|([^:])\/+/g,
        (_, root: string | undefined, keep: string | undefined) => (root ? root : `${keep ?? ''}/`),
      );

  class MockFile {
    static downloadFileAsync = mockDownloadAsync;
    uri: string;
    name: string;
    constructor(...parts: (string | { uri: string })[]) {
      const joined = joinMockUri(parts);
      this.uri = joined;
      this.name = joined.split('/').pop() ?? '';
    }
    get exists() {
      return mockFiles.get(this.uri)?.exists ?? false;
    }
    get size() {
      return mockFiles.get(this.uri)?.size ?? 0;
    }
    async write(data: string) {
      mockFiles.set(this.uri, { exists: true, size: data.length });
    }
    async move(target: MockFile) {
      const entry = mockFiles.get(this.uri);
      if (!entry) throw new Error('missing');
      mockFiles.delete(this.uri);
      mockFiles.set(target.uri, { ...entry });
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    async canPreview() {
      return mockCanPreview();
    }
    async preview(options: unknown) {
      return mockPreview(options);
    }
  }

  class MockDirectory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = joinMockUri(parts);
    }
    create() {}
  }

  return {
    Paths: { cache: 'file:///cache' },
    File: MockFile,
    Directory: MockDirectory,
  };
});

const native = requireOptionalNativeModule as jest.MockedFunction<
  typeof requireOptionalNativeModule
>;
const sharingMock = Sharing as jest.Mocked<typeof Sharing>;

describe('file-opener', () => {
  const source: FileSource = {
    url: 'https://example.test/api/agents/main/workspace/download?path=plan.pdf',
    headers: { Authorization: 'Bearer token' },
    cacheKey: 'scope-1',
    fileName: 'plan.pdf',
    mimeType: 'application/pdf',
  };

  beforeEach(() => {
    jest.resetAllMocks();
    mockFiles.clear();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    native.mockImplementation(name =>
      name === 'FileSystem' || name === 'ExpoSharing' ? {} : null,
    );
  });

  it('deduplicates concurrent downloads for the same file', async () => {
    let releaseDownload!: () => void;
    mockDownloadAsync.mockImplementation(
      (_url: string, partial: { uri: string }) =>
        new Promise<void>(resolve => {
          releaseDownload = () => {
            mockFiles.set(partial.uri, { exists: true, size: 2048 });
            resolve();
          };
        }),
    );

    const first = fetchToCache(source);
    const second = fetchToCache(source);
    await Promise.resolve();
    releaseDownload();

    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual(b);
    expect(mockDownloadAsync).toHaveBeenCalledTimes(1);
  });

  it('rejects oversized cached files, oversized base64 payloads, and oversized streams early', async () => {
    mockFiles.set('file:///cache/chat-files/scope-1/plan.pdf', {
      exists: true,
      size: MAX_DOWNLOAD_BYTES + 1,
    });
    await expect(fetchToCache(source)).rejects.toMatchObject({ reason: 'too-large' });

    mockFiles.clear();
    const oversizedBase64 = 'A'.repeat(Math.ceil(((MAX_DOWNLOAD_BYTES + 1024) * 4) / 3));
    await expect(
      fetchToCache({
        data: oversizedBase64,
        cacheKey: 'scope-b64',
        fileName: 'big.pdf',
      }),
    ).rejects.toMatchObject({ reason: 'too-large' });
    expect(mockDownloadAsync).not.toHaveBeenCalled();

    mockDownloadAsync.mockImplementation(
      async (
        _url: string,
        _partial: unknown,
        opts: {
          signal?: AbortSignal;
          onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void;
        },
      ) => {
        opts.onProgress?.({ bytesWritten: 1024, totalBytes: MAX_DOWNLOAD_BYTES + 1 });
        expect(opts.signal?.aborted).toBe(true);
        throw new Error('Aborted');
      },
    );
    await expect(fetchToCache(source)).rejects.toMatchObject({ reason: 'too-large' });
  });

  it('shares via expo-sharing without requiring canPreview on Android', async () => {
    mockFiles.set('file:///cache/chat-files/scope-1/plan.pdf', { exists: true, size: 512 });
    mockCanPreview.mockResolvedValue(false);
    sharingMock.isAvailableAsync.mockResolvedValue(true);
    sharingMock.shareAsync.mockResolvedValue(undefined);

    await expect(shareFile(source)).resolves.toBe('done');
    expect(mockCanPreview).not.toHaveBeenCalled();
    expect(sharingMock.shareAsync).toHaveBeenCalledWith(
      'file:///cache/chat-files/scope-1/plan.pdf',
      expect.objectContaining({ mimeType: 'application/pdf' }),
    );
  });

  it('maps Android preview() failure even when canPreview returns true to no-app', async () => {
    mockFiles.set('file:///cache/chat-files/scope-1/plan.pdf', { exists: true, size: 512 });
    mockCanPreview.mockResolvedValue(true);
    mockPreview.mockRejectedValue(new Error('ActivityNotFoundException'));

    await expect(openFile(source)).rejects.toMatchObject({
      reason: 'no-app',
    } satisfies Partial<FileOpenError>);
  });

  it('throws no-app on Android openFile when no viewer can preview', async () => {
    mockFiles.set('file:///cache/chat-files/scope-1/plan.pdf', { exists: true, size: 512 });
    mockCanPreview.mockResolvedValue(false);

    await expect(openFile(source)).rejects.toMatchObject({
      reason: 'no-app',
    } satisfies Partial<FileOpenError>);
  });

  it('skips iOS fallback Share.share if task becomes inactive while previewing', async () => {
    const shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({
      action: Share.sharedAction,
      activityType: undefined,
    });
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    mockFiles.set('file:///cache/chat-files/scope-1/plan.pdf', { exists: true, size: 512 });
    mockCanPreview.mockResolvedValue(true);

    let alive = true;
    mockPreview.mockImplementation(async () => {
      alive = false;
      throw new Error('Quick Look dismissed/failed');
    });

    await expect(openFile(source, { shouldContinue: () => alive })).resolves.toBeUndefined();
    expect(shareSpy).not.toHaveBeenCalled();
    shareSpy.mockRestore();
  });
});
