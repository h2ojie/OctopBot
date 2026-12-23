import { requireOptionalNativeModule } from 'expo-modules-core';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';

import {
  canSaveFileToDirectory,
  canShareFile,
  saveLocalFileToDirectory,
  shareLocalFile,
} from '../file-actions';

const mockCopy = jest.fn();
const mockPickedList = jest.fn();
const mockPickDirectoryAsync = jest.fn();
const mockSourceExists = { value: true };
const mockDirCreate = jest.fn();
const mockDirDelete = jest.fn();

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
    uri: string;
    name: string;
    constructor(...parts: (string | { uri: string })[]) {
      const joined = joinMockUri(parts);
      this.uri = joined;
      this.name = joined.split('/').pop() ?? '';
    }
    get exists() {
      return mockSourceExists.value;
    }
    async copy(dest: MockFile | MockDirectory, options?: { overwrite?: boolean }) {
      await mockCopy(this.uri, dest.uri, options);
    }
  }

  class MockDirectory {
    uri: string;
    name: string;
    static pickDirectoryAsync = mockPickDirectoryAsync;
    constructor(...parts: (string | { uri: string })[]) {
      const joined = joinMockUri(parts);
      this.uri = joined;
      this.name = joined.split('/').pop() ?? '';
    }
    get exists() {
      return true;
    }
    list() {
      return mockPickedList();
    }
    create() {
      mockDirCreate();
    }
    delete() {
      mockDirDelete();
    }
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

describe('file-actions', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    jest.resetAllMocks();
    mockSourceExists.value = true;
    mockPickedList.mockReturnValue([]);
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    native.mockImplementation(name =>
      name === 'ExpoSharing' || name === 'FileSystem' ? {} : null,
    );
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
  });

  it('probes share and directory-save capabilities cleanly', () => {
    expect(canShareFile()).toBe(true);
    expect(canSaveFileToDirectory()).toBe(true);

    native.mockReturnValue(null);
    expect(canShareFile()).toBe(false);
    expect(canSaveFileToDirectory()).toBe(false);

    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    expect(canShareFile()).toBe(true);
  });

  it('shares a PDF via expo-sharing with mimeType on Android and avoids iOS double extension on .PDF', async () => {
    sharingMock.isAvailableAsync.mockResolvedValue(true);
    sharingMock.shareAsync.mockResolvedValue(undefined);

    await expect(
      shareLocalFile({
        uri: 'file:///cache/pdf-exports/1/report.pdf',
        fileName: 'report.pdf',
        mimeType: 'application/pdf',
      }),
    ).resolves.toBe('done');

    expect(sharingMock.shareAsync).toHaveBeenCalledWith(
      'file:///cache/pdf-exports/1/report.pdf',
      expect.objectContaining({
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf',
      }),
    );

    sharingMock.shareAsync.mockClear();
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    await expect(
      shareLocalFile({
        uri: 'file:///cache/chat-files/1/Report.PDF',
        fileName: 'Report.PDF',
        mimeType: 'application/pdf',
      }),
    ).resolves.toBe('done');
    expect(sharingMock.shareAsync).toHaveBeenCalledWith(
      'file:///cache/chat-files/1/Report.PDF',
      {},
    );
  });

  it('falls back to Share.share on iOS when ExpoSharing is missing', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    native.mockImplementation(name => (name === 'FileSystem' ? {} : null));
    const shareSpy = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: Share.sharedAction, activityType: undefined });

    await expect(
      shareLocalFile({
        uri: 'file:///cache/report.pdf',
        fileName: 'report.pdf',
        mimeType: 'application/pdf',
      }),
    ).resolves.toBe('done');
    expect(shareSpy).toHaveBeenCalledWith({ url: 'file:///cache/report.pdf' });
    shareSpy.mockRestore();
  });

  it('returns cancelled when user cancels SAF directory picker or caller becomes inactive', async () => {
    mockPickDirectoryAsync.mockRejectedValue(new Error('Picker cancelled by user'));
    await expect(
      saveLocalFileToDirectory({
        uri: 'file:///cache/report.pdf',
        fileName: 'report.pdf',
        mimeType: 'application/pdf',
      }),
    ).resolves.toBe('cancelled');
    expect(mockCopy).not.toHaveBeenCalled();

    let alive = true;
    mockPickDirectoryAsync.mockImplementation(async () => {
      alive = false;
      return { uri: 'content://tree/docs', list: () => [] };
    });
    await expect(
      saveLocalFileToDirectory(
        {
          uri: 'file:///cache/report.pdf',
          fileName: 'report.pdf',
          mimeType: 'application/pdf',
        },
        { shouldContinue: () => alive },
      ),
    ).resolves.toBe('cancelled');
    expect(mockCopy).not.toHaveBeenCalled();
  });

  it('avoids overwriting colliding files and retries only on destination-exists collisions', async () => {
    mockPickDirectoryAsync.mockResolvedValue({
      uri: 'content://tree/docs',
      list: () => [{ name: 'report.pdf' }],
    });
    mockCopy.mockResolvedValue(undefined);

    await expect(
      saveLocalFileToDirectory({
        uri: 'file:///cache/pdf-exports/1/report.pdf',
        fileName: 'report.pdf',
        mimeType: 'application/pdf',
      }),
    ).resolves.toBe('saved');

    expect(mockCopy).toHaveBeenNthCalledWith(
      1,
      'file:///cache/pdf-exports/1/report.pdf',
      expect.stringContaining('report (1).pdf'),
      { overwrite: true },
    );
    expect(mockCopy).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('report (1).pdf'),
      'content://tree/docs',
      { overwrite: false },
    );
    expect(mockDirDelete).toHaveBeenCalled();
  });

  it('stops immediately on non-collision storage errors such as ENOSPC without 5x retries', async () => {
    mockPickDirectoryAsync.mockResolvedValue({
      uri: 'content://tree/docs',
      list: () => {
        throw new Error('listing restricted');
      },
    });
    mockCopy.mockRejectedValue(new Error('ENOSPC: no space left on device'));

    await expect(
      saveLocalFileToDirectory({
        uri: 'file:///cache/pdf-exports/1/report.pdf',
        fileName: 'report.pdf',
        mimeType: 'application/pdf',
      }),
    ).rejects.toMatchObject({ reason: 'storage' });
    expect(mockCopy).toHaveBeenCalledTimes(1);
  });

  it('retries with numbered suffix when directory.list could not detect a race collision', async () => {
    mockPickDirectoryAsync.mockResolvedValue({
      uri: 'content://tree/docs',
      list: () => [],
    });
    mockCopy
      .mockRejectedValueOnce(new Error('DestinationAlreadyExistsException: target already exists'))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    await expect(
      saveLocalFileToDirectory({
        uri: 'file:///cache/pdf-exports/1/report.pdf',
        fileName: 'report.pdf',
        mimeType: 'application/pdf',
      }),
    ).resolves.toBe('saved');
    expect(mockCopy).toHaveBeenCalledTimes(3);
  });

  it('serializes concurrent modal file actions', async () => {
    const order: string[] = [];
    let releaseFirst!: () => void;
    sharingMock.isAvailableAsync.mockResolvedValue(true);
    sharingMock.shareAsync
      .mockImplementationOnce(
        () =>
          new Promise<void>(resolve => {
            order.push('first:start');
            releaseFirst = () => {
              order.push('first:end');
              resolve();
            };
          }),
      )
      .mockImplementationOnce(async () => {
        order.push('second:start');
        order.push('second:end');
      });

    const p1 = shareLocalFile({
      uri: 'file:///cache/1.pdf',
      fileName: '1.pdf',
      mimeType: 'application/pdf',
    });
    const p2 = shareLocalFile({
      uri: 'file:///cache/2.pdf',
      fileName: '2.pdf',
      mimeType: 'application/pdf',
    });

    await new Promise(resolve => setTimeout(resolve, 10));
    expect(order).toEqual(['first:start']);
    releaseFirst();
    await Promise.all([p1, p2]);
    expect(order).toEqual(['first:start', 'first:end', 'second:start', 'second:end']);
  });

  it('aborts before copying staged file to user directory if invalidated mid-stage', async () => {
    mockPickDirectoryAsync.mockResolvedValue({
      uri: 'content://tree/docs',
      list: () => [{ name: 'report.pdf' }],
    });
    let alive = true;
    mockCopy.mockImplementationOnce(async () => {
      alive = false;
    });

    await expect(
      saveLocalFileToDirectory(
        {
          uri: 'file:///cache/pdf-exports/1/report.pdf',
          fileName: 'report.pdf',
          mimeType: 'application/pdf',
        },
        { shouldContinue: () => alive },
      ),
    ).resolves.toBe('cancelled');

    expect(mockCopy).toHaveBeenCalledTimes(1);
    expect(mockDirDelete).toHaveBeenCalled();
  });
});
