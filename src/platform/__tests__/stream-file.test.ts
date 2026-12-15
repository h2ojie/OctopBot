import { streamFilePart } from '../multipart';

const mockUpload = jest.fn();

jest.mock('expo-file-system', () => ({
  File: class {
    readonly uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    upload(url: string, options: unknown) {
      return mockUpload(this.uri, url, options);
    }
    bytes() {
      throw new Error('must not buffer the file');
    }
  },
  UploadType: { MULTIPART: 1 },
}));

it('streams the cached file with the picked filename, MIME and cancellation signal', async () => {
  const part = streamFilePart({ uri: 'file:///cache/id', name: '原片.mp4', type: 'video/mp4' });
  if (typeof part !== 'function') throw new Error('native upload expected');
  const headers = { Authorization: 'Bearer test' };
  const { signal } = new AbortController();
  mockUpload.mockResolvedValue({ status: 200, body: '{"ok":true}', headers: { 'X-Test': 'yes' } });
  const response = await part('https://example.com/upload', headers, signal);
  expect(mockUpload).toHaveBeenCalledWith('file:///cache/id', 'https://example.com/upload', {
    uploadType: 1,
    fieldName: 'file',
    parameters: { filename: '原片.mp4' },
    mimeType: 'video/mp4',
    headers,
    signal,
  });
  expect(response.headers.get('X-Test')).toBe('yes');
  await expect(response.json()).resolves.toEqual({ ok: true });
});
