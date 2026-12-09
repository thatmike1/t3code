/**
 * Pure side of the voice dock above the composer: which reading is which, what the dock shows,
 * the shared reading speed and its move from the fork's old store, and the queue Live voice
 * reads finished replies through.
 */

import type { ReadAloudHighlight, ReadAloudState } from "@t3tools/client-runtime/read-aloud";

import {
  extractSay,
  LIVE_VOICE_FULL_TEXT_LIMIT,
  liveSpokenText,
  stripHtmlComments,
} from "./claudeVoice";

/** What the dock plays and shows: the spoken summary, the caveman warm-up, or the whole reply. */
export type VoiceDockMode = "summary" | "warmup" | "reply";

/** One thing the read-aloud controller reads: its reading id and the markdown it speaks. */
export interface VoiceReading {
  readonly id: string;
  readonly markdown: string;
}

const SAY_PREFIX = "say:";
const WARMUP_PREFIX = "warmup:";
const LIVE_PREFIX = "live:";

/** The summary's reading, apart from its reply's, so each lights its own words. */
export const sayReadingId = (messageId: string) => `${SAY_PREFIX}${messageId}`;
export const warmupReadingId = (messageId: string) => `${WARMUP_PREFIX}${messageId}`;
/** A long reply's first paragraph, read by Live voice when the reply has no summary. */
const liveReadingId = (messageId: string) => `${LIVE_PREFIX}${messageId}`;
/** The whole reply, under the id its speaker button and in-reply highlighting use. */
export const replyReadingId = (threadKey: string, messageId: string) => `${threadKey}:${messageId}`;

export function dockModeOfReading(id: string): VoiceDockMode {
  if (id.startsWith(SAY_PREFIX)) return "summary";
  if (id.startsWith(WARMUP_PREFIX)) return "warmup";
  return "reply";
}

export interface SaySummary {
  readonly messageId: string;
  readonly say: string;
}

interface VoiceMessage {
  readonly id: string;
  readonly text: string;
  readonly streaming: boolean;
}

/** The newest finished assistant message that carries a say part. */
export function latestSaySummary(messages: ReadonlyArray<VoiceMessage>): SaySummary | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.streaming) continue;
    const say = extractSay(message.text);
    if (say !== null) return { messageId: message.id, say };
  }
  return null;
}

/** The newest finished assistant message with something to read. */
export function latestReply(
  messages: ReadonlyArray<VoiceMessage>,
): { readonly messageId: string; readonly text: string } | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (!message.streaming && message.text.trim().length > 0)
      return { messageId: message.id, text: message.text };
  }
  return null;
}

/** A word of a plain text the dock shows, with its offset in that text. */
export interface DockWord {
  readonly text: string;
  readonly start: number;
}

export function dockWords(text: string): DockWord[] {
  return [...text.matchAll(/\S+/g)].map((match) => ({ text: match[0], start: match.index }));
}

/** How a word reads against the word being spoken at `spokenAt` (null when nothing is). */
export function wordReadState(
  start: number,
  spokenAt: number | null,
  end: number,
): "idle" | "read" | "current" | "ahead" {
  if (spokenAt === null) return "idle";
  if (spokenAt >= start && spokenAt < end) return "current";
  return start < spokenAt ? "read" : "ahead";
}

export interface DockViewInput {
  readonly hasSummary: boolean;
  readonly hasWarmup: boolean;
  readonly hasReply: boolean;
  /** The reading in progress, when there is one. */
  readonly reading: Pick<ReadAloudState, "id" | "status"> | null;
  readonly selected: VoiceDockMode | null;
}

export interface DockView {
  /** The switch's choices, in its order; empty hides the dock. */
  readonly modes: ReadonlyArray<VoiceDockMode>;
  readonly mode: VoiceDockMode | null;
}

/**
 * What the dock offers: the summary when the newest reply has one, the warm-up once it is open,
 * the whole reply when there is one or one is being read. The choice falls back in that order.
 */
export function resolveDockView(input: DockViewInput): DockView {
  const active =
    input.reading !== null &&
    input.reading.id !== null &&
    (input.reading.status === "loading" ||
      input.reading.status === "playing" ||
      input.reading.status === "paused");
  const readingMode = active ? dockModeOfReading(input.reading!.id!) : null;
  const modes: VoiceDockMode[] = [];
  if (input.hasSummary || readingMode === "summary") modes.push("summary");
  if (input.hasWarmup || readingMode === "warmup") modes.push("warmup");
  if (input.hasReply || readingMode === "reply") modes.push("reply");
  const mode =
    input.selected !== null && modes.includes(input.selected) ? input.selected : (modes[0] ?? null);
  return { modes, mode };
}

// the speed range the read-aloud settings allow, on the fork's 0.05 grid
export const VOICE_SPEED_MIN = 0.7;
export const VOICE_SPEED_MAX = 1.5;
export const VOICE_SPEED_STEP = 0.05;

/** Any value to a speed on the slider's grid; junk reads as 1. */
export function clampVoiceSpeed(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  const bounded = Math.min(VOICE_SPEED_MAX, Math.max(VOICE_SPEED_MIN, value));
  const steps = Math.round((bounded - VOICE_SPEED_MIN) / VOICE_SPEED_STEP);
  return Number((VOICE_SPEED_MIN + steps * VOICE_SPEED_STEP).toFixed(2));
}

/** Where the fork kept the reading speed before the dock read it from client settings. */
export const LEGACY_VOICE_RATE_KEY = "t3code:voice-rate:v1";

/**
 * Moves the speed saved by the fork's old speed store into read-aloud settings, once: the old
 * entry is removed only after the speed is saved, so a failed write leaves it for the next run.
 * `save` must reject when the write fails.
 */
export async function migrateVoiceRate(
  storage: Pick<Storage, "getItem" | "removeItem">,
  save: (speed: number) => Promise<void>,
): Promise<number | null> {
  const raw = storage.getItem(LEGACY_VOICE_RATE_KEY);
  if (raw === null) return null;
  let rate: unknown;
  try {
    rate = (JSON.parse(raw) as { state?: { rate?: unknown } } | null)?.state?.rate;
  } catch {
    rate = undefined;
  }
  const speed = typeof rate === "number" && Number.isFinite(rate) ? clampVoiceSpeed(rate) : null;
  if (speed !== null) await save(speed);
  storage.removeItem(LEGACY_VOICE_RATE_KEY);
  return speed;
}

/**
 * What Live voice reads for a finished reply: its summary when it has one; a short reply whole,
 * under the reply's own id so its words light up in the thread; a long one only to its first
 * paragraph.
 */
export function liveVoiceReading(
  message: { readonly id: string; readonly text: string },
  threadKey: string,
): VoiceReading | null {
  const say = extractSay(message.text);
  if (say !== null) return { id: sayReadingId(message.id), markdown: say };
  const spoken = liveSpokenText(message.text);
  if (spoken.length === 0) return null;
  const whole = stripHtmlComments(message.text).trim();
  if (whole.length <= LIVE_VOICE_FULL_TEXT_LIMIT)
    return { id: replyReadingId(threadKey, message.id), markdown: message.text };
  return { id: liveReadingId(message.id), markdown: spoken };
}

/** The part of the read-aloud controller the Live voice queue drives. */
export interface LiveVoicePlayer {
  /** Reads one; settles when it ends, stops, fails, or another reading replaces it. */
  readonly start: (reading: VoiceReading) => Promise<void>;
  readonly stop: () => void;
  readonly getSnapshot: () => Pick<ReadAloudState, "id" | "status">;
  readonly subscribe: (listener: () => void) => () => void;
}

const busy = (state: Pick<ReadAloudState, "status">) =>
  state.status === "loading" || state.status === "playing" || state.status === "paused";

/**
 * Finished replies wait their turn: each is read after the one before it, and after whatever the
 * user is already playing. Starting something else over a Live voice reading drops the queue,
 * as an interrupt always has.
 */
export function createLiveVoiceQueue(player: LiveVoicePlayer) {
  let queue: VoiceReading[] = [];
  let running = false;
  let currentId: string | null = null;
  const idle = () =>
    new Promise<void>((resolve) => {
      if (!busy(player.getSnapshot())) return resolve();
      const unsubscribe = player.subscribe(() => {
        if (busy(player.getSnapshot())) return;
        unsubscribe();
        resolve();
      });
    });
  const run = async () => {
    running = true;
    try {
      while (queue.length > 0) {
        await idle();
        const reading = queue.shift();
        if (reading === undefined) break;
        currentId = reading.id;
        await player.start(reading).catch(() => undefined);
        currentId = null;
        const after = player.getSnapshot();
        if (after.id !== null && after.id !== reading.id && busy(after)) queue = [];
      }
    } finally {
      running = false;
    }
  };
  return {
    enqueue(reading: VoiceReading) {
      queue.push(reading);
      if (!running) void run();
    },
    /** Drops what waits and stops a Live voice reading in progress. */
    stop() {
      queue = [];
      if (currentId !== null && player.getSnapshot().id === currentId) player.stop();
    },
    /** Drops what waits; the reading in progress plays on. */
    clear() {
      queue = [];
    },
    waiting: () => queue.length,
  };
}

/** The part of the read-aloud controller that says what is read and which word it is on. */
export interface ReadingProgress {
  readonly getSnapshot: () => Pick<ReadAloudState, "id" | "status">;
  readonly subscribe: (listener: () => void) => () => void;
  readonly getHighlight: () => Pick<ReadAloudHighlight, "id" | "word"> | null;
  readonly subscribeHighlight: (listener: () => void) => () => void;
}

/**
 * Remembers the last word each reading spoke and keeps it when the reading fails partway, so
 * playing that reading again picks up at the word instead of the top.
 */
export function trackFailedReadings(player: ReadingProgress) {
  let last: { readonly id: string; readonly from: number } | null = null;
  let failed: { readonly id: string; readonly from: number } | null = null;
  let status: ReadAloudState["status"] = player.getSnapshot().status;
  player.subscribeHighlight(() => {
    const highlight = player.getHighlight();
    if (highlight) last = { id: highlight.id, from: highlight.word.start };
  });
  player.subscribe(() => {
    const state = player.getSnapshot();
    const startedNow = (status === "idle" || status === "error") && busy(state);
    status = state.status;
    if (state.status === "error") failed = last?.id === state.id ? last : null;
    else if (startedNow) {
      // a new reading, or this one again: its words so far come from now on
      failed = null;
      last = null;
    }
  });
  return {
    /** Where reading `id` stopped when it failed; undefined when it did not. */
    resumeAt: (id: string) => (failed?.id === id ? failed.from : undefined),
  };
}

/** A box in the composer's own coordinates: x to the right and y down from its top-left corner. */
export interface DockBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export type DockEdge = keyof DockBox;

/** One edge's move, in milliseconds from the moment the morph starts. */
export interface DockEdgeTrack {
  readonly edge: DockEdge;
  readonly from: number;
  readonly to: number;
  readonly delay: number;
  readonly duration: number;
  readonly easing: string;
}

/** How long the edges move, and the crossfade between the travelling shell and the dock itself. */
export const DOCK_MORPH_MS = 520;
export const DOCK_MORPH_FADE_MS = 120;

type Bezier = readonly [number, number, number, number];

// each edge runs on its own slice of the morph: the tab climbs first, top edge leading so it keeps
// its length, then its right edge rolls over the composer's corner and sweeps along the top, and
// the left edge follows last
const EDGE_TIMING: Record<DockEdge, { start: number; length: number; curve: Bezier }> = {
  top: { start: 0, length: 1, curve: [0.3, 0, 0.2, 1] },
  bottom: { start: 0, length: 0.55, curve: [0.5, 0, 0.3, 1] },
  right: { start: 0.16, length: 0.84, curve: [0.55, 0, 0.15, 1] },
  left: { start: 0.32, length: 0.68, curve: [0.45, 0, 0.25, 1] },
};

const bezier = ([x1, y1, x2, y2]: Bezier) => `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`;

/** The top edge's curve, for what moves with it: the dock's slot and the shell's corners. */
export const DOCK_MORPH_EASING = bezier(EDGE_TIMING.top.curve);
// the same curve played backwards, so a fold retraces the unfold exactly
const reversed = ([x1, y1, x2, y2]: Bezier): Bezier => [1 - x2, 1 - y2, 1 - x1, 1 - y1];

/**
 * The edge moves that carry the folded tab up the composer's left edge, round its top-left
 * corner and out into the open dock, or, folding, the same moves mirrored in time. A fold first
 * crossfades the dock into the shell, so its edges wait {@link DOCK_MORPH_FADE_MS}.
 */
export function dockMorphTracks(
  tab: DockBox,
  dock: DockBox,
  direction: "unfold" | "fold",
): DockEdgeTrack[] {
  return (Object.keys(EDGE_TIMING) as DockEdge[]).map((edge) => {
    const { start, length, curve } = EDGE_TIMING[edge];
    const duration = Math.round(length * DOCK_MORPH_MS);
    if (direction === "unfold")
      return {
        edge,
        from: tab[edge],
        to: dock[edge],
        delay: Math.round(start * DOCK_MORPH_MS),
        duration,
        easing: bezier(curve),
      };
    return {
      edge,
      from: dock[edge],
      to: tab[edge],
      delay: DOCK_MORPH_FADE_MS + Math.round((1 - start - length) * DOCK_MORPH_MS),
      duration,
      easing: bezier(reversed(curve)),
    };
  });
}
