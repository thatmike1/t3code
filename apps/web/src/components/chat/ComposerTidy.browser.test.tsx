import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { ComposerTidyTab, type ComposerTidy } from "./ComposerTidy";

it("reserves one slot as Tidy appears, runs, and becomes Asks", async () => {
  const tidy: ComposerTidy = {
    running: false,
    result: null,
    run: vi.fn(),
    undo: vi.fn(),
    addAsk: vi.fn(),
  };
  const tab = (length: number, state: Partial<ComposerTidy> = {}) => (
    <ComposerTidyTab length={length} tidy={{ ...tidy, ...state }} />
  );
  await using screen = await render(tab(299), { router: false });
  const slot = () => screen.container.querySelector<HTMLElement>("[data-tidy-slot]")!;
  const width = slot().getBoundingClientRect().width;
  expect(width).toBeGreaterThan(0);
  expect(slot().inert).toBe(true);
  for (const [length, shown] of [
    [300, true],
    [260, true],
    [259, false],
    [299, false],
    [320, true],
  ] as const) {
    await screen.rerender(tab(length));
    expect(slot().inert).toBe(!shown);
  }
  slot().querySelector("button")!.click();
  expect(tidy.run).toHaveBeenCalledOnce();
  await screen.rerender(tab(320, { running: true }));
  expect(slot().querySelector("button")!.disabled).toBe(true);
  await screen.rerender(
    tab(40, {
      result: {
        previous: "draft",
        tidied: "short",
        asks: [{ ask: "Which colour?", answered: false }],
        warmed: false,
      },
    }),
  );
  expect(slot().textContent).toContain("Asks");
  expect(slot().getBoundingClientRect().width).toBe(width);
});
