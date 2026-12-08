/**
 * How long a streaming reply may go without a new token before the screen
 * shows that work is still going on (a tool run, a long think). Shorter reads
 * as flicker between token bursts; longer leaves a static answer that looks
 * frozen.
 */
export const STREAM_STALL_MS = 1_500;

/** True while a reply streams but no token has arrived for `thresholdMs`. */
export function streamStalled(
  streaming: boolean,
  lastTokenAt: number,
  now: number,
  thresholdMs: number = STREAM_STALL_MS,
): boolean {
  return streaming && now - lastTokenAt >= thresholdMs;
}
