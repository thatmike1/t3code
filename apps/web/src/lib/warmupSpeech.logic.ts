/**
 * A warm-up's short Markdown as blocks of styled words plus the plain text read aloud. Each
 * spoken word carries its offset in that text, which is where the read-aloud controller reports
 * it, so the voice dock can light the word being read and read from a clicked one.
 */

import { isSpeakableSentence } from "./claudeVoice";

export type WarmupStyle = "plain" | "bold" | "code";

export interface WarmupWordPart {
  readonly text: string;
  readonly style: WarmupStyle;
}

export interface WarmupWord {
  readonly parts: ReadonlyArray<WarmupWordPart>;
  /** Offset in the spoken text; null for a word that is not read. */
  readonly offset: number | null;
}

export interface WarmupBlock {
  readonly kind: "line" | "item" | "code";
  /** List nesting, 0 for top-level items and plain lines. */
  readonly depth: number;
  /** Whether a blank line came before it, so the panel spaces paragraphs apart. */
  readonly gapBefore: boolean;
  readonly words: ReadonlyArray<WarmupWord>;
}

export interface WarmupSpeech {
  readonly blocks: ReadonlyArray<WarmupBlock>;
  /** What is read aloud: one line per block, no Markdown. */
  readonly spoken: string;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}#{1,6}\s+/;
const LIST_ITEM = /^(\s*)(?:[-*+]|\d+[.)])\s+/;
const QUOTE = /^ {0,3}>\s?/;
// inline markup, longest marker first: code, bold, italic, links
const INLINE =
  /(`+)([^`]+?)\1|\*\*([^*]+?)\*\*|__([^_]+?)__|\*([^*\s][^*]*?)\*|(?<![\p{L}\p{N}])_([^_\s][^_]*?)_(?![\p{L}\p{N}])|!?\[([^\]]*)\]\([^)]*\)/gu;

/** A line's text split into runs by inline markup, the markers themselves dropped. */
function inlineRuns(line: string, base: WarmupStyle): WarmupWordPart[] {
  const runs: WarmupWordPart[] = [];
  let last = 0;
  for (const match of line.matchAll(INLINE)) {
    const at = match.index ?? 0;
    if (at > last) runs.push({ text: line.slice(last, at), style: base });
    const [, , code, bold, boldUnderscore, italic, italicUnderscore, link] = match;
    if (code !== undefined) runs.push({ text: code, style: "code" });
    else if (bold !== undefined || boldUnderscore !== undefined)
      runs.push(...inlineRuns(bold ?? boldUnderscore ?? "", "bold"));
    else if (italic !== undefined || italicUnderscore !== undefined)
      runs.push(...inlineRuns(italic ?? italicUnderscore ?? "", base));
    else runs.push(...inlineRuns(link ?? "", base));
    last = at + match[0].length;
  }
  if (last < line.length) runs.push({ text: line.slice(last), style: base });
  return runs;
}

/** Runs to whitespace-separated words; a word may span runs, as in `name`, with a plain comma. */
function runsToWords(runs: ReadonlyArray<WarmupWordPart>): WarmupWordPart[][] {
  const words: WarmupWordPart[][] = [];
  let current: WarmupWordPart[] = [];
  for (const run of runs) {
    const pieces = run.text.split(/(\s+)/);
    for (const piece of pieces) {
      if (piece.length === 0) continue;
      if (/^\s+$/.test(piece)) {
        if (current.length > 0) words.push(current);
        current = [];
      } else {
        current.push({ text: piece, style: run.style });
      }
    }
  }
  if (current.length > 0) words.push(current);
  return words;
}

function wordText(parts: ReadonlyArray<WarmupWordPart>): string {
  return parts.map((part) => part.text).join("");
}

/** Strips a warm-up's Markdown for speech; the same text the play button reads. */
export function warmupSpokenText(markdown: string): string {
  return parseWarmup(markdown).spoken;
}

export function parseWarmup(markdown: string): WarmupSpeech {
  const blocks: WarmupBlock[] = [];
  const spokenLines: string[] = [];
  // where the next spoken line starts in `spoken`
  let lineStart = 0;
  let gap = false;
  let fence: string | null = null;

  for (const raw of markdown.split("\n")) {
    const fenceMatch = FENCE.exec(raw);
    if (fence !== null || fenceMatch) {
      // fenced code is shown as is and never read, like the summary's
      if (fence === null) fence = fenceMatch![1]!;
      else if (fenceMatch && fenceMatch[1]!.startsWith(fence)) fence = null;
      else {
        const words = raw.trim().split(/\s+/).filter(Boolean);
        blocks.push({
          kind: "code",
          depth: 0,
          gapBefore: gap,
          words: words.map((text) => ({ parts: [{ text, style: "code" }], offset: null })),
        });
        gap = false;
      }
      continue;
    }
    if (raw.trim().length === 0 || /^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) {
      gap = blocks.length > 0;
      continue;
    }

    let line = raw.replace(QUOTE, "");
    let kind: WarmupBlock["kind"] = "line";
    let depth = 0;
    let base: WarmupStyle = "plain";
    const item = LIST_ITEM.exec(line);
    if (item) {
      kind = "item";
      depth = Math.floor(item[1]!.replace(/\t/g, "  ").length / 2);
      line = line.slice(item[0].length);
    } else if (HEADING.test(line)) {
      base = "bold";
      line = line.replace(HEADING, "").replace(/\s+#+\s*$/, "");
    }

    const parts = runsToWords(inlineRuns(line, base));
    const texts = parts.map(wordText);
    if (parts.length === 0) continue;
    const plain = texts.join(" ");
    const spoken = isSpeakableSentence(plain);
    let at = lineStart;
    blocks.push({
      kind,
      depth,
      gapBefore: gap,
      words: texts.map((text, index) => {
        const offset = spoken ? at : null;
        at += text.length + 1;
        return { parts: parts[index]!, offset };
      }),
    });
    gap = false;
    if (spoken) {
      // a line with no closing mark gets one, so the voice pauses between bullets
      const line = /[.!?…:;,]$/.test(plain) ? plain : `${plain}.`;
      spokenLines.push(line);
      lineStart += line.length + 1;
    }
  }

  return { blocks, spoken: spokenLines.join("\n") };
}
