import { createElement } from "react";
import { act, render } from "../test/render";

import { describe, expect, it, vi } from "vite-plus/test";

import { shortcutModifierStore, useShortcutModifierState } from "./shortcutModifierState";

it("tracks physical modifiers and clears a missed release on the next shortcut", () => {
  using _subscription = { [Symbol.dispose]: shortcutModifierStore.subscribe(() => {}) };
  const send = (type: "keydown" | "keyup", init: KeyboardEventInit) => {
    window.dispatchEvent(new KeyboardEvent(type, init));
    return shortcutModifierStore.getSnapshot();
  };
  const leftShift = { key: "Shift", code: "ShiftLeft" };
  const rightShift = { key: "Shift", code: "ShiftRight" };
  const meta = { key: "Meta", code: "MetaLeft" };

  send("keydown", leftShift);
  send("keydown", rightShift);
  expect(send("keyup", rightShift).shiftKey).toBe(true);

  // The window missed the left Shift release before Command was pressed.
  expect(send("keydown", meta)).toMatchObject({ metaKey: true, shiftKey: false });
  expect(send("keydown", { ...rightShift, metaKey: true })).toMatchObject({
    metaKey: true,
    shiftKey: true,
  });
  expect(send("keyup", { ...meta, metaKey: true, shiftKey: true })).toMatchObject({
    metaKey: false,
    shiftKey: true,
  });
  expect(send("keyup", { ...rightShift, shiftKey: true }).shiftKey).toBe(false);
});

function ModifierHints() {
  const state = useShortcutModifierState();
  return createElement("output", null, state.ctrlKey ? "shown" : "hidden");
}

describe("shortcut modifier hints", () => {
  it.each(["commit", "cancel"])("clears on Ctrl release after a Ctrl+Tab %s", async (outcome) => {
    await using screen = await render(createElement(ModifierHints), {
      // a bare hook host has no navigation.
      router: false,
    });
    const key = async (type: string, key: string, ctrlKey: boolean) => {
      await act(() => {
        window.dispatchEvent(new KeyboardEvent(type, { key, ctrlKey }));
      });
    };
    await key("keydown", "Control", true);
    await expect.element(screen.getByRole("status")).toHaveTextContent("shown");
    await key("keydown", "Tab", true);
    if (outcome === "cancel") await key("keydown", "Escape", true);
    await key("keyup", "Tab", true);
    await expect.element(screen.getByRole("status")).toHaveTextContent("shown");
    await key("keyup", "Control", false);
    await expect.element(screen.getByRole("status")).toHaveTextContent("hidden");
    await key("keydown", "Control", true);
    await act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    await expect.element(screen.getByRole("status")).toHaveTextContent("hidden");
  });

  it("clears when the document becomes hidden", async () => {
    await using screen = await render(createElement(ModifierHints), {
      // a bare hook host has no navigation.
      router: false,
    });
    await act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Control", ctrlKey: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", ctrlKey: true }));
    });
    await expect.element(screen.getByRole("status")).toHaveTextContent("shown");
    using _visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.element(screen.getByRole("status")).toHaveTextContent("hidden");
  });
});
