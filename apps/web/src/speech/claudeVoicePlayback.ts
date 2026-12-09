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
  /** One clip from the service; rejects on network or service errors. */
  readonly fetchClip: (text: string, signal: AbortSignal) => Promise<ClaudeVoiceClip>;
  /** An audio element for a clip, and how to free it. Resolves once its duration is known. */
  readonly openAudio: (clip: ClaudeVoiceClip) => Promise<{ audio: ClipAudio; close: () => void }>;
  /** Follows how loud `audio` plays; returns the way to stop. */
  readonly measure?: (audio: ClipAudio, listener: (level: number) => void) => () => void;
}

// enough for a few replies, so clicking back to an earlier word replays without a new render
const CLIP_CACHE_SIZE = 24;
// moves the media clock or starts or stops it
const CLOCK_EVENTS = ["play", "playing", "pause", "seeked", "ratechange"] as const;

interface Loaded {
  readonly index: number;
  readonly audio: ClipAudio;
  readonly close: () => void;
  readonly words: ReadonlyArray<TimedWord>;
}

/** A Claude voice player factory with one clip cache shared by every reading. */
export function createClaudeVoice(deps: ClaudeVoiceDeps) {
  const clips = new Map<string, Promise<ClaudeVoiceClip>>();
  const neverAborted = new AbortController().signal;
  const clipFor = (text: string): Promise<ClaudeVoiceClip> => {
    const cached = clips.get(text);
    if (cached) {
      clips.delete(text);
      clips.set(text, cached);
      return cached;
    }
    // a render outlives the reading that asked for it, so a later seek can reuse it
    const pending = deps.fetchClip(text, neverAborted);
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
    let reported: number | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wordListeners = new Set<(word: SpokenWord | null) => void>();
    const levelListeners = new Set<(level: number) => void>();
    let unmeasure: (() => void) | null = null;
    let done: () => void = () => {};
    let fail: (error: unknown) => void = () => {};
    const finished = new Promise<void>((resolve, reject) => {
      done = resolve;
      fail = reject;
    });
    void finished.catch(() => {});

    const report = (word: SpokenWord | null) => {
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
      if (key !== reported) {
        reported = key;
        report(word ? { start: chunk.start + word.start, end: chunk.start + word.end } : null);
      }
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
    const stop = () => {
      if (stopped) return;
      stopped = true;
      generation += 1;
      clearTimeout(timer);
      unmeasure?.();
      unmeasure = null;
      release(current);
      current = null;
      wordListeners.clear();
      done();
    };
    const failWith = (error: unknown) => {
      if (stopped) return;
      stop();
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

    /** Opens clip `index` at its word `word`; plays it unless the reading is paused. */
    const load = async (index: number, word: number): Promise<boolean> => {
      const mine = ++generation;
      const chunk: SpokenChunk = chunks[index]!;
      const clip = await clipFor(chunk.text);
      if (mine !== generation || stopped) return false;
      const opened = await deps.openAudio(clip);
      if (mine !== generation || stopped) {
        opened.close();
        return false;
      }
      const words = timeChunkWords(chunk.text, clip.timings, opened.audio.duration);
      opened.audio.defaultPlaybackRate = opened.audio.playbackRate = rate;
      opened.audio.currentTime = words[word]?.startSeconds ?? 0;
      release(current);
      current = { index, audio: opened.audio, close: opened.close, words };
      for (const type of CLOCK_EVENTS) opened.audio.addEventListener(type, tick);
      opened.audio.addEventListener("ended", onEnded);
      opened.audio.addEventListener("error", onError);
      prefetch(index + 1);
      follow();
      tick();
      return true;
    };
    // a clip being opened plays when it is ready; play() meanwhile only clears the pause
    let switching = 0;
    const switchTo = async (index: number, word: number) => {
      switching += 1;
      try {
        if (!(await load(index, word))) return;
        if (!paused && current) await current.audio.play();
        tick();
      } catch (error) {
        failWith(error);
      } finally {
        switching -= 1;
      }
    };

    signal.addEventListener("abort", stop, { once: true });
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
      await load(first, startWord);
    } catch (error) {
      stop();
      throw error;
    }
    signal.throwIfAborted();

    return {
      play: async () => {
        paused = false;
        if (current === null || stopped || switching > 0) return;
        await current.audio.play();
        tick();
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
        if (local) {
          reported = target.start + local.start;
          report({ start: target.start + local.start, end: target.start + local.end });
        }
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
