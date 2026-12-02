import { describe, expect, it } from "@effect/vitest";

import {
  buildCavemanWarmupPrompt,
  CAVEMAN_WARMUP_SYSTEM_PROMPT,
  stripSayComments,
} from "./CavemanWarmup.ts";

describe("stripSayComments", () => {
  it("removes the say comment at the end of a reply", () => {
    expect(
      stripSayComments("Done.\n\nAll green.\n\n<!-- say: All green, nothing needs you. -->"),
    ).toBe("Done.\n\nAll green.");
  });

  it("removes several say comments and one left open while streaming", () => {
    expect(stripSayComments("A <!-- say: one -->\n\n\n\nB\n<!--say: two")).toBe("A \n\nB");
  });

  it("keeps other HTML comments and text without a say comment", () => {
    expect(stripSayComments("<!-- note -->Plain reply.")).toBe("<!-- note -->Plain reply.");
  });

  it("leaves nothing when the reply is only a say comment", () => {
    expect(stripSayComments("  <!-- say: hi -->  ")).toBe("");
  });
});

describe("buildCavemanWarmupPrompt", () => {
  it("states the reply's length and a limit of a fifth of it, as characters and lines", () => {
    const reply = "x".repeat(4000);
    const prompt = buildCavemanWarmupPrompt(reply);
    expect(prompt).toContain(
      "It is 4000 characters long; keep yours under 800 characters, at most 9 lines, each line under 15 words.",
    );
    expect(prompt).toContain(`<reply>\n${reply}\n</reply>`);
  });

  it("keeps a floor under the limit for a short reply", () => {
    expect(buildCavemanWarmupPrompt("short")).toContain("keep yours under 200 characters");
  });
});

describe("CAVEMAN_WARMUP_SYSTEM_PROMPT", () => {
  it("asks for bold labels, no invented questions and a quarter of the length", () => {
    expect(CAVEMAN_WARMUP_SYSTEM_PROMPT).toContain('bold the label ("**Why short:**"');
    expect(CAVEMAN_WARMUP_SYSTEM_PROMPT).toContain(
      "Never turn a statement or opinion into a question; only questions the original asks stay questions.",
    );
    expect(CAVEMAN_WARMUP_SYSTEM_PROMPT).toContain("a quarter of the original or less");
    expect(CAVEMAN_WARMUP_SYSTEM_PROMPT).toContain(
      "No headings (never start a line with #), tables",
    );
  });

  it("embeds the caveman voice definition", () => {
    expect(CAVEMAN_WARMUP_SYSTEM_PROMPT).toContain("Respond terse like smart caveman.");
    expect(CAVEMAN_WARMUP_SYSTEM_PROMPT).toContain("## Pre-send check");
  });
});
