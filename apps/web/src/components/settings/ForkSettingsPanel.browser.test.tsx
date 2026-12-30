import "~/index.css";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { MessageBoxSettings } from "./ForkSettingsPanel";

it("changes each message box setting on its own and resets them together", async () => {
  const update = vi.fn();
  const view = (changed: Partial<typeof DEFAULT_UNIFIED_SETTINGS> = {}) => (
    <MessageBoxSettings
      settings={{ ...DEFAULT_UNIFIED_SETTINGS, microphoneButton: false, ...changed }}
      updateSettings={update}
    />
  );
  await using screen = await render(view(), { router: false });
  await userEvent.click(screen.getByRole("combobox", { name: "Side chat button" }));
  await userEvent.click(screen.getByRole("option", { name: "Joined to Send" }));
  expect(update).toHaveBeenLastCalledWith({ sideChatPlacement: "split" });
  await userEvent.click(screen.getByRole("button", { name: "Diagonal arrow" }));
  expect(update).toHaveBeenLastCalledWith({ sideChatIcon: "arrow" });
  await screen.getByRole("slider", { name: "Side chat icon size" }).fill("20");
  expect(update).toHaveBeenLastCalledWith({ sideChatIconSize: 20 });
  await userEvent.click(screen.getByRole("switch", { name: "Microphone button" }));
  expect(update).toHaveBeenLastCalledWith({ microphoneButton: true });
  await userEvent.click(screen.getByRole("button", { name: "Use defaults" }));
  expect(update).toHaveBeenLastCalledWith({
    sideChatPlacement: "tools",
    sideChatIcon: "chats",
    sideChatIconSize: 18,
    microphoneButton: true,
  });
});

it("previews every placement without moving the settings below it", async () => {
  const view = (sideChatPlacement: "tools" | "send" | "split" | "edge" | "off") => (
    <MessageBoxSettings
      settings={{ ...DEFAULT_UNIFIED_SETTINGS, sideChatPlacement }}
      updateSettings={() => {}}
    />
  );
  await using screen = await render(view("tools"), { router: false });
  const preview = () => screen.container.querySelector("[data-message-box-preview]")!;
  const height = preview().getBoundingClientRect().height;
  for (const place of ["tools", "send", "split", "edge", "off"] as const) {
    await screen.rerender(view(place));
    expect(
      preview().querySelectorAll("[data-side-chat-button], [data-side-chat-edge]"),
    ).toHaveLength(place === "off" ? 0 : 1);
    expect(preview().getBoundingClientRect().height).toBe(height);
  }
});
