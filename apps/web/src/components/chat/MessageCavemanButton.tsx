import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { BoneIcon } from "lucide-react";
import { memo } from "react";

import { useCavemanWarmupStore } from "~/cavemanWarmupStore";
import { offersCavemanWarmup } from "~/lib/cavemanWarmup.logic";
import { toggleCavemanWarmup } from "~/lib/cavemanWarmupRunner";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/**
 * Opens a short caveman-voice warm-up of a long reply in the gutter beside the composer, to read
 * before the reply itself; a second click closes it. Only long replies offer it.
 */
export const MessageCavemanButton = memo(function MessageCavemanButton({
  threadRef,
  messageId,
  text,
}: {
  threadRef: ScopedThreadRef;
  messageId: string;
  text: string;
}) {
  const open = useCavemanWarmupStore(
    (state) =>
      state.open?.messageId === messageId &&
      state.open.threadId === threadRef.threadId &&
      state.open.environmentId === threadRef.environmentId,
  );
  const streaming = useCavemanWarmupStore(
    (state) => state.entries[messageId]?.status === "streaming",
  );
  if (!offersCavemanWarmup(text)) return null;
  const label = open ? "Close warm-up" : "Caveman warm-up";

  return (
    <Tooltip>
      <TooltipTrigger
        delay={0}
        render={
          <Button
            aria-label={label}
            aria-pressed={open}
            data-caveman-warmup-button="true"
            onClick={() =>
              toggleCavemanWarmup({
                environmentId: threadRef.environmentId,
                threadId: threadRef.threadId,
                messageId,
                text,
              })
            }
            type="button"
            size="xs"
            variant="ghost-muted"
          />
        }
      >
        {streaming && open ? (
          <Spinner className="size-3" />
        ) : (
          <BoneIcon className={open ? "size-3 text-primary" : "size-3"} />
        )}
      </TooltipTrigger>
      <TooltipPopup>
        <div className="flex flex-col gap-1 py-0.5">
          <p className="font-medium">{label}</p>
          {open ? null : (
            <p className="text-muted-foreground">
              A short version to read first, beside the composer.
            </p>
          )}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
});
