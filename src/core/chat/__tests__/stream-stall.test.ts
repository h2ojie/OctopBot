import { STREAM_STALL_MS, streamStalled } from '../stream-stall';

describe('streamStalled', () => {
  it('is false while tokens keep arriving', () => {
    expect(streamStalled(true, 10_000, 10_000 + STREAM_STALL_MS - 1)).toBe(false);
  });

  it('turns true once the gap reaches the threshold', () => {
    expect(streamStalled(true, 10_000, 10_000 + STREAM_STALL_MS)).toBe(true);
  });

  it('is never true when nothing streams', () => {
    expect(streamStalled(false, 0, 60_000)).toBe(false);
  });

  it('honours a custom threshold', () => {
    expect(streamStalled(true, 0, 400, 500)).toBe(false);
    expect(streamStalled(true, 0, 500, 500)).toBe(true);
  });
});
