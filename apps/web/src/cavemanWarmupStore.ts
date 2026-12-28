/**
 * The caveman warm-ups: one per assistant message, kept so reopening one is instant, and which
 * one the voice dock offers. Finished warm-ups survive restarts; the fold is the dock's.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { type CavemanWarmupEntry, keptCavemanWarmups } from "./lib/cavemanWarmup.logic";
import { resolveStorage } from "./lib/storage";

const CAVEMAN_WARMUP_STORAGE_KEY = "t3code:caveman-warmup:v1";

export interface CavemanWarmupTarget {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly messageId: string;
}

interface CavemanWarmupState {
  entries: Record<string, CavemanWarmupEntry>;
  /** The warm-up the voice dock offers, for its thread only; null offers none. */
  open: CavemanWarmupTarget | null;
  show: (target: CavemanWarmupTarget) => void;
  close: () => void;
  begin: (messageId: string, now: number) => void;
  append: (messageId: string, text: string, now: number) => void;
  finish: (messageId: string, now: number) => void;
  fail: (messageId: string, error: string, now: number) => void;
}

function update(
  entries: Record<string, CavemanWarmupEntry>,
  messageId: string,
  change: (entry: CavemanWarmupEntry) => CavemanWarmupEntry,
): Record<string, CavemanWarmupEntry> {
  const entry = entries[messageId];
  return entry === undefined ? entries : { ...entries, [messageId]: change(entry) };
}

export const useCavemanWarmupStore = create<CavemanWarmupState>()(
  persist(
    (set) => ({
      entries: {},
      open: null,
      show: (target) => set({ open: target }),
      close: () => set({ open: null }),
      begin: (messageId, now) =>
        set((state) => ({
          entries: {
            ...state.entries,
            [messageId]: {
              status: "streaming",
              text: "",
              error: null,
              startedAt: now,
              firstTextMs: null,
              finishedAt: null,
            },
          },
        })),
      append: (messageId, text, now) =>
        set((state) => ({
          entries: update(state.entries, messageId, (entry) => ({
            ...entry,
            text: entry.text + text,
            firstTextMs: entry.firstTextMs ?? now - entry.startedAt,
          })),
        })),
      finish: (messageId, now) =>
        set((state) => ({
          entries: update(state.entries, messageId, (entry) =>
            entry.text.trim().length === 0
              ? { ...entry, status: "error", error: "Claude wrote nothing.", finishedAt: now }
              : { ...entry, status: "done", finishedAt: now },
          ),
        })),
      fail: (messageId, error, now) =>
        set((state) => ({
          entries: update(state.entries, messageId, (entry) => ({
            ...entry,
            status: "error",
            error,
            finishedAt: now,
          })),
        })),
    }),
    {
      name: CAVEMAN_WARMUP_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state) => ({ entries: keptCavemanWarmups(state.entries) }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<CavemanWarmupState>;
        return {
          ...current,
          entries: keptCavemanWarmups(saved.entries ?? {}),
        };
      },
    },
  ),
);
