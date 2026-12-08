import { SseParser } from '../sse';

describe('SseParser', () => {
  it('emits each event once its blank line arrives', () => {
    const parser = new SseParser();
    expect(parser.push('event: chunk\ndata: {"type":"token"}\n')).toEqual([]);
    expect(parser.push('\n')).toEqual(['{"type":"token"}']);
  });

  it('reassembles events split at arbitrary points', () => {
    const wire = 'event: chunk\ndata: {"a":1}\n\nevent: chunk\ndata: {"b":2}\n\n';
    const parser = new SseParser();
    const out: string[] = [];
    for (const char of wire) {
      out.push(...parser.push(char));
    }
    expect(out).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('accepts CRLF framing, including a CRLF split across chunks', () => {
    const parser = new SseParser();
    expect(parser.push('data: x\r')).toEqual([]);
    expect(parser.push('\n\r')).toEqual([]);
    expect(parser.push('\ndata: y\r\n\r\n')).toEqual(['x', 'y']);
  });

  it('joins multi-line data and skips comments', () => {
    const parser = new SseParser();
    expect(parser.push(': keep-alive\n\ndata: line 1\ndata: line 2\n\n')).toEqual([
      'line 1\nline 2',
    ]);
  });

  it('flushes a last event without its blank line at the end of the stream', () => {
    const parser = new SseParser();
    expect(parser.push('data: {"type":"done"}')).toEqual([]);
    expect(parser.end()).toEqual(['{"type":"done"}']);
  });
});
