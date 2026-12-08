const DEAD_ZONE = 8;
const MIDDLE_BUTTON = 1;
const MIDDLE_BUTTON_MASK = 4;
const EXCLUDED_TARGETS = [
  "a[href]",
  "area[href]",
  "button",
  "input",
  "select",
  '[role="link"]',
  "[data-markdown-copy]",
  "[data-active-tab]",
  "[data-server-browser-surface]",
  "[data-terminal-owner]",
  "[data-thread-terminal-drawer]",
].join(",");

function findAutoscrollTarget(path: EventTarget[]) {
  for (const node of path) {
    if (!(node instanceof Element)) continue;
    const overflowsX = node.scrollWidth > node.clientWidth;
    const overflowsY = node.scrollHeight > node.clientHeight;
    if (!overflowsX && !overflowsY) continue;
    const { overflowX, overflowY } = getComputedStyle(node);
    const isPageScroller = node === document.scrollingElement;
    const canScroll = (overflow: string) =>
      overflow === "auto" || overflow === "scroll" || (isPageScroller && overflow === "visible");
    const horizontal = overflowsX && canScroll(overflowX);
    const vertical = overflowsY && canScroll(overflowY);
    if (horizontal || vertical) return { element: node, horizontal, vertical };
  }

  return null;
}

export function autoscrollSpeed(distance: number): number {
  const offset = Math.abs(distance) - DEAD_ZONE;
  if (offset <= 0) return 0;
  return Math.sign(distance) * Math.min(2800, offset * (5 + offset / 16));
}

export function installMiddleClickAutoscroll() {
  let active:
    | (NonNullable<ReturnType<typeof findAutoscrollTarget>> & {
        anchor: HTMLElement;
        x: number;
        y: number;
        dragged: boolean;
      })
    | undefined;
  let ownedPress = false;
  let suppressAuxClick = false;
  let cancelingPress = false;
  let frame: number | undefined;
  let lastTime: number | undefined;
  let speedX = 0;
  let speedY = 0;
  let remainderX = 0;
  let remainderY = 0;

  function pause() {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
    lastTime = undefined;
    remainderX = 0;
    remainderY = 0;
  }

  function stop() {
    pause();
    active?.anchor.remove();
    active = undefined;
  }

  function scroll(time: number) {
    if (!active?.element.isConnected) {
      stop();
      return;
    }
    const seconds = Math.min(time - (lastTime ?? time), 32) / 1000;
    lastTime = time;
    remainderX += speedX * seconds;
    remainderY += speedY * seconds;
    const left = Math.trunc(remainderX);
    const top = Math.trunc(remainderY);
    if (left || top) {
      active.element.scrollBy({ left, top, behavior: "instant" });
      remainderX -= left;
      remainderY -= top;
    }
    frame = window.requestAnimationFrame(scroll);
  }

  function cancelOnPress(event: MouseEvent) {
    if (event.button === MIDDLE_BUTTON) ownedPress = false;
    suppressAuxClick = false;
    cancelingPress = active !== undefined;
    if (active) stop();
  }

  function start(event: MouseEvent) {
    if (event.button !== MIDDLE_BUTTON || event.defaultPrevented) return;
    const path = event.composedPath();
    if (path.some((node) => node instanceof Element && node.matches(EXCLUDED_TARGETS))) return;
    const target = findAutoscrollTarget(path);
    const inComposer =
      event.target instanceof Element && event.target.closest(".composer-tiptap") !== null;
    if (!target && !inComposer) return;

    // linux Chromium can paste PRIMARY on release, so cancel both halves of an owned press.
    event.preventDefault();
    ownedPress = true;
    if (!target || cancelingPress) return;

    const anchor = document.createElement("div");
    anchor.setAttribute("data-autoscroll-anchor", "");
    anchor.setAttribute("aria-hidden", "true");
    anchor.className =
      "pointer-events-none fixed z-[2147483647] grid size-6 -translate-1/2 place-items-center rounded-full border border-foreground/60 bg-background text-sm leading-none text-foreground shadow-sm select-none";
    anchor.style.left = `${event.clientX}px`;
    anchor.style.top = `${event.clientY}px`;
    anchor.textContent = target.horizontal ? (target.vertical ? "✥" : "↔") : "↕";
    active = { ...target, anchor, x: event.clientX, y: event.clientY, dragged: false };
    document.body.append(anchor);
  }

  function move(event: MouseEvent) {
    if (!active) return;
    if (!active.element.isConnected || (ownedPress && !(event.buttons & MIDDLE_BUTTON_MASK))) {
      ownedPress = false;
      stop();
      return;
    }

    const dx = event.clientX - active.x;
    const dy = event.clientY - active.y;
    if (ownedPress && Math.max(Math.abs(dx), Math.abs(dy)) > DEAD_ZONE) active.dragged = true;

    speedX = active.horizontal ? autoscrollSpeed(dx) : 0;
    speedY = active.vertical ? autoscrollSpeed(dy) : 0;
    if (!speedX && !speedY) pause();
    else if (frame === undefined) frame = window.requestAnimationFrame(scroll);
  }

  function release(event: MouseEvent) {
    if (event.button !== MIDDLE_BUTTON || !ownedPress) return;
    event.preventDefault();
    ownedPress = false;
    suppressAuxClick = true;
    if (
      active &&
      (active.dragged ||
        Math.max(Math.abs(event.clientX - active.x), Math.abs(event.clientY - active.y)) >
          DEAD_ZONE)
    ) {
      stop();
    }
  }

  function auxClick(event: MouseEvent) {
    if (event.button !== MIDDLE_BUTTON || !suppressAuxClick) return;
    suppressAuxClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function escape(event: KeyboardEvent) {
    if (active && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      stop();
    }
  }

  function leaveWindow(event: MouseEvent) {
    if (event.relatedTarget === null && ownedPress) stop();
  }

  function blur() {
    stop();
    ownedPress = false;
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  window.addEventListener("mousedown", cancelOnPress, { capture: true, signal });
  // start after local handlers so they can claim the middle button with preventDefault.
  window.addEventListener("mousedown", start, { signal });
  window.addEventListener("mousemove", move, { capture: true, signal });
  window.addEventListener("mouseup", release, { capture: true, signal });
  window.addEventListener("auxclick", auxClick, { capture: true, signal });
  window.addEventListener("mouseout", leaveWindow, { signal });
  window.addEventListener("keydown", escape, { capture: true, signal });
  window.addEventListener("wheel", stop, { capture: true, passive: true, signal });
  window.addEventListener("blur", blur, { signal });
  return () => {
    listeners.abort();
    stop();
  };
}
