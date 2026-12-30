import "~/index.css";
import { FORK_ARTWORK, type ForkArtwork } from "@t3tools/contracts/settings";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";

const artworkState = vi.hoisted(() => ({
  mode: "none" as "artwork" | "none",
  stage: "Latest",
  forkArtwork: "off" as ForkArtwork,
  theme: "dark" as "dark" | "light",
  hydrated: true,
}));

vi.mock("~/hooks/useSettings", () => ({
  useEnvironmentIdentificationMode: () => artworkState.mode,
  useClientSettings: (select: (settings: { forkArtwork: ForkArtwork }) => unknown) =>
    select(artworkState),
  useClientSettingsHydrated: () => artworkState.hydrated,
}));
vi.mock("../../hooks/useTheme", () => ({
  useTheme: () => ({ resolvedTheme: artworkState.theme }),
}));
vi.mock("../SidebarStageBackdrop", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../SidebarStageBackdrop")>();
  return {
    ...actual,
    useSidebarStageBackdropVariant: (mode: "artwork" | "none" = "artwork") =>
      actual.resolveSidebarArtworkVariant(artworkState.stage, mode, artworkState.forkArtwork),
  };
});

import { resolveSidebarArtworkVariant, SidebarStageBackdrop } from "../SidebarStageBackdrop";
import { ForkMark } from "../sidebar/ForkMark";
import { ComposerPrimaryActions } from "./ComposerPrimaryActions";

function renderActions(overrides: Partial<ComponentProps<typeof ComposerPrimaryActions>> = {}) {
  const backdrop = resolveSidebarArtworkVariant(
    artworkState.stage,
    artworkState.mode,
    artworkState.forkArtwork,
  );
  return render(
    <>
      <ForkMark />
      {backdrop ? <SidebarStageBackdrop variant={backdrop} /> : null}
      <ComposerPrimaryActions
        compact
        canOperateThread
        pendingAction={null}
        isRunning={false}
        canInterrupt={false}
        isSendBusy={false}
        sendDisabledReason={null}
        isEnvironmentUnavailable={false}
        isPreparingWorktree={false}
        hasSendableContent
        onPreviousPendingQuestion={() => {}}
        onInterrupt={() => {}}
        {...overrides}
      />
    </>,
    { router: false },
  );
}

function setup(artwork: ForkArtwork, theme: "dark" | "light" = "dark") {
  Object.assign(artworkState, {
    mode: "none",
    stage: "Latest",
    forkArtwork: artwork,
    theme,
    hydrated: true,
  });
}

describe("fork composer artwork", () => {
  it.each(["dark", "light"] as const)("renders each artwork option in %s", async (theme) => {
    for (const artwork of ["paint", "cats", "scribble", "off"] as const) {
      setup(artwork, theme);
      await using screen = await renderActions();
      const button = screen.container.querySelector('button[aria-label="Submit message"]');
      expect(button).not.toBeNull();
      expect(screen.container.querySelector('[aria-label="fork"]') !== null).toBe(
        artwork !== "off",
      );
      if (artwork === "paint" || artwork === "cats") {
        expect(button?.querySelector("img")?.getAttribute("src")).toBe(
          FORK_ARTWORK[artwork][theme].circle,
        );
        expect(
          screen.container.querySelector("[data-fork-artwork]")?.getAttribute("data-fork-artwork"),
        ).toBe(`${artwork}-${theme}`);
      } else {
        expect(screen.container.querySelector(".sidebar-stage-backdrop")).toBeNull();
        expect(button?.querySelector("img, [data-stage-art]")).toBeNull();
      }
    }
  });

  it.each([true, false])(
    "starts a side chat without submitting the form (split %s)",
    async (split) => {
      setup("paint");
      const onStart = vi.fn();
      const onSubmitMessage = vi.fn();
      await using screen = await renderActions({
        sideChat: {
          split,
          onStart,
          disabled: false,
          shortcut: "Alt+S",
          icon: "chats",
          iconSize: 20,
        },
        onSubmitMessage,
      });
      const side = screen.container.querySelector<HTMLButtonElement>(
        'button[aria-label="Send to side chat"]',
      )!;
      expect(Boolean(side.closest("[data-split-send]"))).toBe(split);
      expect(side.type).toBe("button");
      // the chosen size wins over the button's own, and the artwork stays on Send.
      expect(side.querySelector("svg")!.getBoundingClientRect().width).toBe(20);
      expect(side.querySelector("img")).toBeNull();
      side.click();
      expect(onStart).toHaveBeenCalledOnce();
      expect(onSubmitMessage).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])("leaves the caret in the message box (split %s)", async (split) => {
    setup("off");
    const onStart = vi.fn();
    await using screen = await renderActions({
      sideChat: { split, onStart, disabled: false, shortcut: null, icon: "chats", iconSize: 18 },
    });
    const box = document.createElement("textarea");
    screen.container.prepend(box);
    box.focus();
    await userEvent.click(screen.getByRole("button", { name: "Send to side chat" }));
    expect(onStart).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(box);
  });

  it("grows the side chat icon with the interface font", async () => {
    setup("off");
    document.documentElement.style.fontSize = "20px";
    try {
      await using screen = await renderActions({
        sideChat: {
          split: false,
          onStart: () => {},
          disabled: false,
          shortcut: null,
          icon: "chats",
          iconSize: 16,
        },
      });
      const icon = screen.container.querySelector("[data-side-chat-button] svg")!;
      expect(icon.getBoundingClientRect().width).toBe(20);
    } finally {
      document.documentElement.style.fontSize = "";
    }
  });

  it.each(["Nightly", "Dev"])("Off preserves upstream %s artwork", async (stage) => {
    setup("off");
    artworkState.stage = stage;
    artworkState.mode = "artwork";
    await using screen = await renderActions();
    expect(
      screen.container.querySelectorAll(
        `[data-stage-art="${stage === "Dev" ? "blueprint" : "nightly"}"]`,
      ),
    ).toHaveLength(2);
    expect(screen.container.querySelector('[aria-label="fork"]')).toBeNull();
  });

  it("does not show the fork mark before settings hydrate", async () => {
    setup("scribble");
    artworkState.hydrated = false;
    await using screen = await renderActions();
    expect(screen.container.querySelector('[aria-label="fork"]')).toBeNull();
  });

  it.each(["paint", "cats", "scribble"] as const)(
    "keeps %s status controls clear",
    async (artwork) => {
      setup(artwork);
      for (const state of [
        { isSendBusy: true },
        { isSendHeld: true },
        { isEditingQueuedMessage: true },
        { isRunning: true },
        { canResume: true, hasSendableContent: false },
        { isRunning: true, canInterrupt: true, hasSendableContent: false },
      ]) {
        await using screen = await renderActions({
          ...state,
          sideChat: {
            split: true,
            onStart: () => {},
            disabled: false,
            shortcut: null,
            icon: "arrow",
            iconSize: 16,
          },
        });
        expect(
          screen.container.querySelector(
            "[data-split-send] img, [data-split-send] [data-stage-art]",
          ),
        ).toBeNull();
        const button = screen.container.querySelector("button");
        expect(button).not.toBeNull();
        expect(button?.querySelector("img, [data-stage-art]")).toBeNull();
        expect(button?.querySelector("svg")).not.toBeNull();
      }
    },
  );
});
