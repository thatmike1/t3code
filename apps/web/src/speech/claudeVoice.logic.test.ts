import { describe, expect, it } from "vite-plus/test";

import {
  CLAUDE_VOICE_CHUNK_CHARS,
  CLAUDE_VOICE_FIRST_CHUNK_CHARS,
  chunkIndexAt,
  chunkSpokenText,
  parseWordTimings,
  serviceWords,
  timeChunkWords,
  timedWordAt,
} from "./claudeVoice.logic";

describe("chunkSpokenText", () => {
  it("keeps every clip's offset into the text and bounds its length", () => {
    const sentence = "This sentence is about forty characters.";
    const text = Array.from({ length: 60 }, () => sentence).join("\n");
    const chunks = chunkSpokenText(text);
    expect(chunks[0]!.text.length).toBeLessThanOrEqual(CLAUDE_VOICE_FIRST_CHUNK_CHARS);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(CLAUDE_VOICE_CHUNK_CHARS);
      expect(text.slice(chunk.start, chunk.start + chunk.text.length)).toBe(chunk.text);
    }
    // every word of the text is in exactly one clip
    const words = chunks.flatMap((chunk) => chunk.text.split(/\s+/));
    expect(words).toEqual(text.split(/\s+/));
  });

  it("cuts a sentence longer than a clip after a comma, else at a space", () => {
    const long = `${"word ".repeat(60).trim()}, ${"other ".repeat(60).trim()}.`;
    const chunks = chunkSpokenText(long);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(CLAUDE_VOICE_CHUNK_CHARS);
      expect(long.slice(chunk.start, chunk.start + chunk.text.length)).toBe(chunk.text);
    }
  });

  it("never sends a clip with nothing to say", () => {
    expect(chunkSpokenText("")).toEqual([]);
    expect(chunkSpokenText("—\n…")).toEqual([]);
  });

  it("finds the clip holding an offset, or the next one after it", () => {
    const chunks = [
      { start: 0, text: "One two." },
      { start: 9, text: "Three four." },
    ];
    expect(chunkIndexAt(chunks, 4)).toBe(0);
    expect(chunkIndexAt(chunks, 8)).toBe(1);
    expect(chunkIndexAt(chunks, 15)).toBe(1);
    expect(chunkIndexAt(chunks, 40)).toBe(-1);
  });
});

describe("timeChunkWords", () => {
  it("maps one service timing to each word, at the word's offset", () => {
    const words = timeChunkWords(
      "Hello there, friend.",
      [
        [0, 0.3],
        [0.35, 0.6],
        [0.7, 1.1],
      ],
      1.2,
    );
    expect(words).toEqual([
      { start: 0, end: 5, startSeconds: 0 },
      { start: 6, end: 12, startSeconds: 0.35 },
      { start: 13, end: 20, startSeconds: 0.7 },
    ]);
  });

  it("traces the service's words to the text, as its normalisation makes them", () => {
    const traced = (text: string) =>
      serviceWords(text).map((word) => [word.text, text.slice(word.start, word.end)]);
    expect(traced("see https://example.com/x now")).toEqual([
      ["see", "see"],
      ["a", "h"],
      ["link", "h"],
      ["now", "now"],
    ]);
    expect(traced("** a|b")).toEqual([
      ["a", "a"],
      ["b", "b"],
    ]);
    // link syntax reads as its label, inline code as its text, an image not at all
    expect(traced("Write [the docs](https://example.com/a) `x y` ![logo](l.png) end")).toEqual([
      ["Write", "Write"],
      ["the", "the"],
      ["docs", "docs"],
      ["x", "x"],
      ["y", "y"],
      ["end", "end"],
    ]);
    // "see" "a link" "now" -> four timed words; the address takes two, the bare mark none
    const words = timeChunkWords(
      "see https://example.com ** now",
      [
        [0, 0.2],
        [0.3, 0.4],
        [0.45, 0.6],
        [0.8, 1],
      ],
      1,
    );
    expect(words.map((word) => word.startSeconds)).toEqual([0, 0.3, 0.8, 0.8]);
    expect(words.map((word) => word.start)).toEqual([0, 4, 24, 27]);
  });

  it("spreads timings in order when the counts still differ", () => {
    const words = timeChunkWords(
      "one two three four",
      [
        [0, 0.5],
        [1, 1.5],
      ],
      2,
    );
    expect(words.map((word) => word.startSeconds)).toEqual([0, 0, 1, 1]);
  });

  it("estimates from word length without timings", () => {
    const words = timeChunkWords("a bb.", null, 2);
    expect(words[0]!.startSeconds).toBe(0);
    expect(words[1]!.startSeconds).toBeGreaterThan(0);
    expect(words[1]!.startSeconds).toBeLessThan(2);
  });

  it("finds the word spoken at a time", () => {
    const words = timeChunkWords(
      "a b c",
      [
        [0, 0.1],
        [0.5, 0.6],
        [1, 1.1],
      ],
      1.2,
    );
    expect(timedWordAt(words, 0.2)).toBe(0);
    expect(timedWordAt(words, 0.55)).toBe(1);
    expect(timedWordAt(words, 5)).toBe(2);
  });

  it("reads the header the service sends", () => {
    expect(parseWordTimings("[[0,0.2],[0.3,0.5]]")).toEqual([
      [0, 0.2],
      [0.3, 0.5],
    ]);
    expect(parseWordTimings("nope")).toBeNull();
    expect(parseWordTimings(null)).toBeNull();
  });
});
