/**
 * Incremental `text/event-stream` parser: feed it text as it arrives and it
 * returns the `data` payload of every event completed so far. Accepts LF,
 * CRLF and CR line endings, multi-line `data` fields and `:` comments
 * (keep-alives). Other fields (`event`, `id`, `retry`) are ignored.
 */
export class SseParser {
  private buffer = '';
  private data: string[] = [];

  push(text: string): string[] {
    this.buffer += text;
    const out: string[] = [];
    for (;;) {
      const match = /\r\n|\r|\n/.exec(this.buffer);
      if (!match) {
        break;
      }
      if (match[0] === '\r' && match.index === this.buffer.length - 1) {
        // May be the first half of a CRLF split across chunks.
        break;
      }
      const line = this.buffer.slice(0, match.index);
      this.buffer = this.buffer.slice(match.index + match[0].length);
      this.line(line, out);
    }
    return out;
  }

  /** End of stream: a last event without its blank line still counts. */
  end(): string[] {
    const out: string[] = [];
    if (this.buffer) {
      this.line(this.buffer.replace(/\r$/, ''), out);
      this.buffer = '';
    }
    this.dispatch(out);
    return out;
  }

  private line(line: string, out: string[]): void {
    if (line === '') {
      this.dispatch(out);
      return;
    }
    if (line.startsWith(':')) {
      return;
    }
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1);
    }
    if (field === 'data') {
      this.data.push(value);
    }
  }

  private dispatch(out: string[]): void {
    if (this.data.length > 0) {
      out.push(this.data.join('\n'));
      this.data = [];
    }
  }
}
