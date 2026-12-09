/**
 * The voice dock's state: whether it is folded (one choice for every thread, kept across
 * restarts under the say strip's old key, so the strip's fold carries over), which of its modes
 * is picked, and what each open thread offers it to read. The thread's timeline publishes that;
 * the dock above the same thread's composer reads it.
 */

import type { ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { SaySummary, VoiceDockMode } from "./lib/voiceDock.logic";
import { resolveStorage } from "./lib/storage";

const VOICE_DOCK_STORAGE_KEY = "t3code:say-strip:v1";

/** What one thread offers the dock to read. */
export interface VoiceDockSource {
  readonly threadRef: ScopedThreadRef;
  /** The thread key whole-reply readings are keyed by, as the timeline's rows key them. */
  readonly replyKey: string;
  readonly summary: SaySummary | null;
  readonly reply: { readonly messageId: string; readonly text: string } | null;
  /** The newest reply long enough for a warm-up, for Ctrl+Alt+W. */
  readonly warmupCandidate: { readonly messageId: string; readonly text: string } | null;
  /** The text of the reply whose warm-up is open, to ask again after a failure. */
  readonly warmupSourceText: string | null;
}

interface VoiceDockState {
  folded: boolean;
  selected: VoiceDockMode | null;
  sources: Record<string, VoiceDockSource>;
  setFolded: (folded: boolean) => void;
  select: (mode: VoiceDockMode) => void;
  /** Picks `mode` and unfolds, for a click that asked to read it. */
  show: (mode: VoiceDockMode) => void;
  publish: (threadKey: string, source: VoiceDockSource | null) => void;
}

export const useVoiceDockStore = create<VoiceDockState>()(
  persist(
    (set) => ({
      folded: false,
      selected: null,
      sources: {},
      setFolded: (folded) => set({ folded }),
      select: (selected) => set({ selected }),
      show: (selected) => set({ selected, folded: false }),
      publish: (threadKey, source) =>
        set((state) => {
          if (source === null) {
            if (!(threadKey in state.sources)) return state;
            const { [threadKey]: _removed, ...rest } = state.sources;
            return { sources: rest };
          }
          return { sources: { ...state.sources, [threadKey]: source } };
        }),
    }),
    {
      name: VOICE_DOCK_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      // the say strip stored its fold as `collapsed`
      partialize: (state) => ({ collapsed: state.folded }),
      merge: (persisted, current) => ({
        ...current,
        folded: (persisted as { collapsed?: unknown } | undefined)?.collapsed === true,
      }),
    },
  ),
);
