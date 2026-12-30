import type { SideChatIcon, SideChatPlacement } from "@t3tools/contracts/settings";
import {
  GitBranchIcon,
  MessageSquarePlusIcon,
  MessagesSquareIcon,
  PictureInPicture2Icon,
} from "lucide-react";
import { useGT } from "gt-react";
import type { ComponentProps, ComponentType, PointerEventHandler, SVGProps } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ComposerBanner } from "./ComposerBanner";

// lucide's diagonal arrow fills less than half of its box; this one weighs as much as the others.
function DiagonalArrowIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M20 20 4.5 4.5M4.5 15.5v-11h11" />
    </svg>
  );
}

export const SIDE_CHAT_ICONS: Record<SideChatIcon, ComponentType<SVGProps<SVGSVGElement>>> = {
  chats: MessagesSquareIcon,
  plus: MessageSquarePlusIcon,
  arrow: DiagonalArrowIcon,
  branch: GitBranchIcon,
  window: PictureInPicture2Icon,
};

export interface SideChatAction {
  onStart: () => void;
  disabled: boolean;
  shortcut: string | null;
  icon: SideChatIcon;
  iconSize: number;
}

/**
 * For the dock that holds an `edge` button. The button keeps the corner to itself, so folding a side
 * chat or wrapping the tabs never moves it.
 */
export const SIDE_CHAT_EDGE_DOCK =
  "relative has-data-[side-chat-edge]:min-h-[3.1875rem] max-sm:has-data-[side-chat-edge]:min-h-[3.4375rem] has-data-[side-chat-edge]:pe-11";

const keepFocus: PointerEventHandler = (event) => event.preventDefault();

/**
 * Starts a side chat from the message box. It is a tool beside Send, so it stays a muted line icon
 * in every artwork: only Send carries the picture.
 */
export function SideChatButton({
  action,
  hasDraft,
  place,
}: {
  action: SideChatAction;
  hasDraft: boolean;
  place: Exclude<SideChatPlacement, "off">;
}) {
  const gt = useGT();
  const Icon = SIDE_CHAT_ICONS[action.icon];
  const label = hasDraft ? gt`Send to side chat` : gt`Start side chat`;
  // inline, so the chosen size wins over the button's own icon size; in rem, so it grows with the
  // interface font like the paperclip beside it.
  const size = `${action.iconSize / 16}rem`;
  const icon = (
    <Icon
      aria-hidden="true"
      className={place === "tools" ? "translate-y-px" : undefined}
      style={{ width: size, height: size }}
    />
  );
  const button: ComponentProps<"button"> = {
    type: "button",
    "aria-label": label,
    disabled: action.disabled,
    onPointerDown: keepFocus,
    onClick: action.onStart,
  };
  const tooltip = (
    <>
      {label} {action.shortcut ? <kbd>{action.shortcut}</kbd> : null}
    </>
  );
  if (place === "edge") {
    return (
      <ComposerBanner.Root
        density="comfortable"
        width="content"
        data-composer-shoulder-tab
        data-side-chat-edge
        className="absolute end-0 bottom-0"
      >
        <SharedTooltipTrigger
          label={tooltip}
          render={
            <ComposerBanner.Row
              render={<button {...button} />}
              className="flex h-6 min-w-8 items-center justify-center text-muted-foreground transition-colors duration-150 hover:text-foreground disabled:opacity-50"
            />
          }
        >
          {icon}
        </SharedTooltipTrigger>
      </ComposerBanner.Root>
    );
  }
  return (
    <SharedTooltipTrigger
      label={tooltip}
      render={
        place !== "split" ? (
          <Button {...button} variant="ghost" size="icon-sm" data-side-chat-button />
        ) : (
          <button
            {...button}
            data-side-chat-button
            className={cn(
              // a 20px outer radius scales to 16px on desktop, keeping the inner corners near 3px.
              "flex h-9 w-11 shrink-0 cursor-pointer items-center justify-center rounded-l-3xl rounded-r-sm bg-foreground/6 text-muted-foreground transition-colors duration-150 enabled:hover:bg-foreground/12 enabled:hover:text-foreground disabled:cursor-default disabled:opacity-50 max-sm:pointer-coarse:h-11 sm:h-8 sm:w-10",
            )}
          />
        )
      }
    >
      {icon}
    </SharedTooltipTrigger>
  );
}
