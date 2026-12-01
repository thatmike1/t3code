/**
 * Pure side of the caveman warm-up: which messages offer it and which finished warm-ups are kept.
 */

import { stripSayComments } from "./claudeVoice";

/** Replies shorter than this read fine as they are, so they get no warm-up button. */
export const CAVEMAN_WARMUP_MIN_CHARS = 1500;

/** How many finished warm-ups are remembered across restarts. */
export const CAVEMAN_WARMUP_CACHE_LIMIT = 40;

/** Whether a settled assistant message is long enough to offer a warm-up; the say part does not count. */
export function offersCavemanWarmup(text: string): boolean {
  return stripSayComments(text).trim().length >= CAVEMAN_WARMUP_MIN_CHARS;
}

export interface CavemanWarmupEntry {
  readonly status: "streaming" | "done" | "error";
  readonly text: string;
  readonly error: string | null;
  /** When the request went out, and how long the first words took, for the panel's footnote. */
  readonly startedAt: number;
  readonly firstTextMs: number | null;
  readonly finishedAt: number | null;
}

/** The finished warm-ups worth keeping: the newest `limit`, nothing streaming or failed. */
export function keptCavemanWarmups(
  entries: Readonly<Record<string, CavemanWarmupEntry>>,
  limit: number = CAVEMAN_WARMUP_CACHE_LIMIT,
): Record<string, CavemanWarmupEntry> {
  const done = Object.entries(entries)
    .filter(([, entry]) => entry.status === "done" && entry.text.length > 0)
    .toSorted(([, a], [, b]) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
    .slice(0, limit);
  return Object.fromEntries(done);
}
