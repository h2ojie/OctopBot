/**
 * Decode a UTF-8 byte buffer to a string.
 *
 * React Native's `fetch` `response.text()` can lossily decode a charset-less
 * `application/json` body on Android, turning CJK into '?'. Reading the raw
 * bytes and decoding UTF-8 here guarantees the server's text survives.
 * Pure TS (no TextDecoder dependency, which RN/Hermes lacks).
 */
export function decodeUtf8(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  const n = bytes.length;
  while (i < n) {
    const b = bytes[i++];
    let cp: number;
    if (b < 0x80) {
      cp = b;
    } else if (b < 0xe0) {
      cp = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f);
    } else if (b < 0xf0) {
      cp = ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    } else {
      cp =
        ((b & 0x07) << 18) |
        ((bytes[i++] & 0x3f) << 12) |
        ((bytes[i++] & 0x3f) << 6) |
        (bytes[i++] & 0x3f);
    }
    if (cp > 0xffff) {
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      out += String.fromCharCode(cp);
    }
  }
  return out;
}

/**
 * Incremental UTF-8 decoding for a body that arrives in chunks: a chunk may
 * end in the middle of a multi-byte character (CJK is three bytes), so the
 * incomplete tail is held back until the next chunk completes it.
 */
export class Utf8StreamDecoder {
  private pending = new Uint8Array(0);

  /** Decodes `chunk`; `final` flushes whatever is still held back. */
  decode(chunk: Uint8Array, final = false): string {
    let bytes = chunk;
    if (this.pending.length > 0) {
      bytes = new Uint8Array(this.pending.length + chunk.length);
      bytes.set(this.pending);
      bytes.set(chunk, this.pending.length);
    }
    const cut = final ? bytes.length : completeLength(bytes);
    this.pending = bytes.slice(cut);
    return decodeUtf8(bytes.subarray(0, cut));
  }
}

/** Length of the prefix of `bytes` that ends on a whole character. */
function completeLength(bytes: Uint8Array): number {
  const n = bytes.length;
  for (let back = 1; back <= Math.min(3, n); back += 1) {
    const b = bytes[n - back];
    if ((b & 0xc0) === 0x80) {
      // Continuation byte — keep looking for the lead byte.
      continue;
    }
    const need = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
    return need > back ? n - back : n;
  }
  return n;
}
