export interface SideChatFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

export const SIDE_CHAT_WINDOW_GAP = 12;
export const SIDE_CHAT_WINDOW_MIN = { width: 360, height: 300 } as const;
export const DEFAULT_DOCKED_WIDTH = 640;
/** Between a docked window and the chat, whose voice tab leans out of the composer's left edge. */
const DOCKED_CHAT_GAP = 36;
/** How near the left edge the pointer, or how far past it the window, docks on release. */
const DOCK_POINTER_REACH = 40;
const DOCK_PUSH = 56;
/** Below this the canvas has no room beside a window, so the window covers the chat. */
const FULL_COVER_WIDTH = 640;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(value, Math.max(min, max)));

const maxSize = (container: Size): Size => ({
  width: Math.max(1, container.width - SIDE_CHAT_WINDOW_GAP * 2),
  height: Math.max(1, container.height - SIDE_CHAT_WINDOW_GAP * 2),
});

const cover = (container: Size): SideChatFrame => ({
  x: SIDE_CHAT_WINDOW_GAP,
  y: SIDE_CHAT_WINDOW_GAP,
  ...maxSize(container),
});

/** Whether the window fills the canvas, with nowhere to be moved, resized or docked. */
export const sideChatCoversCanvas = (container: Size) => container.width < FULL_COVER_WIDTH;

/** Keeps a frame inside the canvas without changing where it is remembered. */
export function clampSideChatFrame(frame: SideChatFrame, container: Size): SideChatFrame {
  const max = maxSize(container);
  const width = Math.min(Math.max(frame.width, SIDE_CHAT_WINDOW_MIN.width), max.width);
  const height = Math.min(Math.max(frame.height, SIDE_CHAT_WINDOW_MIN.height), max.height);
  return {
    x: clamp(frame.x, SIDE_CHAT_WINDOW_GAP, container.width - width - SIDE_CHAT_WINDOW_GAP),
    y: clamp(frame.y, SIDE_CHAT_WINDOW_GAP, container.height - height - SIDE_CHAT_WINDOW_GAP),
    width,
    height,
  };
}

interface ChatLane {
  readonly left: number;
  readonly width: number;
  readonly composerHeight: number;
}

/** The first spot, before it is ever moved: over the reading column, clear of the message box. */
function firstSideChatFrame(container: Size, chat: ChatLane): SideChatFrame {
  const width = Math.min(720, chat.width);
  const room = container.height - chat.composerHeight - SIDE_CHAT_WINDOW_GAP * 2;
  const height = Math.min(680, room);
  return {
    x: chat.left + (chat.width - width) / 2,
    y: SIDE_CHAT_WINDOW_GAP + room - height,
    width,
    height,
  };
}

export function resolveSideChatFrame(input: {
  readonly container: Size;
  readonly chat: ChatLane;
  readonly frame: SideChatFrame | null;
  readonly docked: boolean;
  readonly dockedWidth: number;
}): SideChatFrame {
  const { container, chat } = input;
  if (sideChatCoversCanvas(container)) return cover(container);
  if (!input.docked) {
    return clampSideChatFrame(input.frame ?? firstSideChatFrame(container, chat), container);
  }
  const full = cover(container);
  const width = clamp(input.dockedWidth, SIDE_CHAT_WINDOW_MIN.width, full.width);
  // Where the chat cannot move clear, its message box still shows below the window.
  const coversChat = full.x + width > chat.left;
  return { ...full, width, height: full.height - (coversChat ? chat.composerHeight : 0) };
}

/** Where the chat column starts beside a docked window, in canvas pixels. */
export const chatStartBesideDocked = (dockedWidth: number) =>
  SIDE_CHAT_WINDOW_GAP + dockedWidth + DOCKED_CHAT_GAP;

export const docksOnRelease = (input: {
  /** The frame the pointer asks for, before it is kept inside the canvas. */
  readonly x: number;
  readonly pointerX: number;
  readonly container: Size;
}) =>
  !sideChatCoversCanvas(input.container) &&
  (input.pointerX <= DOCK_POINTER_REACH || input.x <= -DOCK_PUSH);

export type SideChatResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** Moves the dragged edges; the opposite ones stay where they are. */
export function resizeSideChatFrame(input: {
  readonly start: SideChatFrame;
  readonly edge: SideChatResizeEdge;
  readonly dx: number;
  readonly dy: number;
  readonly container: Size;
}): SideChatFrame {
  const { start, edge, dx, dy, container } = input;
  const gap = SIDE_CHAT_WINDOW_GAP;
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;
  if (edge.includes("w")) left = clamp(left + dx, gap, right - SIDE_CHAT_WINDOW_MIN.width);
  if (edge.includes("e")) {
    right = clamp(right + dx, left + SIDE_CHAT_WINDOW_MIN.width, container.width - gap);
  }
  if (edge.startsWith("n")) top = clamp(top + dy, gap, bottom - SIDE_CHAT_WINDOW_MIN.height);
  if (edge.startsWith("s")) {
    bottom = clamp(bottom + dy, top + SIDE_CHAT_WINDOW_MIN.height, container.height - gap);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
