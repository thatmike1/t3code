import { describe, expect, it } from "vite-plus/test";
import {
  DETAILS_CARD_CLEARANCE,
  resolveChatCanvasLayout,
  type ChatCanvasPreview,
} from "./chatCanvasLayout";

const preview: ChatCanvasPreview = {
  key: "browser:one",
  width: null,
  position: null,
  source: { width: 1600, height: 1000 },
};
const resolve = (width: number, player: ChatCanvasPreview | null = preview, height = 900) =>
  resolveChatCanvasLayout({ container: { width, height }, preview: player, composerHeight: 180 });
const expectClear = (result: ReturnType<typeof resolve>) => {
  const frame = result.frame!;
  const chat = result.chat;
  expect(frame.x + frame.width <= chat.left - 12 || frame.x >= chat.left + chat.width + 12).toBe(
    true,
  );
};

describe("chat canvas layout", () => {
  it.each([{ canvasWidth: 744, previewWidth: 240 }])(
    "keeps chat fixed with a $previewWidth preview in a compact $canvasWidth pixel canvas",
    ({ canvasWidth, previewWidth }) => {
      const original = resolve(canvasWidth, null).chat;
      for (const x of [12, canvasWidth / 2, canvasWidth - 252]) {
        const result = resolve(canvasWidth, {
          ...preview,
          width: previewWidth,
          position: { x, y: 200 },
          source: { width: 390, height: 844 },
        });
        expect(result.chat).toEqual(original);
        expect(result.overlapsChat).toBe(true);
      }
    },
  );

  it("reflows chat once the canvas has room for the minimum side-by-side layout", () => {
    const result = resolve(953, {
      ...preview,
      width: 240,
      position: { x: 701, y: 200 },
    });
    expect(result.chat).toMatchObject({ left: 48, width: 641 });
    expectClear(result);
    const at = (width: number, x: number) =>
      resolve(width, { ...preview, width: 240, position: { x, y: 200 } });
    expect(at(953, 12).chat).toEqual({ left: 264, width: 641, insetStart: 216, insetEnd: 0 });
    expectClear(at(953, 12));
    expect(at(953, 300).chat).toEqual({ left: 265, width: 640, insetStart: 217, insetEnd: 0 });
    expect(at(1600, 12).chat).toEqual(resolve(1600, null).chat);
  });
  it.each([900])("allows dragging across a %spx chat canvas", (width) => {
    const start = resolve(width, { ...preview, position: { x: width - 332, y: 200 } }).frame!;
    const moved = resolve(width, {
      ...preview,
      position: { x: start.x - 300, y: start.y },
    });
    expect(moved.frame).toEqual({ ...start, x: start.x - 300 });
    const returned = resolve(width, {
      ...preview,
      position: { x: start.x, y: start.y },
    });
    expect(returned.frame).toEqual(start);
  });
  it("stops leftward dragging before the player can push chat to the right", () => {
    const centered = resolve(1344, null).chat;
    for (const x of [1100, 800, 700, 600, 400, 12, -100]) {
      const result = resolve(1344, { ...preview, position: { x, y: 500 } });
      expect(result.frame!.x).toBeGreaterThanOrEqual(700);
      expect(result.chat.left).toBeLessThanOrEqual(centered.left);
      expect(result.chat.insetStart).toBe(0);
      expect(result.chat.width).toBeGreaterThanOrEqual(640);
      expectClear(result);
    }
    expect(resolve(1344, { ...preview, position: { x: 12, y: 500 } }).frame!.x).toBe(700);
  });
  it("keeps a dragged player above the composer when no readable lane fits beside it", () => {
    const result = resolve(1000, { ...preview, position: { x: 12, y: 700 } });
    expect(result.chat).toEqual(resolve(1000, null).chat);
    expect(result.frame!.x).toBe(12);
    expect(result.frame!.y + result.frame!.height).toBeLessThanOrEqual(708);
  });
});

describe("html preview lane", () => {
  const wide = (
    width: number,
    options: Partial<Parameters<typeof resolveChatCanvasLayout>[0]> = {},
    maxHtmlPreviewWidth = 1152,
  ) =>
    resolveChatCanvasLayout({
      container: { width, height: 900 },
      preview: null,
      maxChatWidth: 736,
      maxHtmlPreviewWidth,
      composerHeight: 180,
      ...options,
    });
  it("widens around a chat column that stays where it was", () => {
    const result = wide(1600);
    expect(result.chat).toEqual(wide(1600, {}, 736).chat);
    expect(result.htmlPreview).toEqual({ left: 224, width: 1152 });
    expect(wide(1200).htmlPreview).toEqual({ left: 48, width: 1104 });
    expect(wide(1600, {}, 1600).htmlPreview).toEqual({ left: 48, width: 1504 });
  });
  it("widens after a player on the left of chat", () => {
    const result = wide(1600, { preview: { ...preview, width: 240, position: { x: 12, y: 200 } } });
    const frame = result.frame!;
    expect(frame.x + frame.width).toBeLessThan(result.chat.left);
    expect(result.htmlPreview.width).toBeGreaterThan(result.chat.width);
    expect(result.htmlPreview.left).toBeGreaterThanOrEqual(frame.x + frame.width + 12);
  });
});

describe("workspace card beside chat", () => {
  const withCard = (width: number, player: ChatCanvasPreview | null = null, maxChatWidth = 736) =>
    resolveChatCanvasLayout({
      container: { width, height: 900 },
      maxChatWidth,
      composerHeight: 180,
      detailsCard: { left: width - 292, right: width - 12, bottom: 400 },
      preview: player,
    });
  it("keeps chat centered while the card fits beside it", () => {
    expect(withCard(1500).chat).toEqual({ left: 382, width: 736, insetStart: 0, insetEnd: 0 });
  });
  it("narrows chat only after it reaches the left padding", () => {
    expect(withCard(1108).chat).toMatchObject({ left: 48, width: 736 });
    expect(withCard(1028).chat).toEqual({ left: 48, width: 656, insetStart: 0, insetEnd: 276 });
    expect(withCard(1012).chat).toMatchObject({ left: 48, width: 640 });
  });
  it("keeps chat inside its lane beside a resized preview on the left", () => {
    const player = { ...preview, width: 240, position: { x: 12, y: 200 } };
    expect(withCard(1228, player).chat).toEqual({
      left: 264,
      width: 640,
      insetStart: 216,
      insetEnd: 276,
    });
  });
});

describe("left-aligned chat beside the details card", () => {
  // 17px interface font: 3rem padding, comfortable width, 420px gutter.
  const left = (width: number, card: boolean, player: ChatCanvasPreview | null = null) =>
    resolveChatCanvasLayout({
      container: { width, height: 900 },
      padding: 51,
      maxChatWidth: 782,
      minChatWidth: 680,
      composerHeight: 180,
      detailsCard: card ? { left: width - 309.5, right: width - 12, bottom: 400 } : null,
      preview: player,
      leftGutter: 420,
    });
  const laneEnd = (width: number, card: boolean) =>
    card ? width - 309.5 - DETAILS_CARD_CLEARANCE : width - 51;
  const end = ({ chat }: ReturnType<typeof left>) => chat.left + chat.width;

  it("keeps the gutter where the lane leaves room for it, with or without the card", () => {
    expect(left(2200, true).chat).toEqual(left(2200, false).chat);
    expect(left(2200, false).chat).toEqual({
      left: 471,
      width: 782,
      insetStart: 420,
      insetEnd: 896,
    });
  });
  it("centers a squeezed column in its lane instead of narrowing it, and the lanes wrap it", () => {
    for (const card of [true, false]) {
      for (const width of [1700, 1500, 1398, 1200]) {
        const result = left(width, card);
        expect(result.chat.width).toBe(782);
        expect(result.chat.left - 51).toBe(laneEnd(width, card) - end(result));
        expect(width - 51 - result.chat.insetEnd).toBe(end(result));
        expect(51 + result.chat.insetStart).toBe(result.chat.left);
      }
    }
    expect(left(1398, true).chat.left).toBe(162.75);
    // without the card, a squeezed column sits exactly where centered chat would.
    const centered = resolveChatCanvasLayout({
      container: { width: 1398, height: 900 },
      padding: 51,
      maxChatWidth: 782,
      preview: null,
    }).chat;
    expect(left(1398, false).chat).toMatchObject({ left: centered.left, width: centered.width });
    expect(left(1150, true).chat).toMatchObject({ left: 51, width: 757.5 });
  });
  it("moves the column continuously while the lane resizes", () => {
    for (const card of [true, false]) {
      for (let width = 1000; width < 2400; width += 1) {
        const step = left(width + 1, card).chat.left - left(width, card).chat.left;
        expect(Math.abs(step)).toBeLessThanOrEqual(1);
      }
    }
  });
  it("restores the gutter when the card closes", () => {
    expect(left(2000, true).chat.left).toBeLessThan(471);
    expect(left(2000, false).chat).toMatchObject({ left: 471, width: 782 });
  });
  it("lets a mini player sit in the gutter without moving chat", () => {
    const player = { ...preview, width: 240, position: { x: 12, y: 200 } };
    const result = left(1700, false, player);
    expect(result.chat).toEqual(left(1700, false).chat);
    expect(result.frame!.x + result.frame!.width).toBeLessThanOrEqual(result.chat.left);
  });
});
