/**
 * Plays a reply chunk by chunk. Pure TypeScript: synthesis and playback are
 * injected, so the sequencing (prefetch, stop, interruption) is testable
 * without audio hardware.
 *
 * While one chunk plays the next is already being synthesized, so a long
 * reply reads with short gaps instead of waiting for the whole text.
 */

/** A clip that is playing. */
export interface PlayingClip {
  /** Settles when the clip ends by itself, or when the system took the audio away. */
  ended: Promise<'finished' | 'interrupted'>;
  /** Stops playback and releases the clip. Safe to call more than once. */
  stop: () => void;
}

export interface SpeakQueueDeps<A> {
  synthesize: (chunk: string, signal: AbortSignal) => Promise<A>;
  play: (audio: A) => Promise<PlayingClip>;
  /** Fired once, when the first clip starts playing. */
  onPlaying?: () => void;
}

export type SpeakOutcome = 'finished' | 'interrupted' | 'stopped';

/**
 * Speaks `chunks` in order. Resolves `stopped` when `signal` aborts,
 * `interrupted` when the system ends a clip early, `finished` otherwise;
 * rejects with the first synthesis or playback failure.
 */
export async function speakChunks<A>(
  chunks: readonly string[],
  deps: SpeakQueueDeps<A>,
  signal: AbortSignal,
): Promise<SpeakOutcome> {
  if (signal.aborted) {
    return 'stopped';
  }
  // Cancels in-flight synthesis however the queue ends.
  const requests = new AbortController();
  const stopped = new Promise<'stopped'>(resolve => {
    signal.addEventListener('abort', () => resolve('stopped'), { once: true });
  });
  const request = (chunk: string): Promise<A> => {
    const pending = deps.synthesize(chunk, requests.signal);
    // Observed later (or never, after a stop) — never an unhandled rejection.
    pending.catch(() => undefined);
    return pending;
  };

  try {
    let pending = chunks.length > 0 ? request(chunks[0]) : null;
    for (let index = 0; pending !== null; index += 1) {
      const audio = await Promise.race([pending, stopped]);
      if (signal.aborted) {
        return 'stopped';
      }
      pending = index + 1 < chunks.length ? request(chunks[index + 1]) : null;

      const starting = deps.play(audio as A);
      const clip = await Promise.race([starting, stopped]);
      if (clip === 'stopped') {
        // The player may still come up after the stop: silence it then.
        starting.then(
          late => late.stop(),
          () => undefined,
        );
        return 'stopped';
      }
      if (signal.aborted) {
        clip.stop();
        return 'stopped';
      }
      if (index === 0) {
        deps.onPlaying?.();
      }
      const ended = await Promise.race([clip.ended, stopped]).finally(() => clip.stop());
      if (ended !== 'finished') {
        return ended;
      }
    }
    return 'finished';
  } finally {
    requests.abort();
  }
}
