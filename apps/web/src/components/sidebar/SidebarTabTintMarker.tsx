import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadTabTint } from "@t3tools/contracts/tabTint";
import { tabFocusLabel } from "@t3tools/shared/tabFocus";
import { memo, type MouseEvent as ReactMouseEvent } from "react";

import { focusTintedTab, TAB_TINT_HEX } from "~/lib/tabTintState";
import { cn } from "~/lib/utils";

import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/**
 * The Sidebery colour of browser tabs this thread opened, the row layout's `tabTint` item.
 * As a "stripe" it is a 3 px bar on the row's leading edge (the parent row must be
 * positioned); as a "dot" it sits inline where the layout puts it. Clicking brings that tab
 * forward. Only `click` is stopped, so the row still drags and opens its menu.
 */
export const SidebarTabTintMarker = memo(function SidebarTabTintMarker(props: {
  readonly threadId: ThreadId;
  readonly tabTint: Pick<ThreadTabTint, "color" | "focusUrl">;
  readonly form: "stripe" | "dot";
  /** the row is dimmed as settled history; the marker dims with it */
  readonly recede: boolean;
}) {
  const { tabTint } = props;
  const focusUrl = tabTint.focusUrl;
  const handleClick = (event: ReactMouseEvent) => {
    // the marker sits inside the row: a click on it must not open the thread
    event.preventDefault();
    event.stopPropagation();
    void focusTintedTab(focusUrl)
      .then(
        (opened) => opened,
        () => false,
      )
      .then((opened) => {
        if (opened) return;
        toastManager.add({
          type: "error",
          title: "Could not show the tab",
          description: tabFocusLabel(focusUrl),
        });
      });
  };
  const dot = props.form === "dot";
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Show tab in browser: ${tabFocusLabel(focusUrl)}`}
            data-testid={`sidebar-tab-tint-${props.threadId}`}
            data-tab-tint={tabTint.color}
            data-tab-tint-form={props.form}
            onClick={handleClick}
            className={cn(
              "group/tab-tint cursor-pointer outline-none",
              dot
                ? "inline-flex size-3 shrink-0 items-center justify-center"
                : "absolute inset-y-0 left-0 z-20 w-2.5",
            )}
          />
        }
      >
        <span
          aria-hidden
          className={cn(
            dot
              ? "size-2 rounded-full transition-[scale,opacity] duration-100 group-hover/tab-tint:scale-125 group-hover/tab-tint:opacity-100"
              : "absolute inset-y-2 left-0 w-[3px] rounded-r-full transition-[width,opacity] duration-100 group-hover/tab-tint:w-[5px] group-hover/tab-tint:opacity-100",
            props.recede && "opacity-60",
          )}
          style={{ backgroundColor: TAB_TINT_HEX[tabTint.color] }}
        />
      </TooltipTrigger>
      <TooltipPopup side="top">Show tab: {tabFocusLabel(focusUrl)}</TooltipPopup>
    </Tooltip>
  );
});
