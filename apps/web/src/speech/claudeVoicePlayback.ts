/**
 * The Claude voice as a read-aloud player: the controller hands it a whole reply's spoken text,
 * and it plays that as short clips from the speech service, fetching the next clip while one
 * plays and keeping recent clips for seeks and replays. Words are reported as offsets in the
 * controller's text, so its highlighting and seeking work across clips.
 */

import type { SpeechPlayback, SpokenWord } from "@t3tools/client-runtime/read-aloud";

import {
  chunkIndexAt,
  chunkSpokenText,
  timeChunkWords,
  timedWordAt,
  wordIndexFrom,
  type SpokenChunk,
  type TimedWord,
  type WordTimings,
} from "./claudeVoice.logic";

export interface ClaudeVoiceClip {
  readonly audio: Blob;
  readonly timings: WordTimings | null;
}

/** The part of an audio element a clip needs; tests pass a fake. */
export interface ClipAudio {
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  playbackRate: number;
  defaultPlaybackRate: number;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface ClaudeVoiceDeps {
  /** One clip from the service; rejects on network or service errors, or when `signal` aborts. */
  readonly fetchClip: (text: string, signal: AbortSignal) => Promise<ClaudeVoiceClip>;
  /** An audio element for a clip, and how to free it. Resolves once its duration is known. */
  readonly openAudio: (clip: ClaudeVoiceClip) => Promise<{ audio: ClipAudio; close: () => void }>;
  /** Follows how loud `audio` plays; returns the way to stop. */
  readonly measure?: (audio: ClipAudio, listener: (level: number) => void) => () => void;
}

// enough for a few replies, so clicking back to an earlier word replays without a new render
const CLIP_CACHE_SIZE = 24;
// a render is shared by every reading that wants it, so none can cancel it; it gives up on its own
// after this, far past the second or two a clip takes
const CLIP_DEADLINE_MS = 30_000;
// moves the media clock or starts or stops it
const CLOCK_EVENTS = ["play", "playing", "pause", "seeked", "ratechange"] as const;

/** `pending`, or a rejection with the abort reason as soon as `signal` aborts. */
function unlessAborted<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    pending.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}

interface Loaded {
  readonly index: number;
  readonly audio: ClipAudio;
  readonly close: () => void;
  readonly words: ReadonlyArray<TimedWord>;
}

/** A Claude voice player factory with one clip cache shared by every reading. */
export function createClaudeVoice(deps: ClaudeVoiceDeps) {
  const clips = new Map<string, Promise<ClaudeVoiceClip>>();
  const clipFor = (text: string): Promise<ClaudeVoiceClip> => {
    const cached = clips.get(text);
    if (cached) {
      clips.delete(text);
      clips.set(text, cached);
      return cached;
    }
    // a render outlives the reading that asked for it, so a later seek can reuse it
    const pending = deps.fetchClip(text, AbortSignal.timeout(CLIP_DEADLINE_MS));
    clips.set(text, pending);
    pending.catch(() => {
      if (clips.get(text) === pending) clips.delete(text);
    });
    while (clips.size > CLIP_CACHE_SIZE) clips.delete(clips.keys().next().value!);
    return pending;
  };

  /**
   * Speech for `text` from offset `from`, at `speed`. Resolves once the first clip can play,
   * so the controller shows loading while the service renders it.
   */
  return async function prepare(
    text: string,
    speed: number,
    signal: AbortSignal,
    from = 0,
  ): Promise<SpeechPlayback> {
    const chunks = chunkSpokenText(text);
    const first = chunkIndexAt(chunks, from);
    let rate = speed;
    let stopped = false;
    let paused = true;
    let current: Loaded | null = null;
    // counts clip switches, so a load that a seek or stop replaced drops its result
    let generation = 0;
    // the word last reported, replayed to a listener that subscribes after it
    let reported: SpokenWord | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wordListeners = new Set<(word: SpokenWord | null) => void>();
    const levelListeners = new Set<(level: number) => void>();
    let unmeasure: (() => void) | null = null;
    // aborts when this reading stops, so nothing it waits on keeps it waiting
    const cancelled = new AbortController();
    let done: () => void = () => {};
    let fail: (error: unknown) => void = () => {};
    const finished = new Promise<void>((resolve, reject) => {
      done = resolve;
      fail = reject;
    });
    void finished.catch(() => {});

    const report = (word: SpokenWord | null) => {
      reported = word;
      for (const listener of wordListeners) listener(word);
    };
    const tick = () => {
      clearTimeout(timer);
      timer = undefined;
      if (current === null || stopped) return;
      const { audio, words, index } = current;
      const at = timedWordAt(words, audio.currentTime);
      const chunk = chunks[index]!;
      const word = words[at];
      const key = word ? chunk.start + word.start : null;
      if (key !== (reported?.start ?? null))
        report(word ? { start: chunk.start + word.start, end: chunk.start + word.end } : null);
      const next = words[at + 1];
      if (!audio.paused && next)
        timer = setTimeout(
          tick,
          Math.max(
            15,
            ((next.startSeconds - audio.currentTime) * 1000) / (audio.playbackRate || 1),
          ),
        );
    };
    const follow = () => {
      unmeasure?.();
      unmeasure = null;
      if (current === null || levelListeners.size === 0 || !deps.measure) return;
      unmeasure = deps.measure(current.audio, (level) => {
        for (const listener of levelListeners) listener(level);
      });
    };
    const release = (loaded: Loaded | null) => {
      if (loaded === null) return;
      for (const type of CLOCK_EVENTS) loaded.audio.removeEventListener(type, tick);
      loaded.audio.removeEventListener("ended", onEnded);
      loaded.audio.removeEventListener("error", onError);
      loaded.audio.pause();
      loaded.close();
    };
    /** Frees everything the reading holds; false when it was already over. */
    const cleanup = () => {
      if (stopped) return false;
      stopped = true;
      generation += 1;
      cancelled.abort(new DOMException("The reading stopped.", "AbortError"));
      clearTimeout(timer);
      unmeasure?.();
      unmeasure = null;
      release(current);
      current = null;
      wordListeners.clear();
      return true;
    };
    const stop = () => {
      if (cleanup()) done();
    };
    const failWith = (error: unknown) => {
      if (cleanup())
        fail(error instanceof Error ? error : new Error("The Claude voice could not play this."));
    };
    function onEnded() {
      if (current === null || stopped) return;
      const next = current.index + 1;
      if (next >= chunks.length) {
        report(null);
        stop();
        return;
      }
      void switchTo(next, 0);
    }
    function onError() {
      failWith(new Error("Could not play the Claude voice clip."));
    }
    const prefetch = (index: number) => {
      const chunk = chunks[index];
      if (chunk) void clipFor(chunk.text).catch(() => undefined);
    };

    /**
     * Opens clip `index` at its word `word` as switch `mine`; null when a later switch or a stop
     * replaced it. Stops waiting as soon as the reading stops.
     */
    const load = async (mine: number, index: number, word: number): Promise<Loaded | null> => {
      const chunk: SpokenChunk = chunks[index]!;
      const clip = await unlessAborted(clipFor(chunk.text), cancelled.signal);
      if (mine !== generation || stopped) return null;
      const opening = deps.openAudio(clip);
      const opened = await unlessAborted(opening, cancelled.signal).catch((error: unknown) => {
        // an element opened after the reading stopped is freed when it arrives
        if (cancelled.signal.aborted)
          void opening.then(
            (late) => late.close(),
            () => {},
          );
        throw error;
      });
      if (mine !== generation || stopped) {
        opened.close();
        return null;
      }
      const words = timeChunkWords(chunk.text, clip.timings, opened.audio.duration);
      opened.audio.defaultPlaybackRate = opened.audio.playbackRate = rate;
      opened.audio.currentTime = words[word]?.startSeconds ?? 0;
      release(current);
      const loaded: Loaded = { index, audio: opened.audio, close: opened.close, words };
      current = loaded;
      for (const type of CLOCK_EVENTS) opened.audio.addEventListener(type, tick);
      opened.audio.addEventListener("ended", onEnded);
      opened.audio.addEventListener("error", onError);
      prefetch(index + 1);
      follow();
      tick();
      return loaded;
    };
    // a clip being opened plays when it is ready; play() meanwhile only clears the pause
    let switching = 0;
    const switchTo = async (index: number, word: number) => {
      switching += 1;
      const mine = ++generation;
      try {
        const loaded = await load(mine, index, word);
        if (loaded === null) return;
        if (!paused) await loaded.audio.play();
        if (current === loaded) tick();
      } catch (error) {
        // only the newest switch speaks for the reading; one a seek replaced fails quietly
        if (mine === generation && !stopped) failWith(error);
      } finally {
        switching -= 1;
      }
    };

    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    if (first === -1) {
      stop();
      return { play: async () => {}, pause: () => {}, stop, finished };
    }
    const startChunk = chunks[first]!;
    const startWord = wordIndexFrom(
      timeChunkWords(startChunk.text, null, 0),
      Math.max(0, from - startChunk.start),
    );
    try {
      await load(++generation, first, startWord);
    } catch (error) {
      const stoppedFirst = stopped;
      stop();
      signal.throwIfAborted();
      if (!stoppedFirst) throw error;
    }
    signal.throwIfAborted();

    return {
      play: async () => {
        paused = false;
        const playing = current;
        if (playing === null || stopped || switching > 0) return;
        try {
          await playing.audio.play();
        } catch (error) {
          // a seek that replaced this clip plays its own
          if (playing === current && !stopped) throw error;
          return;
        }
        if (playing === current) tick();
      },
      pause: () => {
        paused = true;
        current?.audio.pause();
        clearTimeout(timer);
      },
      stop,
      finished,
      words: (listener) => {
        wordListeners.add(listener);
        // the clip's first word was found before anyone listened
        if (reported !== null) listener(reported);
        return () => {
          wordListeners.delete(listener);
        };
      },
      seek: (at) => {
        const index = chunkIndexAt(chunks, at);
        if (index === -1 || stopped) return false;
        if (current !== null && current.index === index) {
          const word = wordIndexFrom(current.words, at - chunks[index]!.start);
          current.audio.currentTime = current.words[word]?.startSeconds ?? 0;
          tick();
          return true;
        }
        // the clip's timings arrive with it; until then the word is counted from the text, and
        // lit at once so the click answers before the clip renders
        const target = chunks[index]!;
        const untimed = timeChunkWords(target.text, null, 0);
        const word = wordIndexFrom(untimed, at - target.start);
        const local = untimed[word];
        if (local) report({ start: target.start + local.start, end: target.start + local.end });
        // the old clip goes quiet without reporting its own word over the new one
        release(current);
        current = null;
        void switchTo(index, word);
        return true;
      },
      setSpeed: (speed) => {
        rate = speed;
        if (current) current.audio.defaultPlaybackRate = current.audio.playbackRate = speed;
        tick();
      },
      levels: (listener) => {
        levelListeners.add(listener);
        if (levelListeners.size === 1) follow();
        return () => {
          levelListeners.delete(listener);
          if (levelListeners.size === 0) {
            unmeasure?.();
            unmeasure = null;
          }
          listener(0);
        };
      },
    };
  };
}
