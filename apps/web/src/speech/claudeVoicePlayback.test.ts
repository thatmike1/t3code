import { createReadAloudController } from "@t3tools/client-runtime/read-aloud";
import { DEFAULT_READ_ALOUD_SETTINGS } from "@t3tools/contracts/readAloud";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { createLiveVoiceQueue } from "../lib/voiceDock.logic";
import { createClaudeVoice, type ClaudeVoiceClip, type ClipAudio } from "./claudeVoicePlayback";

const WORD_SECONDS = 0.3;

class FakeAudio implements ClipAudio {
  currentTime = 0;
  paused = true;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  failPlay = false;
  private readonly listeners = new Map<string, Set<() => void>>();
  constructor(
    readonly text: string,
    readonly duration: number,
  ) {}
  async play() {
    if (this.failPlay) throw new Error("play() failed");
    this.paused = false;
    this.emit("play");
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.emit("pause");
  }
  addEventListener(type: string, listener: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type: string) {
    for (const listener of Array.from(this.listeners.get(type) ?? [])) listener();
  }
  end() {
    this.currentTime = this.duration;
    this.paused = true;
    this.emit("ended");
  }
}

/** Overrides for one clip of the fake service, picked by the clip's text. */
interface FakeService {
  /** Timings the service returns for a text instead of one per word. */
  readonly timings?: (text: string) => ReadonlyArray<readonly [number, number]> | undefined;
  /** Replaces the fetch of a text, such as a deferred or failing one. */
  readonly fetch?: (text: string) => Promise<void> | undefined;
  /** Replaces opening a text's audio, such as a deferred or failing one. */
  readonly open?: (text: string) => Promise<void> | undefined;
  /** Makes a text's audio refuse to play. */
  readonly refusePlay?: (text: string) => boolean;
}

/** The Claude voice against a fake service: one timing per word, WORD_SECONDS apart. */
function fakeVoice(service: FakeService = {}) {
  const fetched: string[] = [];
  const opened: FakeAudio[] = [];
  const texts = new WeakMap<ClaudeVoiceClip, string>();
  const prepare = createClaudeVoice({
    fetchClip: async (text) => {
      fetched.push(text);
      const pending = service.fetch?.(text);
      if (pending) await pending;
      const words = text.split(/\s+/).length;
      const clip: ClaudeVoiceClip = {
        audio: new Blob([text]),
        timings:
          service.timings?.(text) ??
          Array.from(
            { length: words },
            (_, index) => [index * WORD_SECONDS, index * WORD_SECONDS + 0.2] as const,
          ),
      };
      texts.set(clip, text);
      return clip;
    },
    openAudio: async (clip) => {
      const text = texts.get(clip)!;
      const pending = service.open?.(text);
      if (pending) await pending;
      const timings = service.timings?.(text);
      const audio = new FakeAudio(
        text,
        timings ? timings.at(-1)![1] : text.split(/\s+/).length * WORD_SECONDS,
      );
      audio.failPlay = service.refusePlay?.(text) ?? false;
      opened.push(audio);
      return { audio, close: () => {} };
    },
  });
  const controller = createReadAloudController((text, settings, signal, from) =>
    prepare(text, settings.speed, signal, from),
  );
  return { controller, fetched, opened };
}

/** Lets every pending promise step run; the fakes settle on microtasks, never on the clock. */
const settle = async () => {
  for (let step = 0; step < 50; step += 1) await Promise.resolve();
};

/** A reply of `paragraphs` paragraphs of about 160 characters each, one marked word among them. */
function longReply(paragraphs: number, markAt: number) {
  return Array.from({ length: paragraphs }, (_, index) =>
    index === markAt
      ? "Here the zebra crosses the road while the model keeps reading the reply aloud to its end."
      : `Paragraph ${index} says a plain thing about the build, the tests and what is left to do, so a listener can follow it well.`,
  ).join("\n\n");
}

const SETTINGS = { ...DEFAULT_READ_ALOUD_SETTINGS, provider: "local" as const };

describe("the Claude voice through the read-aloud controller", () => {
  it("plays a reply over 4,000 characters to its end, clip after clip", async () => {
    const { controller, fetched, opened } = fakeVoice();
    const markdown = longReply(45, -1);
    expect(markdown.length).toBeGreaterThan(5_000);
    let ended = false;
    const reading = controller.start("reply", markdown, SETTINGS).then(() => {
      ended = true;
    });
    for (let guard = 0; guard < 500 && !ended; guard += 1) {
      await settle();
      const playing = opened.at(-1);
      if (playing && !playing.paused) playing.end();
    }
    await reading;
    expect(controller.getSnapshot().status).toBe("idle");
    const spoken = fetched.join(" ").split(/\s+/);
    // every word of the reply was sent, in order, so the last paragraph was heard
    expect(spoken.at(-1)).toBe("well.");
    expect(spoken.filter((word) => word === "Paragraph")).toHaveLength(45);
    for (const text of fetched) expect(text.length).toBeLessThanOrEqual(350);
  });

  it("seeks past the first 4,000 characters to the clicked word", async () => {
    const { controller, fetched, opened } = fakeVoice();
    const markdown = longReply(45, 38);
    const target = markdown.indexOf("zebra");
    expect(target).toBeGreaterThan(4_000);
    void controller.start("reply", markdown, SETTINGS);
    await settle();
    expect(controller.getSnapshot().status).toBe("playing");
    expect(controller.seek("reply", target)).not.toBeNull();
    // the clicked word lights up before its clip has rendered
    expect(controller.getHighlight()?.word.start).toBe(target);
    await settle();
    const audio = opened.at(-1)!;
    expect(audio.text).toContain("zebra");
    // the clip after it is already on its way
    expect(fetched.at(-2)).toBe(audio.text);
    const index = audio.text.split(/\s+/).findIndex((word) => word.startsWith("zebra"));
    expect(audio.currentTime).toBeCloseTo(index * WORD_SECONDS);
    expect(audio.paused).toBe(false);
    controller.stop();
  });

  it("seeks by word within the clip that plays", async () => {
    const { controller, opened } = fakeVoice();
    const markdown = "One two three four five six.";
    void controller.start("say", markdown, SETTINGS);
    await settle();
    const audio = opened[0]!;
    expect(controller.seek("say", markdown.indexOf("four"))).not.toBeNull();
    expect(audio.currentTime).toBeCloseTo(3 * WORD_SECONDS);
    expect(opened).toHaveLength(1);
    expect(controller.getHighlight()?.word.start).toBe(markdown.indexOf("four"));
    controller.stop();
  });

  it("starts from a word in the middle, and stops cleanly when cancelled", async () => {
    const { controller, opened } = fakeVoice();
    const markdown = "One two three. Four five six seven.";
    void controller.start("say", markdown, SETTINGS, markdown.indexOf("six"), true);
    await settle();
    const audio = opened[0]!;
    // the clip is rendered from the word's sentence for its tone, and the audio starts at the word
    expect(audio.text).toBe("Four five six seven.");
    expect(audio.currentTime).toBeCloseTo(2 * WORD_SECONDS);
    controller.stop();
    expect(audio.paused).toBe(true);
    expect(controller.getSnapshot().status).toBe("idle");
  });

  it("plays at the speed it is given and follows a change mid-speech", async () => {
    const { controller, opened } = fakeVoice();
    void controller.start("say", "One two three.", { ...SETTINGS, speed: 1.25 });
    await settle();
    expect(opened[0]!.playbackRate).toBe(1.25);
    await controller.setSpeed(1.4);
    expect(opened[0]!.playbackRate).toBe(1.4);
    controller.stop();
  });

  it.each([
    [
      "fetch",
      {
        fetch: (text: string) =>
          text.includes("Paragraph 1 ") ? Promise.reject(new Error("503")) : undefined,
      },
    ],
    [
      "open",
      {
        open: (text: string) =>
          text.includes("Paragraph 1 ") ? Promise.reject(new Error("bad wav")) : undefined,
      },
    ],
    ["play", { refusePlay: (text: string) => text.includes("Paragraph 1 ") }],
  ] as const)(
    "ends in an error, not success, when a later clip fails to %s",
    async (_, service) => {
      const { controller, opened } = fakeVoice(service);
      const reading = controller.start("reply", longReply(6, -1), SETTINGS);
      await settle();
      expect(controller.getSnapshot().status).toBe("playing");
      opened[0]!.end();
      await reading;
      expect(controller.getSnapshot()).toMatchObject({ id: "reply", status: "error" });
    },
  );

  it("drops Live voice's queue when a manual reading takes over its first render", async () => {
    let finishFirst!: () => void;
    const first = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });
    const { controller, fetched, opened } = fakeVoice({
      fetch: (text) => (text.startsWith("Live one") ? first : undefined),
    });
    const queue = createLiveVoiceQueue({
      start: (reading) => controller.start(reading.id, reading.markdown, SETTINGS),
      stop: () => controller.stop(),
      getSnapshot: () => controller.getSnapshot(),
      subscribe: (listener) => controller.subscribe(listener),
    });
    queue.enqueue({ id: "live:one", markdown: "Live one says hello." });
    queue.enqueue({ id: "live:two", markdown: "Live two says goodbye." });
    await settle();
    expect(controller.getSnapshot()).toMatchObject({ id: "live:one", status: "loading" });
    const manual = controller.start("manual", "Manual reading here.", SETTINGS);
    await settle();
    expect(controller.getSnapshot()).toMatchObject({ id: "manual", status: "playing" });
    expect(queue.waiting()).toBe(0);
    opened.at(-1)!.end();
    await manual;
    await settle();
    finishFirst();
    await settle();
    await settle();
    expect(fetched.some((text) => text.startsWith("Live two"))).toBe(false);
    expect(controller.getSnapshot().status).toBe("idle");
  });

  it("keeps the newer seek playing when an older seek's clip fails to open", async () => {
    let failOlder!: (error: Error) => void;
    const older = new Promise<void>((_, reject) => {
      failOlder = reject;
    });
    const { controller, opened } = fakeVoice({
      open: (text) => (text.includes("Paragraph 20 ") ? older : undefined),
    });
    const markdown = longReply(45, 38);
    void controller.start("reply", markdown, SETTINGS);
    await settle();
    expect(controller.seek("reply", markdown.indexOf("Paragraph 20 "))).not.toBeNull();
    await settle();
    expect(controller.seek("reply", markdown.indexOf("zebra"))).not.toBeNull();
    await settle();
    const newer = opened.at(-1)!;
    expect(newer.text).toContain("zebra");
    expect(newer.paused).toBe(false);
    failOlder(new Error("could not open"));
    await settle();
    expect(controller.getSnapshot()).toMatchObject({ id: "reply", status: "playing" });
    expect(newer.paused).toBe(false);
    controller.stop();
  });

  it("resumes the newer seek's clip while an older seek's open is still held", async () => {
    let finishOlder!: () => void;
    const older = new Promise<void>((resolve) => {
      finishOlder = resolve;
    });
    const { controller, opened } = fakeVoice({
      open: (text) => (text.includes("Paragraph 20 ") ? older : undefined),
    });
    const markdown = longReply(45, 38);
    void controller.start("reply", markdown, SETTINGS);
    await settle();
    expect(controller.seek("reply", markdown.indexOf("Paragraph 20 "))).not.toBeNull();
    await settle();
    expect(controller.seek("reply", markdown.indexOf("zebra"))).not.toBeNull();
    await settle();
    const newer = opened.at(-1)!;
    expect(newer.text).toContain("zebra");
    expect(newer.paused).toBe(false);
    controller.pause();
    expect(newer.paused).toBe(true);
    await controller.resume();
    await settle();
    expect(controller.getSnapshot()).toMatchObject({ id: "reply", status: "playing" });
    expect(newer.paused).toBe(false);
    finishOlder();
    await settle();
    expect(newer.paused).toBe(false);
    controller.stop();
  });
});

describe("the Claude voice's deadline", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives up on audio whose metadata never loads, and renders it again next time", async () => {
    vi.useFakeTimers();
    let hang = true;
    const { controller, fetched, opened } = fakeVoice({
      open: () => (hang ? new Promise<void>(() => {}) : undefined),
    });
    const reading = controller.start("say", "One two three.", SETTINGS);
    await settle();
    expect(controller.getSnapshot().status).toBe("loading");
    await vi.advanceTimersByTimeAsync(29_999);
    expect(controller.getSnapshot().status).toBe("loading");
    await vi.advanceTimersByTimeAsync(1);
    await reading;
    expect(controller.getSnapshot()).toMatchObject({ id: "say", status: "error" });
    hang = false;
    void controller.start("say", "One two three.", SETTINGS);
    await settle();
    expect(fetched).toEqual(["One two three.", "One two three."]);
    expect(opened).toHaveLength(1);
    expect(controller.getSnapshot().status).toBe("playing");
    controller.stop();
  });
});

// X-Word-Timings the live service (projects/claude-voice/serve.py) returned on 9 Dec 2026 for
// these exact texts; the service reads link syntax as its label and `_` as a space
const LIVE_TIMINGS: Record<string, ReadonlyArray<readonly [number, number]>> = {
  "Write [docs](https://example.com/a) for snake_case_name, then read the guide as the zebra waits.":
    [
      [0.137, 0.387],
      [0.437, 0.762],
      [0.812, 0.912],
      [0.987, 1.262],
      [1.312, 1.537],
      [1.587, 2.087],
      [2.137, 2.312],
      [2.362, 2.512],
      [2.537, 2.612],
      [2.687, 3.087],
      [3.137, 3.237],
      [3.287, 3.362],
      [3.412, 3.737],
      [3.787, 4.245],
    ],
  "Zebra.": [[0.159, 0.747]],
};

describe("the Claude voice against timings from the live service", () => {
  const liveVoice = () =>
    fakeVoice({
      timings: (text) => {
        const timings = LIVE_TIMINGS[text];
        if (!timings) throw new Error(`no live timings for ${JSON.stringify(text)}`);
        return timings;
      },
    });
  // inline code that shows a link, an identifier the service splits, and a real link
  const markdown =
    "Write `[docs](https://example.com/a)` for snake_case_name, then read [the guide](https://example.com/g) as the zebra waits.";

  it("starts at a word after inline code and a link at that word's own time", async () => {
    const { controller, opened } = liveVoice();
    void controller.start("reply", markdown, SETTINGS, markdown.indexOf("zebra"), true);
    await settle();
    expect(opened[0]!.currentTime).toBeCloseTo(3.412);
    expect(controller.getHighlight()?.word.start).toBe(markdown.indexOf("zebra"));
    controller.stop();
  });

  it("seeks to a word after inline code and a link at that word's own time", async () => {
    const { controller, opened } = liveVoice();
    void controller.start("reply", markdown, SETTINGS);
    await settle();
    expect(controller.seek("reply", markdown.indexOf("waits"))).not.toBeNull();
    expect(opened[0]!.currentTime).toBeCloseTo(3.787);
    expect(controller.getHighlight()?.word.start).toBe(markdown.indexOf("waits"));
    controller.stop();
  });

  it("lights a one-word reading's only word as it starts", async () => {
    const { controller } = liveVoice();
    void controller.start("say", "Zebra.", SETTINGS);
    await settle();
    expect(controller.getSnapshot().status).toBe("playing");
    expect(controller.getHighlight()?.word.start).toBe(0);
    controller.stop();
  });
});
