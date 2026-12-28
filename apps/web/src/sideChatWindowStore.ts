import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { useClosedViewStore } from "./closedViewStore";
import { DEFAULT_DOCKED_WIDTH, type SideChatFrame } from "./components/chat/sideChatWindowLayout";
import { resolveStorage } from "./lib/storage";
import { requestWorkspaceFocus } from "./lib/workspaceFocus";
import { type ThreadSurface, useRightPanelStore } from "./rightPanelStore";
import { readThreadShell } from "./state/entities";

/** The side chats of one thread, as tabs of the window that floats over it. */
export interface SideChatWindow {
  readonly threadIds: readonly ThreadId[];
  readonly activeThreadId: ThreadId;
  readonly collapsed: boolean;
}

interface SideChatWindowStoreState {
  readonly byThreadKey: Record<string, SideChatWindow>;
  /** Where the window floats, shared by every thread; null until it is first moved. */
  readonly frame: SideChatFrame | null;
  readonly docked: boolean;
  readonly dockedWidth: number;
  readonly open: (parentRef: ScopedThreadRef, threadId: ThreadId) => void;
  readonly collapse: (parentRef: ScopedThreadRef) => void;
  readonly remove: (parentRef: ScopedThreadRef, threadId: ThreadId) => void;
  readonly removeThread: (ref: ScopedThreadRef) => void;
  readonly setFrame: (frame: SideChatFrame) => void;
  readonly setDocked: (docked: boolean) => void;
  readonly setDockedWidth: (width: number) => void;
}

const without = (
  byThreadKey: Record<string, SideChatWindow>,
  threadKey: string,
  threadId: ThreadId,
) => {
  const current = byThreadKey[threadKey];
  if (!current?.threadIds.includes(threadId)) return byThreadKey;
  const index = current.threadIds.indexOf(threadId);
  const threadIds = current.threadIds.filter((id) => id !== threadId);
  const neighbour = threadIds[Math.min(index, threadIds.length - 1)];
  if (neighbour === undefined) {
    const { [threadKey]: _removed, ...rest } = byThreadKey;
    return rest;
  }
  const activeThreadId = current.activeThreadId === threadId ? neighbour : current.activeThreadId;
  return { ...byThreadKey, [threadKey]: { ...current, threadIds, activeThreadId } };
};

export const useSideChatWindowStore = create<SideChatWindowStoreState>()(
  persist(
    (set) => ({
      byThreadKey: {},
      frame: null,
      docked: false,
      dockedWidth: DEFAULT_DOCKED_WIDTH,
      open: (parentRef, threadId) =>
        set((state) => {
          const threadKey = scopedThreadKey(parentRef);
          const threadIds = state.byThreadKey[threadKey]?.threadIds ?? [];
          return {
            byThreadKey: {
              ...state.byThreadKey,
              [threadKey]: {
                threadIds: threadIds.includes(threadId) ? threadIds : [...threadIds, threadId],
                activeThreadId: threadId,
                collapsed: false,
              },
            },
          };
        }),
      collapse: (parentRef) =>
        set((state) => {
          const threadKey = scopedThreadKey(parentRef);
          const current = state.byThreadKey[threadKey];
          if (!current || current.collapsed) return state;
          return {
            byThreadKey: { ...state.byThreadKey, [threadKey]: { ...current, collapsed: true } },
          };
        }),
      remove: (parentRef, threadId) =>
        set((state) => ({
          byThreadKey: without(state.byThreadKey, scopedThreadKey(parentRef), threadId),
        })),
      removeThread: (ref) =>
        set((state) => {
          const { [scopedThreadKey(ref)]: _removed, ...byThreadKey } = state.byThreadKey;
          return { byThreadKey };
        }),
      setFrame: (frame) => set({ frame }),
      setDocked: (docked) => set({ docked }),
      setDockedWidth: (dockedWidth) => set({ dockedWidth }),
    }),
    {
      name: "t3code:side-chat-window:v1",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
    },
  ),
);

export const sideChatSurface = (threadId: ThreadId): ThreadSurface => ({
  id: `thread:${threadId}`,
  kind: "thread",
  threadId,
});

/** Opens a side chat in its parent's window and puts the cursor in its message box. */
export function openSideChatWindow(parentRef: ScopedThreadRef, threadId: ThreadId) {
  const surface = sideChatSurface(threadId);
  // A tab saved before side chats had a window would mount the same composer twice.
  const panel = useRightPanelStore.getState();
  if (panel.byThreadKey[scopedThreadKey(parentRef)]?.surfaces.some((s) => s.id === surface.id)) {
    panel.closeSurface(parentRef, surface.id);
    useClosedViewStore.getState().forget({ kind: "panel-tab", threadRef: parentRef, surface });
  }
  useSideChatWindowStore.getState().open(parentRef, threadId);
  focusSideChat(threadId);
}

export function focusSideChat(threadId: ThreadId) {
  requestWorkspaceFocus({
    area: "side-chat",
    selector: `[data-side-chat-pane=${JSON.stringify(threadId)}] [data-workspace-area="composer"] [contenteditable="true"]`,
  });
}

/** Opens a thread beside `parentRef`'s: a side chat in the window, a subagent in the right panel. */
export function openThreadBeside(parentRef: ScopedThreadRef, threadId: ThreadId) {
  const shell = readThreadShell(scopeThreadRef(parentRef.environmentId, threadId));
  if (shell?.lineage.sideChat === true) openSideChatWindow(parentRef, threadId);
  else useRightPanelStore.getState().openThread(parentRef, threadId);
}
