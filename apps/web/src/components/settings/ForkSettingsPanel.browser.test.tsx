import "~/index.css";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { MessageBoxSettings } from "./ForkSettingsPanel";

it("keeps the two button settings independent and resets them together", async () => {
  const update = vi.fn();
  await using screen = await render(
    <MessageBoxSettings
      settings={{ ...DEFAULT_UNIFIED_SETTINGS, sideChatButton: "split", microphoneButton: false }}
      updateSettings={update}
    />,
    { router: false },
  );
  const split = screen.getByRole("button", { name: "Split send" });
  await expect.element(split).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "Off", exact: true }));
  expect(update).toHaveBeenLastCalledWith({ sideChatButton: "off" });
  await userEvent.click(screen.getByRole("switch", { name: "Microphone button" }));
  expect(update).toHaveBeenLastCalledWith({ microphoneButton: true });
  await userEvent.click(screen.getByRole("button", { name: "Use defaults" }));
  expect(update).toHaveBeenLastCalledWith({ sideChatButton: "separate", microphoneButton: true });
});
