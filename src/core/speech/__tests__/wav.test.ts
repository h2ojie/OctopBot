import { finalizeWavHeader } from '../wav';

function header(riffSize: number, dataSize: number, extraChunk?: Uint8Array): Uint8Array {
  const parts: number[] = [];
  const ascii = (text: string) => parts.push(...Array.from(text, c => c.charCodeAt(0)));
  const u32 = (value: number) =>
    parts.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
  ascii('RIFF');
  u32(riffSize);
  ascii('WAVE');
  ascii('fmt ');
  u32(16);
  parts.push(...new Array<number>(16).fill(1));
  if (extraChunk) {
    ascii('LIST');
    u32(extraChunk.length);
    parts.push(...extraChunk);
    if (extraChunk.length % 2 === 1) {
      parts.push(0);
    }
  }
  ascii('data');
  u32(dataSize);
  return Uint8Array.from(parts);
}

function readU32(bytes: Uint8Array, at: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset).getUint32(at, true);
}

describe('finalizeWavHeader', () => {
  it('replaces the streaming sentinel with the real sizes', () => {
    const head = header(0xffffffff, 0xffffffff);
    const pcm = new Uint8Array(100).fill(7);
    const bytes = new Uint8Array(head.length + pcm.length);
    bytes.set(head);
    bytes.set(pcm, head.length);

    const fixed = finalizeWavHeader(bytes);
    expect(readU32(fixed, 4)).toBe(bytes.length - 8);
    expect(readU32(fixed, 40)).toBe(100);
    // The input is not mutated.
    expect(readU32(bytes, 40)).toBe(0xffffffff);
  });

  it('finds the data chunk after other chunks, honouring pad bytes', () => {
    const head = header(0xffffffff, 0xffffffff, new Uint8Array(3));
    const bytes = new Uint8Array(head.length + 10);
    bytes.set(head);
    const fixed = finalizeWavHeader(bytes);
    const dataAt = head.length - 8;
    expect(String.fromCharCode(...fixed.slice(dataAt, dataAt + 4))).toBe('data');
    expect(readU32(fixed, dataAt + 4)).toBe(10);
  });

  it('returns non-WAV bytes unchanged', () => {
    const mp3 = Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
    expect(finalizeWavHeader(mp3)).toBe(mp3);
    const tiny = Uint8Array.from([1, 2]);
    expect(finalizeWavHeader(tiny)).toBe(tiny);
  });
});
