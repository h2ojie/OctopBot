import { requireOptionalNativeModule } from 'expo-modules-core';
import * as Print from 'expo-print';

import { ExportError } from '../local-file';
import {
  canExportPdf,
  cleanupAllPdfExports,
  cleanupExpiredPdfExports,
  renderHtmlToPdf,
} from '../pdf-export';

const mockFiles = new Map<string, { exists: boolean; size: number; mtime?: number }>();
const mockDirs = new Map<string, { exists: boolean; entries: string[] }>();

jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: jest.fn(),
}));

jest.mock('expo-print', () => ({
  printToFileAsync: jest.fn(),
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
      return mockFiles.get(this.uri)?.exists ?? false;
    }
    get size() {
      return mockFiles.get(this.uri)?.size ?? 0;
    }
    get modificationTime() {
      return mockFiles.get(this.uri)?.mtime ?? null;
    }
    get parentDirectory() {
      const idx = this.uri.lastIndexOf('/');
      return new MockDirectory(idx > 0 ? this.uri.slice(0, idx) : this.uri);
    }
    async move(target: MockFile) {
      const entry = mockFiles.get(this.uri);
      if (!entry) throw new Error('missing source');
      mockFiles.delete(this.uri);
      mockFiles.set(target.uri, { ...entry });
    }
    delete() {
      mockFiles.delete(this.uri);
    }
  }

  class MockDirectory {
    uri: string;
    name: string;
    constructor(...parts: (string | { uri: string })[]) {
      const joined = joinMockUri(parts);
      this.uri = joined;
      this.name = joined.split('/').pop() ?? '';
    }
    get exists() {
      return mockDirs.get(this.uri)?.exists ?? false;
    }
    create() {
      mockDirs.set(this.uri, { exists: true, entries: [] });
    }
    list() {
      const entries = mockDirs.get(this.uri)?.entries ?? [];
      return entries.map(name => new MockDirectory(this.uri, name));
    }
    delete() {
      mockDirs.delete(this.uri);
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
const printMock = Print as jest.Mocked<typeof Print>;

describe('pdf-export', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockFiles.clear();
    mockDirs.clear();
    native.mockImplementation(name => (name === 'ExpoPrint' || name === 'FileSystem' ? {} : null));
  });

  it('reports availability based on ExpoPrint and FileSystem native modules', () => {
    expect(canExportPdf()).toBe(true);
    native.mockImplementation(name => (name === 'FileSystem' ? {} : null));
    expect(canExportPdf()).toBe(false);
  });

  it('fails closed when ExpoPrint is not linked', async () => {
    native.mockImplementation(name => (name === 'FileSystem' ? {} : null));
    await expect(
      renderHtmlToPdf({ html: '<html></html>', fileName: 'report.pdf' }),
    ).rejects.toMatchObject({ reason: 'unavailable' });
  });

  it('renders HTML to A4 PDF and moves it to a named pdf-exports path', async () => {
    printMock.printToFileAsync.mockImplementation(async () => {
      const uri = 'file:///cache/Print/tmp-uuid.pdf';
      mockFiles.set(uri, { exists: true, size: 4096 });
      return { uri, numberOfPages: 1 };
    });

    const result = await renderHtmlToPdf({
      html: '<!DOCTYPE html><html></html>',
      fileName: '报告-Octop-Report-20261214-1706.pdf',
    });

    expect(printMock.printToFileAsync).toHaveBeenCalledWith(
      expect.objectContaining({ width: 595, height: 842, base64: false }),
    );
    expect(result.mimeType).toBe('application/pdf');
    expect(result.fileName).toBe('报告-Octop-Report-20261214-1706.pdf');
    expect(result.size).toBe(4096);
    expect(result.uri).toContain('/pdf-exports/');
    expect(mockFiles.has('file:///cache/Print/tmp-uuid.pdf')).toBe(false);
  });

  it('rejects empty rendered PDF files and deletes temp output when shouldKeep turns false', async () => {
    printMock.printToFileAsync.mockImplementation(async () => {
      const uri = 'file:///cache/Print/empty.pdf';
      mockFiles.set(uri, { exists: true, size: 0 });
      return { uri, numberOfPages: 0 };
    });

    await expect(
      renderHtmlToPdf({ html: '<html></html>', fileName: 'empty.pdf' }),
    ).rejects.toMatchObject({ reason: 'render' });
    expect(mockFiles.has('file:///cache/Print/empty.pdf')).toBe(false);

    printMock.printToFileAsync.mockImplementation(async () => {
      const uri = 'file:///cache/Print/stale.pdf';
      mockFiles.set(uri, { exists: true, size: 2048 });
      return { uri, numberOfPages: 1 };
    });

    await expect(
      renderHtmlToPdf({
        html: '<html></html>',
        fileName: 'stale.pdf',
        shouldKeep: () => false,
      }),
    ).rejects.toMatchObject({ reason: 'render' });
    expect(mockFiles.has('file:///cache/Print/stale.pdf')).toBe(false);
  });

  it('cleans up late native results after timeout', async () => {
    jest.useFakeTimers();
    let resolvePrint!: (value: { uri: string; numberOfPages: number }) => void;
    printMock.printToFileAsync.mockImplementation(
      () =>
        new Promise(resolve => {
          resolvePrint = resolve;
        }),
    );

    const promise = renderHtmlToPdf({
      html: '<html></html>',
      fileName: 'slow.pdf',
      timeoutMs: 100,
    });
    const assertion = expect(promise).rejects.toBeInstanceOf(ExportError);
    await jest.advanceTimersByTimeAsync(110);
    await assertion;

    const lateUri = 'file:///cache/Print/late.pdf';
    mockFiles.set(lateUri, { exists: true, size: 1200 });
    resolvePrint({ uri: lateUri, numberOfPages: 1 });
    await Promise.resolve();
    await Promise.resolve();
    expect(mockFiles.has(lateUri)).toBe(false);
    jest.useRealTimers();
  });

  it('sweeps expired pdf-exports directories and deletes all on explicit logout cleanup', () => {
    const now = Date.now();
    const expiredName = `${now - 2 * 60 * 60 * 1000}-old`;
    const freshName = `${now - 60 * 1000}-new`;
    mockDirs.set('file:///cache/pdf-exports', {
      exists: true,
      entries: [expiredName, freshName],
    });
    mockDirs.set(`file:///cache/pdf-exports/${expiredName}`, { exists: true, entries: [] });
    mockDirs.set(`file:///cache/pdf-exports/${freshName}`, { exists: true, entries: [] });
    mockDirs.set('file:///cache/save-staging', { exists: true, entries: [] });

    cleanupExpiredPdfExports(60 * 60 * 1000);
    expect(mockDirs.has(`file:///cache/pdf-exports/${expiredName}`)).toBe(false);
    expect(mockDirs.has(`file:///cache/pdf-exports/${freshName}`)).toBe(true);

    cleanupAllPdfExports();
    expect(mockDirs.has('file:///cache/pdf-exports')).toBe(false);
    expect(mockDirs.has('file:///cache/save-staging')).toBe(false);
  });
});
