import "~/index.css";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { ComposerBanner } from "./ComposerBanner";
import { SIDE_CHAT_EDGE_DOCK, SideChatButton } from "./SideChatButton";

it("keeps the top edge button in its corner however many tabs sit beside it", async () => {
  const view = (tabs: number, iconSize: number) => (
    <div style={{ width: 400, paddingTop: 200 }}>
      <ComposerBanner.Dock className={`${SIDE_CHAT_EDGE_DOCK} flex-wrap-reverse justify-end`}>
        {Array.from({ length: tabs }, (_, index) => (
          <ComposerBanner.Root key={index} width="content">
            <div className="h-6 w-28" />
          </ComposerBanner.Root>
        ))}
        <SideChatButton
          action={{ icon: "plus", iconSize, onStart: () => {}, disabled: false, shortcut: null }}
          hasDraft={false}
          place="edge"
        />
      </ComposerBanner.Dock>
    </div>
  );
  await using screen = await render(view(0, 18), { router: false });
  const fromCorner = () => {
    const edge = screen.container.querySelector("[data-side-chat-edge]")!;
    const button = edge.getBoundingClientRect();
    const dock = edge.parentElement!.getBoundingClientRect();
    return [dock.right - button.right, dock.bottom - button.bottom, button.width];
  };
  const alone = fromCorner();
  expect(alone.slice(0, 2)).toEqual([0, 0]);
  for (const [tabs, iconSize] of [
    [1, 12],
    [3, 18],
    [6, 24],
  ] as const) {
    await screen.rerender(view(tabs, iconSize));
    expect(fromCorner()).toEqual(alone);
  }
});
