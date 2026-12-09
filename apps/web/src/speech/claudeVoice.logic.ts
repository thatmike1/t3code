/**
 * Pure side of the Claude voice, the speech service on this device (127.0.0.1:1357): how the
 * controller's spoken text is cut into short clips, and where each clip's word timings land in
 * that text. The service normalises what it is sent and caps a request at 4,000 characters, so a
 * reply is read as many short clips whose words map back to the controller's offsets.
 */

/** The first clip stays short so speech starts within about half a second. */
export const CLAUDE_VOICE_FIRST_CHUNK_CHARS = 200;
/** Every later clip; far under the service's 4,000-character cap. */
export const CLAUDE_VOICE_CHUNK_CHARS = 350;

/** A stretch of the spoken text sent as one clip; `start` is its offset in that text. */
export interface SpokenChunk {
  readonly start: number;
  readonly text: string;
}

/** A word of a clip with when it starts in the clip's audio; offsets are in the clip's text. */
export interface TimedWord {
  readonly start: number;
  readonly end: number;
  readonly startSeconds: number;
}

export type WordTimings = ReadonlyArray<readonly [number, number]>;

const SPEAKABLE = /[\p{L}\p{N}]/u;

/** Sentences of `text` with their offsets, cut after . ! ? … and at line ends. */
function sentences(text: string): SpokenChunk[] {
  const found: SpokenChunk[] = [];
  for (const match of text.matchAll(/[^\n]+/g)) {
    const line = match[0];
    let from = 0;
    for (const end of line.matchAll(/[.!?…]["')\]]*\s+(?=\S)/gu)) {
      const to = end.index + end[0].length;
      found.push({ start: match.index + from, text: line.slice(from, to) });
      from = to;
    }
    found.push({ start: match.index + from, text: line.slice(from) });
  }
  return found
    .map((sentence) => {
      const lead = sentence.text.length - sentence.text.trimStart().length;
      return { start: sentence.start + lead, text: sentence.text.trim() };
    })
    .filter((sentence) => sentence.text.length > 0);
}

/** A sentence longer than `max` in pieces, cut after a comma, semicolon or colon, else a space. */
function splitLong(sentence: SpokenChunk, max: number): SpokenChunk[] {
  const parts: SpokenChunk[] = [];
  let rest = sentence;
  while (rest.text.length > max) {
    const window = rest.text.slice(0, max);
    const pause = Math.max(
      window.lastIndexOf(", "),
      window.lastIndexOf("; "),
      window.lastIndexOf(": "),
    );
    const space = window.lastIndexOf(" ");
    const cut = pause > max / 3 ? pause + 1 : space > 0 ? space : max;
    parts.push({ start: rest.start, text: rest.text.slice(0, cut).trimEnd() });
    const tail = rest.text.slice(cut);
    const lead = tail.length - tail.trimStart().length;
    rest = { start: rest.start + cut + lead, text: tail.trimStart() };
  }
  if (rest.text.length > 0) parts.push(rest);
  return parts;
}

/**
 * The spoken text as sentence-aligned clips: the first short, later ones up to
 * {@link CLAUDE_VOICE_CHUNK_CHARS}. A clip holds whole sentences, keeps its offset in the text,
 * and always has a letter or digit in it, because the service rejects text with nothing to say.
 */
export function chunkSpokenText(text: string): SpokenChunk[] {
  const chunks: SpokenChunk[] = [];
  let current: SpokenChunk | null = null;
  const limit = () =>
    chunks.length === 0 ? CLAUDE_VOICE_FIRST_CHUNK_CHARS : CLAUDE_VOICE_CHUNK_CHARS;
  const flush = () => {
    if (current !== null && SPEAKABLE.test(current.text)) chunks.push(current);
    current = null;
  };
  for (const sentence of sentences(text)) {
    for (const piece of splitLong(sentence, CLAUDE_VOICE_CHUNK_CHARS)) {
      if (current === null) current = piece;
      else {
        const joined: string = text.slice(current.start, piece.start + piece.text.length);
        if (joined.length <= limit()) current = { start: current.start, text: joined };
        else {
          flush();
          current = piece;
        }
      }
      if (current.text.length >= limit()) flush();
    }
  }
  flush();
  return chunks;
}

/** Reads the service's `X-Word-Timings` header; null when absent or malformed. */
export function parseWordTimings(header: string | null): WordTimings | null {
  if (!header) return null;
  try {
    const parsed: unknown = JSON.parse(header);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const timings: Array<readonly [number, number]> = [];
    for (const pair of parsed) {
      if (!Array.isArray(pair) || pair.length !== 2) return null;
      const [start, end] = pair;
      if (typeof start !== "number" || typeof end !== "number") return null;
      if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
      timings.push([start, end]);
    }
    return timings;
  } catch {
    return null;
  }
}

/** A word as the service times it, with the stretch of the sent text it came from. */
export interface ServiceWord {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

// a character of normalised text and the offset in the sent text it came from; -1 for spaces
interface Traced {
  readonly char: string;
  readonly source: number;
}

/**
 * Runs one substitution of the service's normalisation over traced text. `keep` names the capture
 * group whose characters stay with their offsets; otherwise `insert` replaces the match, its
 * characters traced to where the match began.
 */
function substitute(
  traced: Traced[],
  pattern: RegExp,
  replacement: { readonly keep: 1 } | { readonly insert: string },
): Traced[] {
  const text = traced.map((entry) => entry.char).join("");
  const out: Traced[] = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    out.push(...traced.slice(at, match.index));
    if ("keep" in replacement) {
      const group = match[1] ?? "";
      const from = match.index + match[0].indexOf(group);
      out.push(...traced.slice(from, from + group.length));
    } else {
      const source = traced[match.index]?.source ?? -1;
      for (const char of replacement.insert)
        out.push({ char, source: /\s/.test(char) ? -1 : source });
    }
    at = match.index + match[0].length;
  }
  out.push(...traced.slice(at));
  return out;
}

/**
 * The words the service times for `text`, each traced to the part of `text` it came from.
 * Mirrors `speakable()` in projects/claude-voice/serve.py: code fences dropped, backticks,
 * link and image syntax unwrapped, an address read as "a link", markdown marks read as spaces.
 */
export function serviceWords(text: string): ServiceWord[] {
  // one entry per UTF-16 unit, so match offsets in the joined text index the array
  let traced: Traced[] = Array.from({ length: text.length }, (_, index) => ({
    char: text[index]!,
    source: index,
  }));
  traced = substitute(traced, /```[\s\S]*?```/g, { insert: " " });
  traced = substitute(traced, /`([^`]*)`/g, { keep: 1 });
  traced = substitute(traced, /!\[[^\]]*\]\([^)]*\)/g, { insert: " " });
  traced = substitute(traced, /\[([^\]]+)\]\([^)]*\)/g, { keep: 1 });
  traced = substitute(traced, /https?:\/\/\S+/g, { insert: "a link" });
  traced = substitute(traced, /[*_#>|]+/g, { insert: " " });
  const words: ServiceWord[] = [];
  let current: Traced[] = [];
  const flush = () => {
    if (current.length === 0) return;
    const sources = current.map((entry) => entry.source).filter((source) => source >= 0);
    const last = current.at(-1)!;
    words.push({
      text: current.map((entry) => entry.char).join(""),
      start: Math.min(...sources),
      end: Math.max(...sources) + last.char.length,
    });
    current = [];
  };
  for (const entry of traced) {
    if (/\s/.test(entry.char)) flush();
    else current.push(entry);
  }
  flush();
  return words;
}

// the voice pauses after punctuation, so those words weigh more in an estimate
function wordWeight(word: string): number {
  const base = word.length + 1;
  if (/[.!?…]["')\]]*$/.test(word)) return base + 6;
  if (/[,;:]["')\]]*$/.test(word)) return base + 3;
  return base;
}

/**
 * When each word of a clip starts: with the first timed word traced to it (see
 * {@link serviceWords}), or the next one when the service drops it. Unexpected timing counts are
 * spread in order; without timings, word lengths estimate it over `duration`.
 */
export function timeChunkWords(
  chunk: string,
  timings: WordTimings | null,
  duration: number,
): TimedWord[] {
  const words = [...chunk.matchAll(/\S+/g)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    text: match[0],
  }));
  if (words.length === 0) return [];
  let starts: number[];
  const timed = timings !== null && timings.length > 0 ? serviceWords(chunk) : [];
  if (timings !== null && timings.length > 0 && timed.length === timings.length) {
    let cursor = 0;
    starts = words.map((word) => {
      // the first timed word that ends inside or after this one: its own, or the next one's
      while (cursor < timed.length - 1 && timed[cursor]!.end <= word.start) cursor += 1;
      return timings[cursor]![0];
    });
  } else if (timings !== null && timings.length > 0) {
    starts = words.map(
      (_, index) => timings[Math.floor((index * timings.length) / words.length)]![0],
    );
  } else {
    const seconds = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const weights = words.map((word) => wordWeight(word.text));
    const sum = weights.reduce((all, weight) => all + weight, 0);
    let elapsed = 0;
    starts = weights.map((weight) => {
      const start = (elapsed / sum) * seconds;
      elapsed += weight;
      return start;
    });
  }
  let floor = 0;
  return words.map((word, index) => {
    floor = Math.max(floor, starts[index] ?? floor);
    return { start: word.start, end: word.end, startSeconds: floor };
  });
}

/** The word being spoken at `seconds`: the last one started, or -1 before the first. */
export function timedWordAt(words: ReadonlyArray<TimedWord>, seconds: number): number {
  let low = 0;
  let high = words.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (words[middle]!.startSeconds <= seconds + 0.02) {
      found = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

/** Which clip holds offset `at` of the text: the one around it, else the next one after it. */
export function chunkIndexAt(chunks: ReadonlyArray<SpokenChunk>, at: number): number {
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index]!;
    if (at < chunk.start + chunk.text.length) return index;
  }
  return -1;
}

/** The first word of a clip that ends after clip offset `at`; 0 when none does. */
export function wordIndexFrom(words: ReadonlyArray<TimedWord>, at: number): number {
  const index = words.findIndex((word) => word.end > at);
  return index === -1 ? 0 : index;
}
