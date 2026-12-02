import { memo, useLayoutEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { observeResize } from "~/lib/observeResize";
import { resolveSayStripLayout, type LayoutRect, type SayStripLayout } from "~/lib/sayStrip.logic";
import { cn } from "~/lib/utils";

const GUTTER_MAX_WIDTH = 440;
const GUTTER_MIN_WIDTH = 200;
const OBSTACLE_SELECTOR =
  "[data-thread-details-card], [data-preview-mini-player], [data-thread-find-bar]";

function relativeRect(rect: DOMRect, origin: DOMRect): LayoutRect {
  return {
    left: rect.left - origin.left,
    top: rect.top - origin.top,
    right: rect.right - origin.left,
    bottom: rect.bottom - origin.top,
  };
}

interface Placed {
  readonly layout: SayStripLayout;
  /** The composer stack's left and bottom in canvas coordinates, to place a side column inside it. */
  readonly stackLeft: number;
  readonly stackBottom: number;
}

/**
 * Measures the chat canvas around the composer stack the column is portalled into and resolves
 * where the column goes. Re-measures on resizes, the column's own included, so a fold or a
 * streaming panel settles into place as it grows.
 */
function useGutterPlacement(input: {
  slot: HTMLElement;
  column: HTMLElement | null;
}): Placed | null {
  const { slot, column } = input;
  const [placed, setPlaced] = useState<Placed | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures DOM geometry outside React (canvas, composer, floating cards)
  useLayoutEffect(() => {
    const stack = slot.closest<HTMLElement>('[data-chat-composer-stack="true"]');
    const canvas = slot.closest<HTMLElement>("[data-chat-canvas]");
    if (!stack || !canvas) return;
    let frame = 0;

    const measure = () => {
      frame = 0;
      const origin = canvas.getBoundingClientRect();
      const stackRect = relativeRect(stack.getBoundingClientRect(), origin);
      // the stack runs past the composer card into the safe-area spacer; align to the card
      const shell = stack.querySelector<HTMLElement>('[data-slot="composer-shell"]');
      const composer = shell ? relativeRect(shell.getBoundingClientRect(), origin) : stackRect;
      const obstacles = [...canvas.querySelectorAll<HTMLElement>(OBSTACLE_SELECTOR)]
        .map((element) => relativeRect(element.getBoundingClientRect(), origin))
        .filter((rect) => rect.right > rect.left && rect.bottom > rect.top);
      const layout = resolveSayStripLayout({
        canvas: { width: origin.width, height: origin.height },
        composer,
        obstacles,
        height: column?.offsetHeight ?? 0,
        maxWidth: GUTTER_MAX_WIDTH,
        minWidth: GUTTER_MIN_WIDTH,
      });
      setPlaced((previous) => {
        const next = { layout, stackLeft: stackRect.left, stackBottom: stackRect.bottom };
        return previous !== null && JSON.stringify(previous) === JSON.stringify(next)
          ? previous
          : next;
      });
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };

    measure();
    const observed: Element[] = [canvas, stack];
    if (column) observed.push(column);
    for (const element of canvas.querySelectorAll(OBSTACLE_SELECTOR)) observed.push(element);
    const stopObserving = observeResize(observed, schedule);
    return () => {
      stopObserving();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [slot, column]);

  return placed;
}

export type ComposerGutterKind = SayStripLayout["kind"];

/**
 * The column left of the composer that holds the caveman warm-up and the spoken summary strip,
 * stacked in that order. It sits in the gutter, bottom level with the composer, when the gutter is
 * wide enough clear of floating cards; otherwise it docks above the composer. Children learn which.
 */
export const ComposerGutter = memo(function ComposerGutter({
  slot,
  children,
}: {
  /** The empty box at the top of the composer stack the column renders into. */
  slot: HTMLElement;
  children: (kind: ComposerGutterKind) => ReactNode;
}) {
  const [column, setColumn] = useState<HTMLDivElement | null>(null);
  const placed = useGutterPlacement({ slot, column });
  const layout = placed?.layout ?? { kind: "dock" as const };
  const sideStyle: CSSProperties | undefined =
    layout.kind === "side" && placed !== null
      ? {
          position: "absolute",
          left: layout.left - placed.stackLeft,
          bottom: placed.stackBottom - layout.bottom,
          width: layout.width,
        }
      : undefined;

  return createPortal(
    <div
      ref={setColumn}
      data-composer-gutter={layout.kind === "side" ? "left" : "dock"}
      className={cn(
        "pointer-events-none flex flex-col",
        layout.kind === "side" ? "gap-4" : "gap-1",
      )}
      style={sideStyle}
    >
      {children(layout.kind)}
    </div>,
    slot,
  );
});
