import { localFilePart, namedFilePart } from '@/platform/multipart';

describe('localFilePart', () => {
  it('returns a FormData-compatible file part (Blob or bytes())', () => {
    const part = localFilePart({
      uri: 'file:///tmp/photo.jpg',
      name: 'photo.jpg',
      type: 'image/jpeg',
    });
    // Expo File implements Blob in the app; Jest may see a different prototype.
    const ok =
      part instanceof Blob || (typeof part === 'object' && part !== null && 'bytes' in part);
    expect(ok).toBe(true);
    const form = new FormData();
    expect(() => form.append('file', part)).not.toThrow();
  });
});

describe('namedFilePart', () => {
  it('carries the caller filename and MIME type, not the source file’s own', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const source = {
      name: 'stream-1234.wav',
      type: 'audio/x-wav',
      bytes: jest.fn(() => Promise.resolve(bytes)),
    };
    const part = namedFilePart(source, {
      uri: 'file:///cache/stream-1234.wav',
      name: 'recording.wav',
      type: 'audio/wav',
    }) as unknown as { name: string; type: string; bytes: () => Promise<Uint8Array> };

    expect(part.name).toBe('recording.wav');
    expect(part.type).toBe('audio/wav');
    expect(source.bytes).not.toHaveBeenCalled();
    await expect(part.bytes()).resolves.toBe(bytes);
    expect(source.bytes).toHaveBeenCalledTimes(1);
  });
});
