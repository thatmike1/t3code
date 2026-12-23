import { expect, it } from "vite-plus/test";

import {
  chatStartBesideDocked,
  clampSideChatFrame,
  docksOnRelease,
  resizeSideChatFrame,
  resolveSideChatFrame,
} from "./sideChatWindowLayout";
import { resolveChatCanvasLayout } from "./chatCanvasLayout";

const wide = { width: 2200, height: 1300 };
const chat = { left: 471, width: 778, composerHeight: 140 };

it("remembers a frame the canvas is too small for and gives it back", () => {
  const frame = { x: 1400, y: 700, width: 700, height: 560 };
  const input = { chat, frame, docked: false, dockedWidth: 640 };
  expect(resolveSideChatFrame({ ...input, container: wide })).toEqual(frame);
  const small = resolveSideChatFrame({ ...input, container: { width: 1000, height: 600 } });
  expect(small.x + small.width).toBeLessThanOrEqual(988);
  expect(small.y + small.height).toBeLessThanOrEqual(588);
});

it("moves the chat clear of a docked window, and leaves its message box showing where it cannot", () => {
  const layoutAt = (width: number) =>
    resolveChatCanvasLayout({
      container: { width, height: 1300 },
      preview: null,
      leftGutter: 420,
      startReserve: chatStartBesideDocked(640),
    }).chat;
  const docked = (container: { width: number; height: number }) =>
    resolveSideChatFrame({
      container,
      chat: { ...layoutAt(container.width), composerHeight: 140 },
      frame: null,
      docked: true,
      dockedWidth: 640,
    });
  const roomy = docked(wide);
  expect(layoutAt(wide.width).left).toBeGreaterThan(roomy.x + roomy.width);
  expect(roomy.height).toBe(1276);
  const tight = docked({ width: 942, height: 1300 });
  expect(tight.y + tight.height).toBeLessThanOrEqual(1300 - 140);
});

it("resizes only the dragged edges, down to the smallest size", () => {
  const start = { x: 400, y: 200, width: 700, height: 500 };
  expect(resizeSideChatFrame({ start, edge: "nw", dx: -50, dy: 30, container: wide })).toEqual({
    x: 350,
    y: 230,
    width: 750,
    height: 470,
  });
  const least = resizeSideChatFrame({ start, edge: "w", dx: 900, dy: 0, container: wide });
  expect(least.x + least.width).toBe(1100);
  expect(clampSideChatFrame(least, wide)).toEqual(least);
});

it("docks at the left edge, by the pointer or by pushing the window past it", () => {
  expect(docksOnRelease({ x: 200, pointerX: 700, container: wide })).toBe(false);
  expect(docksOnRelease({ x: 12, pointerX: 20, container: wide })).toBe(true);
  expect(docksOnRelease({ x: -80, pointerX: 300, container: wide })).toBe(true);
});
