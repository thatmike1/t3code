import { expect, it, vi } from "vite-plus/test";
import { cdp } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { installMiddleClickAutoscroll } from "./middleClickAutoscroll";

const anchor = () => document.querySelector("[data-autoscroll-anchor]");

function mouse(
  type: "mousePressed" | "mouseMoved" | "mouseReleased",
  { x, y }: { x: number; y: number },
  held: boolean,
) {
  const frame = window.frameElement?.getBoundingClientRect();
  return cdp().send("Input.dispatchMouseEvent", {
    type,
    x: x + (frame?.left ?? 0),
    y: y + (frame?.top ?? 0),
    button: type === "mouseMoved" ? "none" : "middle",
    buttons: held ? 4 : 0,
    clickCount: 1,
  });
}

it("latches a click and scrolls the nearest overflowing ancestor on its supported axis", async () => {
  // the fixture only needs real layout and mouse events.
  await using screen = await render(
    <div data-testid="outer" style={{ width: 240, height: 240, overflowY: "auto" }}>
      <div data-testid="inner" style={{ width: 200, height: 100, overflowX: "auto" }}>
        <div style={{ width: 600, height: 50, overflow: "hidden" }}>
          <div style={{ height: 100 }}>Wide content with clipped vertical overflow</div>
        </div>
      </div>
      <div style={{ height: 600 }} />
    </div>,
    { router: false },
  );
  using cleanup = new DisposableStack();
  cleanup.defer(installMiddleClickAutoscroll());
  const outer = screen.getByTestId("outer").element();
  const inner = screen.getByTestId("inner").element();
  const rect = inner.getBoundingClientRect();
  const point = { x: rect.left + 20, y: rect.top + 20 };
  await mouse("mousePressed", point, true);
  await mouse("mouseReleased", point, false);
  expect(anchor()?.textContent).toBe("↔");

  await mouse("mouseMoved", { x: point.x + 95, y: point.y + 35 }, false);
  await vi.waitFor(() => expect(inner.scrollLeft).toBeGreaterThan(0));
  expect(outer.scrollTop).toBe(0);
  await mouse("mousePressed", point, true);
  await mouse("mouseReleased", point, false);
  expect(anchor()).toBeNull();
});

it("owns a composer drag only until release and leaves links, local handlers and terminals alone", async () => {
  const onAuxClick = vi.fn((event: React.MouseEvent) => {
    event.preventDefault();
    return event.currentTarget.textContent;
  });
  // the fixture only needs real layout and mouse events.
  await using screen = await render(
    <div
      className="composer-tiptap"
      data-testid="composer"
      contentEditable
      suppressContentEditableWarning
      style={{ width: 300, height: 180, overflowY: "auto" }}
    >
      <div data-testid="plain" style={{ height: 125 }}>
        Draft text
      </div>
      <div>
        <a href="/elsewhere" onAuxClick={onAuxClick}>
          Link
        </a>
      </div>
      <div>
        <span data-markdown-copy="file">File reference</span>
      </div>
      <div>
        <button onAuxClick={onAuxClick}>Toolbar action</button>
      </div>
      <div>
        <span onMouseDown={(event) => event.preventDefault()}>Custom action</span>
      </div>
      <div data-terminal-owner="drawer">Terminal</div>
      <div style={{ height: 600 }} />
    </div>,
    { router: false },
  );
  using cleanup = new DisposableStack();
  cleanup.defer(installMiddleClickAutoscroll());
  const composer = screen.getByTestId("composer").element();
  const rect = composer.getBoundingClientRect();
  const point = { x: rect.left + 20, y: rect.top + 20 };
  const drag = { x: point.x, y: point.y + 90 };
  const release = vi.fn((event: MouseEvent) => event.defaultPrevented);
  window.addEventListener("mouseup", release);
  cleanup.defer(() => window.removeEventListener("mouseup", release));

  await mouse("mousePressed", point, true);
  await mouse("mouseMoved", drag, true);
  await vi.waitFor(() => expect(composer.scrollTop).toBeGreaterThan(0));
  await mouse("mouseReleased", drag, false);
  expect(anchor()).toBeNull();
  expect(release.mock.results.at(-1)?.value).toBe(true);

  composer.scrollTop = 0;
  for (const label of ["Link", "File reference", "Toolbar action", "Custom action", "Terminal"]) {
    const target = screen.getByText(label, { exact: true }).element();
    target.scrollIntoView({ block: "nearest" });
    const rect = target.getBoundingClientRect();
    const visiblePoint = { x: rect.left + 5, y: rect.top + 5 };
    expect(target.contains(document.elementFromPoint(visiblePoint.x, visiblePoint.y))).toBe(true);
    await mouse("mousePressed", visiblePoint, true);
    expect(anchor()).toBeNull();
    await mouse("mouseReleased", visiblePoint, false);
  }
  expect(onAuxClick.mock.results.map((result) => result.value)).toEqual(["Link", "Toolbar action"]);
});
