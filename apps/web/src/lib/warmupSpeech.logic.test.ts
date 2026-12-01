import { describe, expect, it } from "vite-plus/test";

import { sayWords } from "./sayStrip.logic";
import { parseWarmup, warmupSpokenText } from "./warmupSpeech.logic";

const SAMPLE = `**Done, pushed to \`chertik-lab\`.** Čert now stocky, shaggy, horned. Mike decides if OK.

**What changed:**
- **Body:** stocky. Big round head, short neck.
- **Grounding bug:** leg targets lifted him 12 cm. Fixed
  - nested _detail_ here

**Mike decides:**
1. **Height:** **1.4 m**. Change \`"height"\` in \`MACRO\` if taller wanted.
2. **Mop:** round shaggy crown right, or curlier?

# Where
See [the notes](https://example.com/notes) — then stop.`;

function spokenIndices(markdown: string): number[] {
  return parseWarmup(markdown)
    .blocks.flatMap((block) => block.words)
    .flatMap((word) => (word.index === null ? [] : [word.index]));
}

describe("warmupSpokenText", () => {
  it("drops bold markers, backticks, list markers, headings and link targets", () => {
    const spoken = warmupSpokenText(SAMPLE);
    expect(spoken).not.toMatch(/[*`#]/);
    expect(spoken).not.toContain("https://");
    expect(spoken).toContain("Done, pushed to chertik-lab. Čert now stocky");
    expect(spoken).toContain('Height: 1.4 m. Change "height" in MACRO if taller wanted.');
    expect(spoken).toContain("See the notes — then stop.");
    expect(spoken.split("\n")).toContain("Where.");
  });

  it("closes a line that has no closing mark, so bullets do not run together", () => {
    expect(warmupSpokenText("- Fixed\n- nested _detail_ here")).toBe("Fixed.\nnested detail here.");
  });

  it("leaves snake_case and lone asterisks as they are", () => {
    expect(warmupSpokenText("set max_tokens to 5 * 2")).toBe("set max_tokens to 5 * 2.");
  });

  it("never reads fenced code", () => {
    expect(warmupSpokenText("Run this:\n```\npnpm build\n```\nThen go.")).toBe(
      "Run this:\nThen go.",
    );
  });
});

describe("parseWarmup", () => {
  it("numbers every spoken word exactly as the player counts them", () => {
    const { spoken } = parseWarmup(SAMPLE);
    const indices = spokenIndices(SAMPLE);
    expect(indices).toEqual(sayWords(spoken).map((_, index) => index));
  });

  it("keeps bold and code looks on the words", () => {
    const first = parseWarmup(SAMPLE).blocks[0]!;
    expect(first.words[0]!.parts).toEqual([{ text: "Done,", style: "bold" }]);
    expect(first.words[3]!.parts).toEqual([
      { text: "chertik-lab", style: "code" },
      { text: ".", style: "bold" },
    ]);
    expect(first.words[4]!.parts[0]!.style).toBe("plain");
  });

  it("marks list items, their depth and paragraph gaps", () => {
    const blocks = parseWarmup(SAMPLE).blocks;
    expect(blocks.map((block) => [block.kind, block.depth, block.gapBefore])).toEqual([
      ["line", 0, false],
      ["line", 0, true],
      ["item", 0, false],
      ["item", 0, false],
      ["item", 1, false],
      ["line", 0, true],
      ["item", 0, false],
      ["item", 0, false],
      ["line", 0, true],
      ["line", 0, false],
    ]);
  });

  it("does not count a sentence with no words, which the player skips the player skips", () => {
    const parsed = parseWarmup("First part. … Second part.");
    const words = parsed.blocks[0]!.words;
    expect(words.map((word) => word.index)).toEqual([0, 1, null, 2, 3]);
    expect(sayWords(parsed.spoken)).toEqual(["First", "part.", "Second", "part."]);
  });
});
