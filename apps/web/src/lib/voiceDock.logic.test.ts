import type { ReadAloudState } from "@t3tools/client-runtime/read-aloud";
import { describe, expect, it } from "vite-plus/test";

import {
  clampVoiceSpeed,
  createLiveVoiceQueue,
  DOCK_MORPH_FADE_MS,
  DOCK_MORPH_MS,
  dockModeOfReading,
  dockMorphTracks,
  LEGACY_VOICE_RATE_KEY,
  liveVoiceReading,
  migrateVoiceRate,
  resolveDockView,
  sayReadingId,
  type VoiceReading,
} from "./voiceDock.logic";

describe("liveVoiceReading", () => {
  it("reads the say part when the reply has one, under the summary's id", () => {
    const text = `# Report\n\n${"detail ".repeat(200)}\n\n<!-- say: Tests pass, all green. -->`;
    expect(liveVoiceReading({ id: "m1", text }, "env:thread")).toEqual({
      id: sayReadingId("m1"),
      markdown: "Tests pass, all green.",
    });
  });

  it("reads a short reply whole under the reply's own id, so it lights up in the thread", () => {
    expect(liveVoiceReading({ id: "m2", text: "Done. <!-- note -->" }, "env:thread")).toEqual({
      id: "env:thread:m2",
      markdown: "Done. <!-- note -->",
    });
  });

  it("reads only the first paragraph of a long reply with no summary", () => {
    const reading = liveVoiceReading(
      { id: "m3", text: `The fix.\n\n${"more ".repeat(200)}` },
      "env:thread",
    );
    expect(reading).toEqual({ id: "live:m3", markdown: "The fix." });
    expect(dockModeOfReading(reading!.id)).toBe("reply");
  });
});

/** A stand-in for the controller: a reading lasts until the test ends it. */
function fakePlayer() {
  let state: Pick<ReadAloudState, "id" | "status"> = { id: null, status: "idle" };
  const listeners = new Set<() => void>();
  const publish = (next: typeof state) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const started: string[] = [];
  let finish: (() => void) | null = null;
  return {
    started,
    end: () => finish?.(),
    publish,
    player: {
      start: (reading: VoiceReading) =>
        new Promise<void>((resolve) => {
          finish?.();
          started.push(reading.id);
          publish({ id: reading.id, status: "playing" });
          finish = () => {
            finish = null;
            publish({ id: null, status: "idle" });
            resolve();
          };
        }),
      stop: () => finish?.(),
      getSnapshot: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  };
}

/** Lets every pending promise step run; the fakes settle on microtasks, never on the clock. */
const settle = async () => {
  for (let step = 0; step < 50; step += 1) await Promise.resolve();
};

describe("createLiveVoiceQueue", () => {
  it("plays two completions that arrive together, one after the other", async () => {
    const fake = fakePlayer();
    const queue = createLiveVoiceQueue(fake.player);
    queue.enqueue({ id: "say:a", markdown: "First." });
    queue.enqueue({ id: "say:b", markdown: "Second." });
    await settle();
    expect(fake.started).toEqual(["say:a"]);
    fake.end();
    await settle();
    expect(fake.started).toEqual(["say:a", "say:b"]);
    fake.end();
    await settle();
    expect(queue.waiting()).toBe(0);
  });

  it("waits for what the user is already playing", async () => {
    const fake = fakePlayer();
    fake.publish({ id: "say:mine", status: "playing" });
    const queue = createLiveVoiceQueue(fake.player);
    queue.enqueue({ id: "say:live", markdown: "Live." });
    await settle();
    expect(fake.started).toEqual([]);
    fake.publish({ id: null, status: "idle" });
    await settle();
    expect(fake.started).toEqual(["say:live"]);
  });

  it("gives way when the user starts something else over it", async () => {
    const fake = fakePlayer();
    const queue = createLiveVoiceQueue(fake.player);
    queue.enqueue({ id: "say:a", markdown: "First." });
    queue.enqueue({ id: "say:b", markdown: "Second." });
    await settle();
    // the user's own reading replaces the live one, as an interrupt does
    void fake.player.start({ id: "env:t:reply", markdown: "Mine." });
    await settle();
    expect(queue.waiting()).toBe(0);
    expect(fake.started).toEqual(["say:a", "env:t:reply"]);
  });
});

describe("migrateVoiceRate", () => {
  function storage(value: string | null) {
    const items = new Map<string, string>();
    if (value !== null) items.set(LEGACY_VOICE_RATE_KEY, value);
    return {
      items,
      getItem: (key: string) => items.get(key) ?? null,
      removeItem: (key: string) => void items.delete(key),
    };
  }

  it("moves the saved speed into settings once, then finds nothing", async () => {
    const saved: number[] = [];
    const store = storage(JSON.stringify({ state: { rate: 1.35 }, version: 1 }));
    const save = async (speed: number) => void saved.push(speed);
    expect(await migrateVoiceRate(store, save)).toBe(1.35);
    expect(store.items.has(LEGACY_VOICE_RATE_KEY)).toBe(false);
    expect(await migrateVoiceRate(store, save)).toBeNull();
    expect(saved).toEqual([1.35]);
  });

  it("drops a broken entry without saving", async () => {
    const saved: number[] = [];
    const store = storage("{not json");
    expect(await migrateVoiceRate(store, async (speed) => void saved.push(speed))).toBeNull();
    expect(saved).toEqual([]);
    expect(store.items.size).toBe(0);
  });

  it("keeps the speed on the slider's grid and inside the settings' range", () => {
    expect(clampVoiceSpeed(1.234)).toBe(1.25);
    expect(clampVoiceSpeed(3)).toBe(1.5);
    expect(clampVoiceSpeed(0.2)).toBe(0.7);
    expect(clampVoiceSpeed("fast")).toBe(1);
  });
});

describe("resolveDockView", () => {
  const none = { hasSummary: false, hasWarmup: false, hasReply: false, reading: null };

  it("offers what the thread has, the summary first", () => {
    expect(resolveDockView({ ...none, hasSummary: true, hasReply: true, selected: null })).toEqual({
      modes: ["summary", "reply"],
      mode: "summary",
    });
  });

  it("keeps the pick while it is offered, else falls back", () => {
    const input = { ...none, hasSummary: true, hasWarmup: true, hasReply: true };
    expect(resolveDockView({ ...input, selected: "warmup" }).mode).toBe("warmup");
    expect(resolveDockView({ ...input, hasWarmup: false, selected: "warmup" }).mode).toBe(
      "summary",
    );
  });

  it("offers a reply being read even when the thread has none of its own", () => {
    expect(
      resolveDockView({
        ...none,
        reading: { id: "other:thread:m", status: "playing" },
        selected: null,
      }),
    ).toEqual({ modes: ["reply"], mode: "reply" });
    expect(resolveDockView({ ...none, selected: null })).toEqual({ modes: [], mode: null });
  });
});

describe("dockMorphTracks", () => {
  const tab = { left: -24, top: 10, right: -8, bottom: 58 };
  const dock = { left: 22, top: -90, right: 700, bottom: 17 };

  it("moves every edge from the tab to the dock, the top edge first and the left edge last", () => {
    const tracks = dockMorphTracks(tab, dock, "unfold");
    expect(tracks.map(({ edge, from, to }) => [edge, from, to])).toEqual([
      ["top", 10, -90],
      ["bottom", 58, 17],
      ["right", -8, 700],
      ["left", -24, 22],
    ]);
    const byEdge = Object.fromEntries(tracks.map((track) => [track.edge, track]));
    expect(byEdge.top!.delay).toBe(0);
    expect(byEdge.left!.delay).toBeGreaterThan(byEdge.right!.delay);
    for (const track of tracks)
      expect(track.delay + track.duration).toBeLessThanOrEqual(DOCK_MORPH_MS + 1);
  });

  it("folds as the unfold mirrored in time, after the crossfade into the shell", () => {
    const unfold = dockMorphTracks(tab, dock, "unfold");
    const fold = dockMorphTracks(tab, dock, "fold");
    for (const [index, track] of fold.entries()) {
      const forward = unfold[index]!;
      expect([track.from, track.to]).toEqual([forward.to, forward.from]);
      expect(track.duration).toBe(forward.duration);
      // an edge that starts late unfolding finishes early folding
      expect(track.delay - DOCK_MORPH_FADE_MS).toBe(
        DOCK_MORPH_MS - forward.delay - forward.duration,
      );
    }
    expect(fold.find((track) => track.edge === "top")!.easing).toBe("cubic-bezier(0.8, 0, 0.7, 1)");
  });
});
