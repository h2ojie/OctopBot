import { speakChunks, type PlayingClip } from '../speak-queue';

interface FakeClip extends PlayingClip {
  audio: string;
  end: (result?: 'finished' | 'interrupted') => void;
  fail: (error: Error) => void;
  stopped: boolean;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function harness() {
  const log: string[] = [];
  const clips: FakeClip[] = [];
  const syntheses = new Map<string, ReturnType<typeof deferred<string>>>();
  const signals = new Map<string, AbortSignal>();
  const onPlaying = jest.fn();

  const deps = {
    synthesize: (chunk: string, signal: AbortSignal) => {
      log.push(`synth:${chunk}`);
      const pending = deferred<string>();
      syntheses.set(chunk, pending);
      signals.set(chunk, signal);
      return pending.promise;
    },
    play: (audio: string) => {
      log.push(`play:${audio}`);
      const ended = deferred<'finished' | 'interrupted'>();
      const clip: FakeClip = {
        audio,
        ended: ended.promise,
        stopped: false,
        stop: () => {
          clip.stopped = true;
        },
        end: (result = 'finished') => ended.resolve(result),
        fail: error => ended.reject(error),
      };
      clips.push(clip);
      return Promise.resolve(clip);
    },
    onPlaying,
  };
  return { deps, log, clips, syntheses, signals, onPlaying };
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('speakChunks', () => {
  it('plays chunks in order and prefetches the next one while playing', async () => {
    const h = harness();
    const controller = new AbortController();
    const done = speakChunks(['a', 'b', 'c'], h.deps, controller.signal);

    h.syntheses.get('a')?.resolve('A');
    await flush();
    expect(h.log).toEqual(['synth:a', 'synth:b', 'play:A']);
    expect(h.onPlaying).toHaveBeenCalledTimes(1);

    h.syntheses.get('b')?.resolve('B');
    await flush();
    // B is ready but A is still playing.
    expect(h.log).not.toContain('play:B');
    h.clips[0].end();
    await flush();
    expect(h.log).toEqual(['synth:a', 'synth:b', 'play:A', 'synth:c', 'play:B']);

    h.syntheses.get('c')?.resolve('C');
    h.clips[1].end();
    await flush();
    h.clips[2].end();
    await expect(done).resolves.toBe('finished');
    expect(h.onPlaying).toHaveBeenCalledTimes(1);
    expect(h.clips.every(clip => clip.stopped)).toBe(true);
  });

  it('stops the playing clip and cancels prefetch when aborted', async () => {
    const h = harness();
    const controller = new AbortController();
    const done = speakChunks(['a', 'b'], h.deps, controller.signal);
    h.syntheses.get('a')?.resolve('A');
    await flush();

    controller.abort();
    await expect(done).resolves.toBe('stopped');
    expect(h.clips[0].stopped).toBe(true);
    expect(h.signals.get('b')?.aborted).toBe(true);
  });

  it('resolves stopped while still synthesizing the first chunk', async () => {
    const h = harness();
    const controller = new AbortController();
    const done = speakChunks(['a'], h.deps, controller.signal);
    controller.abort();
    await expect(done).resolves.toBe('stopped');
    expect(h.signals.get('a')?.aborted).toBe(true);
    // A late synthesis result is never played.
    h.syntheses.get('a')?.resolve('A');
    await flush();
    expect(h.clips).toHaveLength(0);
  });

  it('silences a player that comes up after the stop', async () => {
    const h = harness();
    const late = deferred<PlayingClip>();
    const lateClip = { ended: new Promise<'finished'>(() => undefined), stop: jest.fn() };
    const controller = new AbortController();
    const done = speakChunks(['a'], { ...h.deps, play: () => late.promise }, controller.signal);
    h.syntheses.get('a')?.resolve('A');
    await flush();
    controller.abort();
    await expect(done).resolves.toBe('stopped');
    late.resolve(lateClip);
    await flush();
    expect(lateClip.stop).toHaveBeenCalled();
  });

  it('ends early when the system interrupts a clip', async () => {
    const h = harness();
    const done = speakChunks(['a', 'b'], h.deps, new AbortController().signal);
    h.syntheses.get('a')?.resolve('A');
    await flush();
    h.clips[0].end('interrupted');
    await expect(done).resolves.toBe('interrupted');
    expect(h.signals.get('b')?.aborted).toBe(true);
  });

  it('rejects with a synthesis failure', async () => {
    const h = harness();
    const done = speakChunks(['a', 'b'], h.deps, new AbortController().signal);
    h.syntheses.get('a')?.resolve('A');
    await flush();
    h.syntheses.get('b')?.reject(new Error('tts down'));
    h.clips[0].end();
    await expect(done).rejects.toThrow('tts down');
  });

  it('rejects with a playback failure', async () => {
    const h = harness();
    const done = speakChunks(['a'], h.deps, new AbortController().signal);
    h.syntheses.get('a')?.resolve('A');
    await flush();
    h.clips[0].fail(new Error('decode'));
    await expect(done).rejects.toThrow('decode');
    expect(h.clips[0].stopped).toBe(true);
  });

  it('finishes at once with nothing to say, and never starts when already aborted', async () => {
    const h = harness();
    await expect(speakChunks([], h.deps, new AbortController().signal)).resolves.toBe('finished');
    const controller = new AbortController();
    controller.abort();
    await expect(speakChunks(['a'], h.deps, controller.signal)).resolves.toBe('stopped');
    expect(h.log).toEqual([]);
  });
});
