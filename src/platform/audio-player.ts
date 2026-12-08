/**
 * Plays synthesized speech (read aloud). The ONLY place expo-audio playback
 * APIs are imported (AGENTS.md wrapper hygiene); recording stays in
 * `audio-recorder.ts`.
 *
 * Audio arrives as bytes from `POST /api/voice/tts`, so each clip is written
 * to the cache directory and played from there. Native modules load lazily
 * so a binary without ExpoAudio reports unavailable instead of crashing.
 *
 * Silent mode: a reply is read only because the user asked for it, so it
 * plays with the ring/silent switch on, like other spoken content the user
 * starts (Speak Selection, podcasts); the switch governs incidental sounds.
 * It ducks other audio rather than stopping it, and stops when the app
 * leaves the foreground.
 */
import type { PlayingClip } from '@/core/speech/speak-queue';

type ExpoAudioModule = typeof import('expo-audio');
type FileSystemModule = typeof import('expo-file-system');
type AudioPlayerInstance = import('expo-audio').AudioPlayer;
type AudioStatus = import('expo-audio').AudioStatus;

interface Loaded {
  audio: ExpoAudioModule;
  fs: FileSystemModule;
}

let cached: Loaded | null | undefined;

function load(): Loaded | null {
  if (cached !== undefined) {
    return cached;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const audio = require('expo-audio') as ExpoAudioModule;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('expo-file-system') as FileSystemModule;
    cached = { audio, fs };
  } catch {
    cached = null;
  }
  return cached;
}

/** True when this binary can play audio files. */
export function isAudioPlayerAvailable(): boolean {
  return load() !== null;
}

/** A clip that never loaded within this long is treated as broken. */
const LOAD_TIMEOUT_MS = 15_000;
/** A pause this long without `didJustFinish` means the system took the audio. */
const INTERRUPT_SETTLE_MS = 700;

let clipSerial = 0;

function extensionFor(mimeType: string): string {
  if (/wav|wave/i.test(mimeType)) {
    return 'wav';
  }
  if (/ogg|opus/i.test(mimeType)) {
    return 'ogg';
  }
  if (/aac|mp4|m4a/i.test(mimeType)) {
    return 'm4a';
  }
  return 'mp3';
}

/**
 * Writes `bytes` to a cache file and starts playing it. Resolves once
 * playback has been requested; `ended` reports how it finished and rejects
 * when the file cannot be decoded.
 */
export async function playAudioClip(bytes: Uint8Array, mimeType: string): Promise<PlayingClip> {
  const loaded = load();
  if (!loaded) {
    throw new Error('ExpoAudio native module is not linked');
  }
  const { audio, fs } = loaded;
  await audio.setAudioModeAsync({
    playsInSilentMode: true,
    interruptionMode: 'duckOthers',
    shouldPlayInBackground: false,
    allowsRecording: false,
  });

  clipSerial += 1;
  const file = new fs.File(fs.Paths.cache, `read-aloud-${clipSerial}.${extensionFor(mimeType)}`);
  file.create({ overwrite: true });
  await file.write(bytes);

  let player: AudioPlayerInstance | null = audio.createAudioPlayer(
    { uri: file.uri },
    { updateInterval: 250 },
  );
  let settle: ((result: 'finished' | 'interrupted') => void) | null = null;
  let fail: ((error: Error) => void) | null = null;
  const ended = new Promise<'finished' | 'interrupted'>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  ended.catch(() => undefined);

  let started = false;
  let pauseTimer: ReturnType<typeof setTimeout> | null = null;
  const loadTimer = setTimeout(() => {
    finish(new Error('audio did not load'));
  }, LOAD_TIMEOUT_MS);

  const release = () => {
    clearTimeout(loadTimer);
    if (pauseTimer) {
      clearTimeout(pauseTimer);
      pauseTimer = null;
    }
    subscription.remove();
    const current = player;
    player = null;
    if (current) {
      try {
        current.pause();
      } catch {
        // already torn down
      }
      current.remove();
    }
    try {
      if (file.exists) {
        file.delete();
      }
    } catch {
      // cache cleanup is best-effort
    }
  };

  function finish(result: 'finished' | 'interrupted' | Error) {
    const resolve = settle;
    const reject = fail;
    settle = null;
    fail = null;
    release();
    if (result instanceof Error) {
      reject?.(result);
    } else {
      resolve?.(result);
    }
  }

  const subscription = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
    if (status.error) {
      finish(new Error(status.error));
      return;
    }
    if (status.didJustFinish) {
      finish('finished');
      return;
    }
    if (status.playing) {
      started = true;
      clearTimeout(loadTimer);
      if (pauseTimer) {
        clearTimeout(pauseTimer);
        pauseTimer = null;
      }
      return;
    }
    // Paused after it started, and not by us: a call, Siri, another app.
    // The final status can report `playing: false` just before
    // `didJustFinish`, so wait a moment before calling it an interruption.
    if (started && !status.isBuffering && pauseTimer === null) {
      const nearEnd = status.duration > 0 && status.currentTime >= status.duration - 0.3;
      pauseTimer = setTimeout(
        () => finish(nearEnd ? 'finished' : 'interrupted'),
        INTERRUPT_SETTLE_MS,
      );
    }
  });

  player.play();

  return {
    ended,
    stop: () => {
      if (settle) {
        finish('interrupted');
      }
    },
  };
}
