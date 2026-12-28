import { DEFAULT_READ_ALOUD_SETTINGS } from "@t3tools/contracts/readAloud";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import { mSource } from "gt-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const persistenceMocks = vi.hoisted(() => ({
  getClientSettings: vi.fn<() => Promise<ClientSettings | null>>(),
  setClientSettings: vi.fn<(settings: ClientSettings) => Promise<void>>(),
}));

vi.mock("~/localApi", () => ({
  ensureLocalApi: () => ({ persistence: persistenceMocks }),
}));

import {
  checkClaudeVoice,
  currentPlaybackReadAloudSettings,
  useClaudeVoiceStore,
} from "../claudeVoiceStore";
import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
  getClientSettings,
} from "../hooks/useSettings";
import { LEGACY_VOICE_RATE_KEY } from "../lib/voiceDock.logic";
import { readAloudController } from "./readAloud";
import { migrateSavedVoiceRate, toggleReading } from "./voiceDock";

/** Lets every pending promise step run; the fakes settle on microtasks, never on the clock. */
const settle = async () => {
  for (let step = 0; step < 400; step += 1) await Promise.resolve();
};

class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

/** What the system voice was asked to say, and the utterances, so a test can end them. */
const spoken: string[] = [];
const utterances: FakeUtterance[] = [];
const fakeSpeechSynthesis = {
  speak: (utterance: FakeUtterance) => {
    spoken.push(utterance.text);
    utterances.push(utterance);
  },
  resume: () => {},
  pause: () => {},
  cancel: () => {},
  getVoices: () => [],
};
/** Ends each piece as the system voice queues it, sentence by sentence and span by span. */
async function endEverySystemPiece() {
  for (let ended = 0; ended < utterances.length; ended += 1) {
    utterances[ended]!.onend?.();
    await settle();
  }
}
class FakeUtterance {
  rate = 1;
  lang = "";
  voice = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onboundary: (() => void) | null = null;
  constructor(readonly text: string) {}
}

/** An audio element whose metadata loads at once; its clock moves only when a test moves it. */
class StubAudio {
  static opened: StubAudio[] = [];
  currentTime = 0;
  duration = 3;
  paused = true;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  private readonly listeners = new Map<string, Set<() => void>>();
  constructor() {
    StubAudio.opened.push(this);
  }
  async play() {
    this.paused = false;
    this.emit("play");
  }
  pause() {
    this.paused = true;
  }
  load() {}
  removeAttribute() {}
  addEventListener(type: string, listener: () => void) {
    if (type === "loadedmetadata") queueMicrotask(listener);
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type: string) {
    for (const listener of Array.from(this.listeners.get(type) ?? [])) listener();
  }
}

/** A WAV response the way the service sends it, word timings in a header. */
function wav(text: string) {
  const words = text.split(/\s+/).length;
  return new Response(new Uint8Array(64), {
    headers: {
      "Content-Type": "audio/wav",
      "X-Word-Timings": JSON.stringify(
        Array.from({ length: words }, (_, index) => [index * 0.3, index * 0.3 + 0.2]),
      ),
    },
  });
}

/** A response whose body stops partway, as when the service dies mid-send. */
function cutShort() {
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(16));
        controller.error(new TypeError("terminated"));
      },
    }),
    { headers: { "Content-Type": "audio/wav" } },
  );
}

/** A response whose body never finishes until the request aborts, as a real fetch's does. */
function stalled(signal: AbortSignal) {
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(16));
        signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
      },
    }),
    { headers: { "Content-Type": "audio/wav" } },
  );
}

/** A request the service never answers; it rejects only when the request aborts. */
function hung(signal: AbortSignal) {
  return new Promise<Response>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

const sent: string[] = [];
function serviceAnswering(
  speak: (text: string, signal: AbortSignal) => Response | Promise<Response>,
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/health")) return Response.json({ ok: true });
      const text = (JSON.parse(String(init?.body)) as { text: string }).text;
      sent.push(text);
      return speak(text, init!.signal!);
    }),
  );
}

const storage = new MemoryStorage();

beforeEach(() => {
  spoken.length = 0;
  utterances.length = 0;
  sent.length = 0;
  StubAudio.opened = [];
  storage.items.clear();
  persistenceMocks.getClientSettings.mockReset().mockResolvedValue(null);
  persistenceMocks.setClientSettings.mockReset().mockResolvedValue(undefined);
  __resetClientSettingsPersistenceForTests();
  vi.stubGlobal("window", {
    localStorage: storage,
    speechSynthesis: fakeSpeechSynthesis,
    getSelection: () => null,
    addEventListener: () => {},
  });
  vi.stubGlobal("speechSynthesis", fakeSpeechSynthesis);
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  vi.stubGlobal("Audio", StubAudio);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:clip");
  vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
  useClaudeVoiceStore.setState({ enabled: true, health: "unknown" });
});

afterEach(() => {
  readAloudController.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the Claude voice falling back to the chosen provider", () => {
  const markdown = "The build passed. Every test ran and the zebra is happy.";
  const withSystemFallback = () =>
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      readAloud: { ...DEFAULT_READ_ALOUD_SETTINGS, provider: "system" },
    });

  it.each([
    [
      "refuses the request",
      () => Promise.reject(new TypeError("Failed to fetch")) as Promise<Response>,
    ],
    ["answers 503", () => new Response("busy", { status: 503 })],
    ["closes the WAV body early", cutShort],
  ] as const)(
    "reads the same reply with the system voice when the service %s before any audio",
    async (_, speak) => {
      withSystemFallback();
      serviceAnswering(speak);
      await checkClaudeVoice();
      expect(useClaudeVoiceStore.getState().health).toBe("available");
      void readAloudController.start("reply", markdown, currentPlaybackReadAloudSettings());
      await settle();
      expect(sent).toHaveLength(1);
      expect(readAloudController.getSnapshot()).toMatchObject({ id: "reply", status: "playing" });
      await endEverySystemPiece();
      expect(spoken.join("")).toBe(markdown);
      // the next reading goes straight to the fallback
      expect(useClaudeVoiceStore.getState().health).toBe("unavailable");
    },
  );

  it("starts the fallback at the word the reading started from", async () => {
    withSystemFallback();
    serviceAnswering(() => new Response("busy", { status: 503 }));
    useClaudeVoiceStore.setState({ health: "available" });
    void readAloudController.start(
      "reply",
      markdown,
      currentPlaybackReadAloudSettings(),
      markdown.indexOf("zebra"),
      true,
    );
    await settle();
    // with the system voice picked, the reading starts at the word for either voice
    expect(sent).toEqual(["zebra is happy."]);
    expect(spoken).toEqual(["zebra is happy."]);
  });

  it("shows the error when the fallback is off", async () => {
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
    serviceAnswering(() => new Response("busy", { status: 503 }));
    useClaudeVoiceStore.setState({ health: "available" });
    await readAloudController.start("reply", markdown, currentPlaybackReadAloudSettings());
    expect(readAloudController.getSnapshot()).toMatchObject({ id: "reply", status: "error" });
  });

  it("keeps the last spoken word when the service drops mid-reply, and reads on from it", async () => {
    withSystemFallback();
    const first =
      "Paragraph one says a plain thing about the build and the tests, so a listener can follow it well enough to the end.";
    const second =
      "Paragraph two is where the service stops answering partway through, long after the first clip has played to its end.";
    const reply = `${first}\n\n${second}`;
    serviceAnswering((text) =>
      text.startsWith("Paragraph two") ? new Response("", { status: 503 }) : wav(text),
    );
    useClaudeVoiceStore.setState({ health: "available" });
    const reading = { id: "reply", markdown: reply };
    toggleReading(reading, mSource);
    await settle();
    expect(readAloudController.getSnapshot()).toMatchObject({ id: "reply", status: "playing" });
    const audio = StubAudio.opened[0]!;
    // the voice reaches "plain", the fifth word
    audio.currentTime = 4 * 0.3;
    audio.emit("seeked");
    expect(readAloudController.getHighlight()?.word.start).toBe(reply.indexOf("plain"));
    audio.emit("ended");
    await settle();
    expect(readAloudController.getSnapshot()).toMatchObject({ id: "reply", status: "error" });
    expect(spoken).toEqual([]);
    // play again picks up at that word, on the fallback now that the service is down
    toggleReading(reading, mSource);
    await settle();
    expect(readAloudController.getSnapshot()).toMatchObject({ id: "reply", status: "playing" });
    expect(spoken[0]).toMatch(/^plain thing about the build/);
  });
});

describe("the Claude voice when the service hangs", () => {
  const withSystemFallback = () =>
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      readAloud: { ...DEFAULT_READ_ALOUD_SETTINGS, provider: "system" },
    });

  it("keeps the fallback for the rest of the reading once it takes over", async () => {
    vi.useFakeTimers();
    withSystemFallback();
    serviceAnswering((_, signal) => hung(signal));
    useClaudeVoiceStore.setState({ health: "available" });
    // the system voice reads in 3,500-character spans, so this reply is three of them
    const reply = Array.from(
      { length: 70 },
      (_, index) =>
        `Paragraph ${index} says a plain thing about the build, the tests and what is left to do, so a listener can follow.`,
    ).join("\n\n");
    expect(reply.length).toBeGreaterThan(7_000);
    expect(reply.length).toBeLessThan(10_500);
    const reading = readAloudController.start("reply", reply, currentPlaybackReadAloudSettings());
    await settle();
    expect(sent).toHaveLength(1);
    expect(utterances).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(30_000);
    await settle();
    expect(utterances.length).toBeGreaterThan(0);
    await endEverySystemPiece();
    await reading;
    expect(readAloudController.getSnapshot().status).toBe("idle");
    expect(sent).toHaveLength(1);
    expect(spoken.join("")).toMatch(/Paragraph 69 /);
  });

  it("gives up on a body that stalls at the deadline, falls back, and asks again next time", async () => {
    vi.useFakeTimers();
    withSystemFallback();
    const markdown = "The stalled body never finishes, so the deadline has to end it.";
    serviceAnswering((_, signal) => stalled(signal));
    useClaudeVoiceStore.setState({ health: "available" });
    void readAloudController.start("reply", markdown, currentPlaybackReadAloudSettings());
    await settle();
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(29_999);
    await settle();
    expect(spoken).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(spoken).toEqual([markdown]);
    expect(readAloudController.getSnapshot()).toMatchObject({ id: "reply", status: "playing" });
    expect(useClaudeVoiceStore.getState().health).toBe("unavailable");
    // the service comes back; the failed render is not replayed from the cache
    readAloudController.stop();
    serviceAnswering((text) => wav(text));
    useClaudeVoiceStore.setState({ health: "available" });
    void readAloudController.start("reply", markdown, currentPlaybackReadAloudSettings());
    await settle();
    expect(sent).toEqual([markdown, markdown]);
    expect(StubAudio.opened).toHaveLength(1);
    expect(readAloudController.getSnapshot()).toMatchObject({ id: "reply", status: "playing" });
  });
});

describe("moving the old saved speed", () => {
  it("keeps the old speed until a write succeeds, then moves it", async () => {
    storage.setItem(LEGACY_VOICE_RATE_KEY, JSON.stringify({ state: { rate: 1.35 }, version: 0 }));
    persistenceMocks.setClientSettings.mockRejectedValueOnce(new Error("disk full"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    migrateSavedVoiceRate();
    await settle();
    expect(storage.getItem(LEGACY_VOICE_RATE_KEY)).not.toBeNull();
    migrateSavedVoiceRate();
    await settle();
    expect(persistenceMocks.setClientSettings).toHaveBeenCalledTimes(2);
    expect(storage.getItem(LEGACY_VOICE_RATE_KEY)).toBeNull();
    expect(getClientSettings().readAloud.speed).toBe(1.35);
  });
});
