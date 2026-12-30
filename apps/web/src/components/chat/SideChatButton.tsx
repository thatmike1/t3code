import type { SideChatIcon } from "@t3tools/contracts/settings";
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

const keepFocus: PointerEventHandler = (event) => event.preventDefault();

/**
 * Starts a side chat from the message box. It is a tool beside Send, so it stays a muted line icon
 * in every artwork: only Send carries the picture.
 */
export function SideChatButton({
  action,
  hasDraft,
  place,
  keepComposerFocus = true,
}: {
  action: SideChatAction;
  hasDraft: boolean;
  /** `icon` is a plain toolbar button, `split` the left half of Send, `edge` a shoulder tab. */
  place: "icon" | "split" | "edge";
  keepComposerFocus?: boolean;
}) {
  const gt = useGT();
  const Icon = SIDE_CHAT_ICONS[action.icon];
  const label = hasDraft ? gt`Send to side chat` : gt`Start side chat`;
  // inline, so the chosen size wins over the button's own icon size.
  const icon = (
    <Icon aria-hidden="true" style={{ width: action.iconSize, height: action.iconSize }} />
  );
  const button: ComponentProps<"button"> = {
    type: "button",
    "aria-label": label,
    disabled: action.disabled,
    onPointerDown: keepComposerFocus ? keepFocus : undefined,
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
        className="shrink-0"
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
        place === "icon" ? (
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
