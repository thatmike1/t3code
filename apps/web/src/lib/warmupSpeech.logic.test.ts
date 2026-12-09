import { describe, expect, it } from "vite-plus/test";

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
  it("places every spoken word at its offset in the spoken text", () => {
    const { spoken, blocks } = parseWarmup(SAMPLE);
    const words = blocks.flatMap((block) => block.words).filter((word) => word.offset !== null);
    for (const word of words) {
      const text = word.parts.map((part) => part.text).join("");
      expect(spoken.slice(word.offset!, word.offset! + text.length)).toBe(text);
    }
    expect(words.length).toBe(spoken.split(/\s+/).length);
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

  it("leaves a line with nothing to say unread", () => {
    const parsed = parseWarmup("First part. … Second part.\n\n—");
    expect(parsed.blocks[0]!.words.map((word) => word.offset)).toEqual([0, 6, 12, 14, 21]);
    expect(parsed.blocks[1]!.words.map((word) => word.offset)).toEqual([null]);
    expect(parsed.spoken).toBe("First part. … Second part.");
  });
});
