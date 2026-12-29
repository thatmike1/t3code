import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import { MessagesSquareIcon, MinusIcon, PanelLeftCloseIcon, PanelLeftIcon } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useStore } from "zustand";

import { useClosedViewStore } from "~/closedViewStore";
import { useDiscardUnusedSideChat } from "~/hooks/useDiscardUnusedSideChat";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { isPressMove } from "~/lib/pressPointer";
import type { SideChatParentPanel } from "~/lib/sideChatPane";
import { cn } from "~/lib/utils";
import { requestWorkspaceFocus, workspaceAreaProps } from "~/lib/workspaceFocus";
import { usePanelAnimationSettings, usePanelPresence } from "~/panelAnimations";
import {
  focusSideChat,
  openSideChatWindow,
  sideChatSurface,
  useSideChatWindowStore,
  type SideChatWindow as SideChatWindowState,
} from "~/sideChatWindowStore";
import { useQuietThreadShell } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { useThreadPopout } from "~/threadPopoutStore";
import { useUiStateStore } from "~/uiStateStore";
import { resolveThreadLastVisitedAt, resolveThreadStatusPill } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { ChatCanvasStore } from "./canvasStore";
import { useChatCanvas } from "./ChatCanvasContext";
import { ComposerBanner } from "./ComposerBanner";
import SideThreadPane from "./SideThreadPane";
import {
  chatStartBesideDocked,
  clampSideChatFrame,
  docksOnRelease,
  resizeSideChatFrame,
  resolveSideChatFrame,
  sideChatCoversCanvas,
  type SideChatFrame,
  type SideChatResizeEdge,
} from "./sideChatWindowLayout";

const DRAG_SLOP_PX = 4;
const SETTLE = { duration: 200, easing: "cubic-bezier(0.22, 1, 0.36, 1)" } as const;

const RESIZE_HANDLES: ReadonlyArray<{
  readonly edge: SideChatResizeEdge;
  readonly className: string;
}> = [
  { edge: "n", className: "inset-x-0 -top-1 h-2 cursor-ns-resize" },
  { edge: "s", className: "inset-x-0 -bottom-1 h-2 cursor-ns-resize" },
  { edge: "w", className: "inset-y-0 -left-1 w-2 cursor-ew-resize" },
  { edge: "e", className: "inset-y-0 -right-1 w-2 cursor-ew-resize" },
  { edge: "nw", className: "-left-2 -top-2 size-4 cursor-nwse-resize" },
  { edge: "ne", className: "-right-2 -top-2 size-4 cursor-nesw-resize" },
  { edge: "sw", className: "-bottom-2 -left-2 size-4 cursor-nesw-resize" },
  { edge: "se", className: "-bottom-2 -right-2 size-4 cursor-nwse-resize" },
];

const frameStyle = (frame: SideChatFrame) => ({
  left: frame.x,
  top: frame.y,
  width: frame.width,
  height: frame.height,
});

const frameKeyframe = (frame: SideChatFrame) => ({
  left: `${frame.x}px`,
  top: `${frame.y}px`,
  width: `${frame.width}px`,
  height: `${frame.height}px`,
});

/** Where the chat starts beside this thread's docked window; null while none is docked. */
export function useSideChatDockReserve(threadRef: ScopedThreadRef | null): number | null {
  const threadKey = threadRef === null ? null : scopedThreadKey(threadRef);
  return useSideChatWindowStore((state) =>
    threadKey !== null && state.docked && state.byThreadKey[threadKey]?.collapsed === false
      ? chatStartBesideDocked(state.dockedWidth)
      : null,
  );
}

/** A side chat's title and status, in the words the sidebar uses. */
function useSideChatLabel(threadRef: ScopedThreadRef) {
  const gt = useGT();
  const m = useMessages();
  const shell = useQuietThreadShell(threadRef);
  const localLastVisitedAt = useUiStateStore(
    (state) => state.threadLastVisitedAtById[scopedThreadKey(threadRef)],
  );
  const status =
    shell === null
      ? null
      : resolveThreadStatusPill({
          thread: {
            ...shell,
            lastVisitedAt: resolveThreadLastVisitedAt(shell.lastVisitedAt, localLastVisitedAt),
          },
        });
  return {
    title: shell?.title ?? gt`Side chat`,
    status: status === null ? null : { label: m(status.label), dotClass: status.dotClass },
  };
}

/**
 * The side chats of a thread in a window that floats over it: dragged by its top bar, resized from
 * any edge, docked at the left edge, or collapsed to the composer's shoulder.
 */
export function SideChatWindow(props: {
  readonly threadRef: ScopedThreadRef;
  readonly parentPanel: SideChatParentPanel;
  readonly canvasStore: ChatCanvasStore;
}) {
  const { threadRef } = props;
  const threadKey = scopedThreadKey(threadRef);
  const stored = useSideChatWindowStore((state) => state.byThreadKey[threadKey] ?? null);
  const open = stored !== null && !stored.collapsed;
  const { active: animated, durationMs } = usePanelAnimationSettings();
  const { present, value } = usePanelPresence(open, stored, animated, threadKey, durationMs);
  const discardUnused = useDiscardUnusedSideChat();
  const docked = useSideChatDockReserve(threadRef) !== null;
  const markerRef = useRef<HTMLDivElement>(null);
  useChatSlide(markerRef, docked, animated);

  const afterRemove = () => {
    const next = useSideChatWindowStore.getState().byThreadKey[threadKey];
    if (next) focusSideChat(next.activeThreadId);
    else requestWorkspaceFocus({ area: "composer" });
  };
  const closeTab = (threadId: ThreadId) => {
    const surface = sideChatSurface(threadId);
    useSideChatWindowStore.getState().remove(threadRef, threadId);
    useClosedViewStore.getState().remember({ kind: "panel-tab", threadRef, surface });
    discardUnused(threadRef, surface);
    afterRemove();
  };

  return (
    // A file dropped on the side chat is not also one for the chat underneath.
    <div
      ref={markerRef}
      className="pointer-events-none absolute inset-0 z-30"
      onDragEnter={(event) => event.stopPropagation()}
      onDragOver={(event) => event.stopPropagation()}
      onDragLeave={(event) => event.stopPropagation()}
      onDrop={(event) => event.stopPropagation()}
    >
      {present && value !== null ? (
        <WindowFrame
          key={threadKey}
          canvasStore={props.canvasStore}
          activeThreadId={value.activeThreadId}
          closing={!open}
        >
          <SideThreadPane
            key={value.activeThreadId}
            parentRef={threadRef}
            surface={sideChatSurface(value.activeThreadId)}
            parentPanel={props.parentPanel}
            onClose={() => closeTab(value.activeThreadId)}
            onDeleted={() => {
              useSideChatWindowStore.getState().remove(threadRef, value.activeThreadId);
              afterRemove();
            }}
            window={{
              tabs:
                value.threadIds.length > 1 ? (
                  <WindowTabs threadRef={threadRef} window={value} />
                ) : null,
              actions: <WindowActions threadRef={threadRef} />,
            }}
          />
        </WindowFrame>
      ) : null}
    </div>
  );
}

/** Slides the chat to its new place when the window docks or lets go, instead of jumping there. */
function useChatSlide(
  markerRef: { readonly current: HTMLElement | null },
  docked: boolean,
  animated: boolean,
) {
  const chatLeft = useChatCanvas()?.layout.chat.left ?? 0;
  const lastRef = useRef({ docked, chatLeft });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- plays the chat's slide from where the last commit left it
  useLayoutEffect(() => {
    const last = lastRef.current;
    lastRef.current = { docked, chatLeft };
    const delta = last.chatLeft - chatLeft;
    if (last.docked === docked || delta === 0 || !animated) return;
    const canvas = markerRef.current?.closest("[data-chat-canvas]");
    const rows = canvas?.querySelectorAll<HTMLElement>(
      ".messages-timeline-scroll > *, .chat-composer-lane > *",
    );
    for (const row of rows ?? []) {
      if (row.closest("[data-side-chat-pane]")) continue;
      row.animate([{ translate: `${delta}px 0` }, { translate: "0 0" }], SETTLE);
    }
  }, [animated, chatLeft, docked, markerRef]);
}

interface Gesture {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly startX: number;
  readonly startY: number;
  readonly start: SideChatFrame;
  /** Null drags the window; an edge resizes it. */
  readonly edge: SideChatResizeEdge | null;
  readonly moved: boolean;
}

function WindowFrame(props: {
  readonly canvasStore: ChatCanvasStore;
  readonly activeThreadId: ThreadId;
  readonly closing: boolean;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const canvas = useChatCanvas();
  const composerHeight = useStore(props.canvasStore, (state) => state.measurements.composerHeight);
  const storedFrame = useSideChatWindowStore((state) => state.frame);
  const docked = useSideChatWindowStore((state) => state.docked);
  const dockedWidth = useSideChatWindowStore((state) => state.dockedWidth);
  const { active: animated } = usePanelAnimationSettings();
  const sectionRef = useRef<HTMLElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  // The frame of a gesture in progress, stored once it ends.
  const [live, setLive] = useState<{ frame: SideChatFrame; docks: boolean } | null>(null);
  const container = canvas?.container ?? { width: 0, height: 0 };
  const chat = {
    left: canvas?.layout.chat.left ?? 0,
    width: canvas?.layout.chat.width ?? 0,
    composerHeight,
  };
  const placed = (at: { docked: boolean; dockedWidth: number }) =>
    resolveSideChatFrame({ container, chat, frame: storedFrame, ...at });
  const frame = live?.frame ?? placed({ docked, dockedWidth });

  const shownRef = useRef({ docked, frame });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- plays the window's move between floating and docked from the frame last shown
  useLayoutEffect(() => {
    const shown = shownRef.current;
    shownRef.current = { docked, frame };
    if (shown.docked === docked || live !== null || !animated) return;
    sectionRef.current?.animate([frameKeyframe(shown.frame), frameKeyframe(frame)], SETTLE);
  }, [animated, docked, frame, live]);

  const finish = () => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (gesture && sectionRef.current?.hasPointerCapture(gesture.pointerId)) {
      sectionRef.current.releasePointerCapture(gesture.pointerId);
    }
    if (live !== null) {
      const store = useSideChatWindowStore.getState();
      if (live.docks) store.setDocked(true);
      else store.setFrame(live.frame);
      setLive(null);
    }
    if (gesture && !sectionRef.current?.contains(view.document.activeElement)) {
      focusSideChat(props.activeThreadId);
    }
  };
  const finishInterrupted = useEffectEvent(() => {
    if (gestureRef.current) finish();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ends a gesture whose release went to another window
  useEffect(() => {
    view.addEventListener("blur", finishInterrupted);
    return () => view.removeEventListener("blur", finishInterrupted);
  }, [view]);

  const begin = (event: ReactPointerEvent<HTMLElement>, edge: SideChatResizeEdge | null) => {
    if (event.button !== 0 || props.closing || sideChatCoversCanvas(container)) return;
    gestureRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      start: frame,
      edge,
      moved: false,
    };
    sectionRef.current?.setPointerCapture(event.pointerId);
    event.stopPropagation();
  };

  const move = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || !isPressMove(gesture, event)) return;
    if ((event.buttons & 1) === 0) return finish();
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.moved && Math.hypot(dx, dy) < DRAG_SLOP_PX) return;
    const store = useSideChatWindowStore.getState();
    if (gesture.edge !== null) {
      gestureRef.current = { ...gesture, moved: true };
      const next = resizeSideChatFrame({
        start: gesture.start,
        edge: gesture.edge,
        dx,
        dy,
        container,
      });
      // The chat beside a docked window follows its edge.
      if (docked) store.setDockedWidth(next.width);
      else setLive({ frame: next, docks: false });
      return;
    }
    const layer = sectionRef.current?.parentElement?.getBoundingClientRect();
    if (!layer) return;
    const pointerX = event.clientX - layer.left;
    let { start } = gesture;
    if (!gesture.moved) {
      if (docked) {
        // Pulled off the edge, it takes its floating size back with the pointer still on its bar.
        const free = placed({ docked: false, dockedWidth });
        const grip = (gesture.startX - layer.left - start.x) / start.width;
        const x = gesture.startX - layer.left - grip * free.width;
        start = { ...start, x, width: free.width, height: free.height };
        store.setDocked(false);
      }
      gestureRef.current = { ...gesture, start, moved: true };
    }
    const asked = { ...start, x: start.x + dx, y: start.y + dy };
    setLive({
      frame: clampSideChatFrame(asked, container),
      docks: docksOnRelease({ x: asked.x, pointerX, container }),
    });
  };

  const end = (event: ReactPointerEvent<HTMLElement>) => {
    if (gestureRef.current?.pointerId === event.pointerId) finish();
  };

  if (container.width === 0) return null;
  const handles = sideChatCoversCanvas(container)
    ? []
    : docked
      ? RESIZE_HANDLES.filter(({ edge }) => edge === "e")
      : RESIZE_HANDLES;
  return (
    <>
      <div
        aria-hidden
        className={cn(
          "absolute rounded-xl border border-ring/60 bg-ring/10 transition-opacity duration-150",
          live?.docks ? "opacity-100" : "opacity-0",
        )}
        style={frameStyle(placed({ docked: true, dockedWidth }))}
      />
      <section
        ref={sectionRef}
        {...workspaceAreaProps("side-chat", 3, gt`Side chat`)}
        data-side-chat-window
        data-closed={props.closing ? "" : undefined}
        inert={props.closing}
        className={cn(
          "pointer-events-auto absolute rounded-xl border border-foreground/20 bg-background shadow-2xl outline-none",
          "transition-[opacity,scale] duration-(--panel-animation-duration) ease-out starting:scale-98 starting:opacity-0 motion-reduce:transition-none",
          "data-closed:pointer-events-none data-closed:scale-98 data-closed:opacity-0",
        )}
        style={frameStyle(frame)}
        // Pressing the bar or an edge leaves the cursor in the message box it is in.
        onMouseDown={(event) => {
          if (gestureRef.current) event.preventDefault();
        }}
        onPointerDown={(event) => {
          const target = event.target as Element;
          if (target.closest("[data-side-chat-drag]") && !target.closest("button")) {
            begin(event, null);
          }
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        <div className="flex size-full flex-col overflow-hidden rounded-[inherit]">
          {props.children}
        </div>
        {handles.map(({ edge, className }) => (
          <div
            key={edge}
            role="presentation"
            data-side-chat-resize={edge}
            className={cn("absolute z-10 touch-none", className)}
            onPointerDown={(event) => begin(event, edge)}
          />
        ))}
      </section>
    </>
  );
}

function WindowActions({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const docked = useSideChatWindowStore((state) => state.docked);
  const container = useChatCanvas()?.container ?? null;
  const snapLabel = docked ? gt`Let it float` : gt`Snap to the left`;
  return (
    <>
      {container === null || sideChatCoversCanvas(container) ? null : (
        <SharedTooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={snapLabel}
              onClick={() => useSideChatWindowStore.getState().setDocked(!docked)}
            >
              {docked ? <PanelLeftCloseIcon /> : <PanelLeftIcon />}
            </Button>
          }
          label={snapLabel}
          side="bottom"
        />
      )}
      <SharedTooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={gt`Collapse side chat`}
            onClick={() => {
              useSideChatWindowStore.getState().collapse(threadRef);
              requestWorkspaceFocus({ area: "composer" });
            }}
          >
            <MinusIcon />
          </Button>
        }
        label={gt`Collapse side chat`}
        side="bottom"
      />
    </>
  );
}

function WindowTabs(props: {
  readonly threadRef: ScopedThreadRef;
  readonly window: SideChatWindowState;
}) {
  const gt = useGT();
  return (
    <div className="-ml-2 flex min-w-0 flex-1 items-center gap-0.5">
      <div role="tablist" aria-label={gt`Side chats`} className="flex min-w-0 items-center gap-0.5">
        {props.window.threadIds.map((threadId) => (
          <WindowTab
            key={threadId}
            parentRef={props.threadRef}
            threadId={threadId}
            selected={threadId === props.window.activeThreadId}
          />
        ))}
      </div>
    </div>
  );
}

function WindowTab(props: {
  readonly parentRef: ScopedThreadRef;
  readonly threadId: ThreadId;
  readonly selected: boolean;
}) {
  const { title, status } = useSideChatLabel(
    scopeThreadRef(props.parentRef.environmentId, props.threadId),
  );
  return (
    <button
      type="button"
      role="tab"
      aria-selected={props.selected}
      className={cn(
        "flex h-6 min-w-0 max-w-44 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        props.selected
          ? "bg-foreground/8 text-foreground"
          : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
      )}
      onClick={() => openSideChatWindow(props.parentRef, props.threadId)}
    >
      {!props.selected && status ? (
        <span
          role="img"
          aria-label={status.label}
          className={cn("size-1.5 shrink-0 rounded-full", status.dotClass)}
        />
      ) : null}
      <span className="truncate" dir={textDirection(title)}>
        {title}
      </span>
    </button>
  );
}

/** The collapsed side chats of a thread, one tab each on its composer's shoulder. */
export function SideChatShoulderTabs({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const threadKey = scopedThreadKey(threadRef);
  const stored = useSideChatWindowStore((state) => state.byThreadKey[threadKey]);
  const poppedOut = useThreadPopout(threadRef) !== undefined;
  if (!stored?.collapsed || poppedOut) return null;
  return stored.threadIds.map((threadId) => (
    <SideChatShoulderTab key={threadId} parentRef={threadRef} threadId={threadId} />
  ));
}

function SideChatShoulderTab(props: {
  readonly parentRef: ScopedThreadRef;
  readonly threadId: ThreadId;
}) {
  const { title, status } = useSideChatLabel(
    scopeThreadRef(props.parentRef.environmentId, props.threadId),
  );
  return (
    <ComposerBanner.Root
      density="comfortable"
      width="content"
      data-composer-shoulder-tab
      className="max-sm:@container/side-tab min-w-11 shrink max-sm:basis-11 max-sm:grow max-sm:max-w-32 transition-[opacity,translate] duration-150 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none"
    >
      <ComposerBanner.Row
        render={<button type="button" aria-expanded={false} />}
        aria-label={status ? `${title} · ${status.label}` : title}
        data-side-chat-shoulder-tab={props.threadId}
        className="text-muted-foreground transition-colors hover:text-foreground @max-[4rem]/side-tab:flex @max-[4rem]/side-tab:justify-center"
        onClick={() => openSideChatWindow(props.parentRef, props.threadId)}
      >
        <ComposerBanner.Icon>
          <MessagesSquareIcon />
        </ComposerBanner.Icon>
        <ComposerBanner.Content className="min-w-0 overflow-hidden pe-2 @max-[4rem]/side-tab:hidden">
          <span className="max-w-48 truncate" dir={textDirection(title)}>
            {title}
          </span>
          {status ? (
            <span className="ml-1 flex shrink-0 items-center gap-1.5">
              <span aria-hidden className={cn("size-1.5 rounded-full", status.dotClass)} />
              {status.label}
            </span>
          ) : null}
        </ComposerBanner.Content>
      </ComposerBanner.Row>
    </ComposerBanner.Root>
  );
}
