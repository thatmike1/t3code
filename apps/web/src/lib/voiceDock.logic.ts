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

/** How long the dock takes to unfold out of its tab, or fold back in. */
export const DOCK_SNAKE_MS = 860;
/** The radius the band turns on round the composer's top-left corner, along its centre line. */
const DOCK_SNAKE_TURN = 22;

/**
 * The phases, as fractions of {@link DOCK_SNAKE_MS}: the band snakes out from behind the
 * composer, then the dock swells up out of it, starting just before the tail settles.
 */
export const DOCK_SNAKE_PHASES = {
  snake: [0, 0.68],
  swell: [0.62, 1],
} as const satisfies Record<string, readonly [number, number]>;

/** The swell's curve, for everything that rises with the dock (its slot and the rows above). */
export const DOCK_SWELL_EASING = "cubic-bezier(0.33, 1, 0.68, 1)";

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const phase = (t: number, [from, to]: readonly [number, number]) =>
  to === from ? 1 : Math.min(1, Math.max(0, (t - from) / (to - from)));

/** One moment of the band: how much of the path it covers, and where along it it starts. */
export interface DockSnakeFrame {
  readonly offset: number;
  readonly strokeDasharray: string;
  readonly strokeDashoffset: string;
}

export interface DockSnake {
  /** The band's centre line: up from the tab, round the corner, along the composer's top edge. */
  readonly path: string;
  /** The band's thickness, the tab's width. */
  readonly width: number;
  /** The stroke dash at sampled moments of the whole unfold, for a linear keyframe track. */
  readonly frames: readonly DockSnakeFrame[];
}

/**
 * The band that carries the tab out from behind the composer, round its top-left corner and
 * along its top edge, as one dash of a round-capped stroke: the tab at rest, the dock's width at
 * the end, head leading and tail following. Null when the boxes leave no room for the turn.
 */
export function dockSnake(tab: DockBox, dock: DockBox, samples = 48): DockSnake | null {
  const width = tab.right - tab.left;
  const cap = width / 2;
  const x = tab.left + cap;
  const y = -cap;
  const turn = DOCK_SNAKE_TURN;
  const rise = tab.bottom - cap - (y + turn);
  const run = dock.right - cap - (x + turn);
  const span = dock.right - dock.left - width;
  if (width <= 0 || rise <= 0 || run <= 0 || span <= 0) return null;
  const length = rise + (Math.PI / 2) * turn + run;
  const rest = Math.max(0, tab.bottom - tab.top - width);
  const settledTail = length - span;
  const gap = Math.ceil(length * 2);
  const round = (value: number) => Math.round(value * 100) / 100;
  const frames: DockSnakeFrame[] = [];
  for (let index = 0; index <= samples; index++) {
    const t = index / samples;
    const snake = phase(t, DOCK_SNAKE_PHASES.snake);
    const head = rest + (length - rest) * easeInOutCubic(phase(snake, [0, 0.85]));
    const tail = settledTail * easeInOutCubic(phase(snake, [0.18, 1]));
    frames.push({
      offset: round(t * 10_000) / 10_000,
      strokeDasharray: `${round(Math.max(0.01, head - tail))}px ${gap}px`,
      strokeDashoffset: `${round(-tail)}px`,
    });
  }
  return {
    path: `M ${x} ${tab.bottom - cap} L ${x} ${y + turn} A ${turn} ${turn} 0 0 1 ${x + turn} ${y} L ${dock.right - cap} ${y}`,
    width,
    frames,
  };
}
