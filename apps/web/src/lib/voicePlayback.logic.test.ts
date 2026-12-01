import { describe, expect, it } from "vite-plus/test";

import { createMemoryStorage } from "./storage";
import { clampVoiceRate, formatVoiceRate, resolveGutterChrome } from "./voicePlayback.logic";
import { createVoiceRateStore, VOICE_RATE_STORAGE_KEY } from "../voiceRateStore";

describe("clampVoiceRate", () => {
  it("keeps speeds on the slider inside 1 to 1.5", () => {
    expect(clampVoiceRate(0.5)).toBe(1);
    expect(clampVoiceRate(1.25)).toBe(1.25);
    expect(clampVoiceRate(2)).toBe(1.5);
  });

  it("snaps to the 0.05 grid without float dust", () => {
    expect(clampVoiceRate(1.12)).toBe(1.1);
    expect(clampVoiceRate(1.13)).toBe(1.15);
    expect(clampVoiceRate(1 + 0.05 * 3)).toBe(1.15);
  });

  it("reads anything that is not a number as normal speed", () => {
    expect(clampVoiceRate(undefined)).toBe(1);
    expect(clampVoiceRate("1.3")).toBe(1);
    expect(clampVoiceRate(Number.NaN)).toBe(1);
    expect(clampVoiceRate(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it("formats the value shown beside the slider", () => {
    expect(formatVoiceRate(1.25)).toBe("1.25×");
    expect(formatVoiceRate(1)).toBe("1.00×");
  });
});

describe("voice rate store", () => {
  it("remembers the speed across a restart", async () => {
    const storage = createMemoryStorage();
    const first = createVoiceRateStore(() => storage);
    first.getState().setRate(1.35);
    expect(first.getState().rate).toBe(1.35);
    const second = createVoiceRateStore(() => storage);
    await second.persist.rehydrate();
    expect(second.getState().rate).toBe(1.35);
  });

  it("clamps what it stores and what it reads back", async () => {
    const storage = createMemoryStorage();
    const store = createVoiceRateStore(() => storage);
    store.getState().setRate(9);
    expect(store.getState().rate).toBe(1.5);
    storage.setItem(
      VOICE_RATE_STORAGE_KEY,
      JSON.stringify({ state: { rate: "fast" }, version: 1 }),
    );
    const reread = createVoiceRateStore(() => storage);
    await reread.persist.rehydrate();
    expect(reread.getState().rate).toBe(1);
  });
});

describe("resolveGutterChrome", () => {
  const open = { folded: false };
  const folded = { folded: true };

  it("leaves a lone summary unlabelled", () => {
    expect(resolveGutterChrome({ summary: open, warmup: null }).summaryLabel).toBe(false);
    expect(resolveGutterChrome({ summary: folded, warmup: null }).summaryLabel).toBe(false);
  });

  it("labels the summary whenever a warm-up shows beside it, folded or not", () => {
    expect(resolveGutterChrome({ summary: open, warmup: open }).summaryLabel).toBe(true);
    expect(resolveGutterChrome({ summary: folded, warmup: folded }).summaryLabel).toBe(true);
  });

  it("puts the slider in the summary's row when both are open", () => {
    expect(resolveGutterChrome({ summary: open, warmup: open }).speedIn).toBe("summary");
  });

  it("puts it in whichever single panel is open", () => {
    expect(resolveGutterChrome({ summary: folded, warmup: open }).speedIn).toBe("warmup");
    expect(resolveGutterChrome({ summary: null, warmup: open }).speedIn).toBe("warmup");
    expect(resolveGutterChrome({ summary: open, warmup: folded }).speedIn).toBe("summary");
  });

  it("hides it when everything is folded", () => {
    expect(resolveGutterChrome({ summary: folded, warmup: folded }).speedIn).toBe(null);
    expect(resolveGutterChrome({ summary: folded, warmup: null }).speedIn).toBe(null);
    expect(resolveGutterChrome({ summary: null, warmup: null }).speedIn).toBe(null);
  });
});
