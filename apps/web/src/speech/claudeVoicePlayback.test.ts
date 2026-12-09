import { createReadAloudController } from "@t3tools/client-runtime/read-aloud";
import { DEFAULT_READ_ALOUD_SETTINGS } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { createClaudeVoice, type ClaudeVoiceClip, type ClipAudio } from "./claudeVoicePlayback";

const WORD_SECONDS = 0.3;

class FakeAudio implements ClipAudio {
  currentTime = 0;
  paused = true;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  private readonly listeners = new Map<string, Set<() => void>>();
  constructor(
    readonly text: string,
    readonly duration: number,
  ) {}
  async play() {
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

/** The Claude voice against a fake service: one timing per word, WORD_SECONDS apart. */
function fakeVoice() {
  const fetched: string[] = [];
  const opened: FakeAudio[] = [];
  const texts = new WeakMap<ClaudeVoiceClip, string>();
  const prepare = createClaudeVoice({
    fetchClip: async (text) => {
      fetched.push(text);
      const words = text.split(/\s+/).length;
      const clip: ClaudeVoiceClip = {
        audio: new Blob([text]),
        timings: Array.from(
          { length: words },
          (_, index) => [index * WORD_SECONDS, index * WORD_SECONDS + 0.2] as const,
        ),
      };
      texts.set(clip, text);
      return clip;
    },
    openAudio: async (clip) => {
      const text = texts.get(clip)!;
      const audio = new FakeAudio(text, text.split(/\s+/).length * WORD_SECONDS);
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
});
