import { describe, expect, it } from "vite-plus/test";

import {
  CAVEMAN_WARMUP_MIN_CHARS,
  type CavemanWarmupEntry,
  keptCavemanWarmups,
  offersCavemanWarmup,
} from "./cavemanWarmup.logic";

describe("offersCavemanWarmup", () => {
  it("offers it on a reply at the length gate and not just below it", () => {
    expect(offersCavemanWarmup("x".repeat(CAVEMAN_WARMUP_MIN_CHARS))).toBe(true);
    expect(offersCavemanWarmup("x".repeat(CAVEMAN_WARMUP_MIN_CHARS - 1))).toBe(false);
  });

  it("does not count the say comment towards the length", () => {
    const say = `<!-- say: ${"spoken ".repeat(100)}-->`;
    expect(offersCavemanWarmup(`${"x".repeat(1000)}\n\n${say}`)).toBe(false);
    expect(offersCavemanWarmup(`${"x".repeat(1600)}\n\n${say}`)).toBe(true);
  });
});

describe("keptCavemanWarmups", () => {
  const entry = (status: CavemanWarmupEntry["status"], finishedAt: number | null, text = "w") =>
    ({ status, text, error: null, startedAt: 0, firstTextMs: 10, finishedAt }) as const;

  it("keeps only finished warm-ups with text, the newest first up to the limit", () => {
    const kept = keptCavemanWarmups(
      {
        old: entry("done", 1),
        mid: entry("done", 2),
        new: entry("done", 3),
        running: entry("streaming", null),
        failed: entry("error", 4),
        empty: entry("done", 5, ""),
      },
      2,
    );
    expect(Object.keys(kept)).toEqual(["new", "mid"]);
  });
});
