/**
 * WAV header repair for streamed TTS audio. Pure TypeScript.
 *
 * A server that streams WAV cannot know the length up front, so it writes a
 * maximum-size sentinel into the RIFF and `data` chunk sizes. Once the whole
 * body is on the device the real sizes are known; writing them back keeps
 * file-based players from reading past the end or reporting a bogus length.
 * Anything that is not a RIFF/WAVE file is returned unchanged.
 */
export function finalizeWavHeader(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 12 || ascii(bytes, 0) !== 'RIFF' || ascii(bytes, 8) !== 'WAVE') {
    return bytes;
  }
  const out = bytes.slice();
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(4, out.length - 8, true);

  let offset = 12;
  while (offset + 8 <= out.length) {
    const id = ascii(out, offset);
    const size = view.getUint32(offset + 4, true);
    if (id === 'data') {
      view.setUint32(offset + 4, out.length - offset - 8, true);
      break;
    }
    // Chunks are word-aligned: an odd size carries one pad byte.
    offset += 8 + size + (size % 2);
  }
  return out;
}

function ascii(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
}
