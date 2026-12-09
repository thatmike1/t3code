/**
 * The voice dock's state: its fold (one for every thread, kept under the say strip's old key),
 * the morph between tab and dock, the picked mode, and what each open thread's timeline
 * publishes for the dock above its composer to read.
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

/** The morph in progress: the tab growing into the dock, or the dock shrinking back. */
export type VoiceDockMorph = "unfold" | "fold";

interface VoiceDockState {
  folded: boolean;
  morph: VoiceDockMorph | null;
  /** How many composers show the folded tab in their gutter, where the morph can play. */
  gutters: number;
  selected: VoiceDockMode | null;
  sources: Record<string, VoiceDockSource>;
  /** Folds or unfolds, with the morph when a gutter can show it and motion is welcome. */
  setFolded: (folded: boolean) => void;
  endMorph: () => void;
  /** Counts a gutter in until the returned function is called. */
  registerGutter: () => () => void;
  select: (mode: VoiceDockMode) => void;
  /** Picks `mode` and unfolds, for a click that asked to read it. */
  show: (mode: VoiceDockMode) => void;
  publish: (threadKey: string, source: VoiceDockSource | null) => void;
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * The fold change as store fields. A reversal during a morph settles at once, since the shell is
 * mid-flight and replaying it from either end would jump.
 */
function foldChange(
  state: Pick<VoiceDockState, "folded" | "morph" | "gutters">,
  folded: boolean,
): Pick<VoiceDockState, "folded" | "morph"> {
  if (state.folded === folded) return { folded, morph: state.morph };
  if (state.morph !== null) return { folded, morph: null };
  const animate = state.gutters > 0 && !prefersReducedMotion();
  return { folded, morph: animate ? (folded ? "fold" : "unfold") : null };
}

export const useVoiceDockStore = create<VoiceDockState>()(
  persist(
    (set) => ({
      folded: false,
      morph: null,
      gutters: 0,
      selected: null,
      sources: {},
      setFolded: (folded) => set((state) => foldChange(state, folded)),
      endMorph: () => set({ morph: null }),
      registerGutter: () => {
        set((state) => ({ gutters: state.gutters + 1 }));
        return () => set((state) => ({ gutters: state.gutters - 1 }));
      },
      select: (selected) => set({ selected }),
      show: (selected) => set((state) => ({ selected, ...foldChange(state, false) })),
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
