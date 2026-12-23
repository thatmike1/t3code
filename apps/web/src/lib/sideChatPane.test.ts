import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { selectThreadRightPanelState, useRightPanelStore } from "../rightPanelStore";
import { useSideChatWindowStore } from "../sideChatWindowStore";
import { openSideThread, resolveThreadOpenRoute } from "./sideChatPane";

const environmentId = EnvironmentId.make("environment:test");
const mainRef = scopeThreadRef(environmentId, ThreadId.make("main"));
const sideChatRef = scopeThreadRef(environmentId, ThreadId.make("side-chat"));

it("routes a side chat to its parent with its window open, out of the panel", () => {
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  useSideChatWindowStore.setState(useSideChatWindowStore.getInitialState());
  // A tab saved before side chats had a window must not show the same chat twice.
  useRightPanelStore.getState().openThread(mainRef, sideChatRef.threadId);
  const route = resolveThreadOpenRoute(
    sideChatRef,
    { lineage: { sideChat: true, parentThreadId: mainRef.threadId } as never },
    false,
  );

  expect(route).toEqual(mainRef);
  expect(useSideChatWindowStore.getState().byThreadKey[scopedThreadKey(mainRef)]).toEqual({
    threadIds: [sideChatRef.threadId],
    activeThreadId: sideChatRef.threadId,
    collapsed: false,
  });
  expect(
    selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, mainRef).surfaces,
  ).toEqual([]);
  expect(
    resolveThreadOpenRoute(
      mainRef,
      { lineage: { sideChat: false, parentThreadId: null } as never },
      false,
    ),
  ).toBe(mainRef);
});

it("opens a side thread beside the thread the click was in, or in its place", () => {
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  const navigated: unknown[] = [];
  const open = (
    input: Pick<Parameters<typeof openSideThread>[0], "threadRef" | "panelRef" | "intent">,
  ) => openSideThread({ ...input, navigate: (ref) => void navigated.push(ref) });
  const surfaces = () =>
    selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, mainRef).surfaces;

  expect(open({ threadRef: sideChatRef, panelRef: mainRef, intent: "primary" })).toBe("panel");
  expect(surfaces().map((surface) => surface.id)).toEqual(["thread:side-chat"]);
  expect(navigated).toEqual([]);

  expect(open({ threadRef: sideChatRef, panelRef: mainRef, intent: "alternate" })).toBe("main");
  expect(navigated).toEqual([sideChatRef]);

  // No panel shows a thread beside itself, of another environment, or where there is none.
  const elsewhere = scopeThreadRef(EnvironmentId.make("environment:other"), sideChatRef.threadId);
  expect(open({ threadRef: mainRef, panelRef: mainRef, intent: "panel" })).toBe("main");
  expect(open({ threadRef: elsewhere, panelRef: mainRef, intent: "panel" })).toBe("main");
  expect(open({ threadRef: sideChatRef, panelRef: null, intent: "panel" })).toBe("main");
  expect(navigated).toEqual([sideChatRef, mainRef, elsewhere, sideChatRef]);
  expect(surfaces()).toHaveLength(1);
});
