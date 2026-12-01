import { ChevronDownIcon, ChevronUpIcon, RotateCwIcon, XIcon } from "lucide-react";
import { memo } from "react";

import { useCavemanWarmupStore, type CavemanWarmupTarget } from "~/cavemanWarmupStore";
import { toggleCavemanWarmup } from "~/lib/cavemanWarmupRunner";
import { cn } from "~/lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

function RowButton({
  label,
  onClick,
  children,
  className,
  expanded,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
  expanded?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        delay={0}
        render={
          <button
            aria-label={label}
            {...(expanded === undefined ? {} : { "aria-expanded": expanded })}
            onClick={onClick}
            type="button"
            className={cn(
              "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-[opacity,color,background-color] hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              className,
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}

/**
 * A long reply's caveman warm-up, above the spoken summary in the composer gutter. It streams in
 * as Claude writes it; a tall one scrolls. Folded, only its row stays, like the strip's.
 */
export const CavemanWarmupPanel = memo(function CavemanWarmupPanel({
  target,
  text,
  docked,
}: {
  target: CavemanWarmupTarget;
  /** The message the warm-up was made from, to ask again after a failure. */
  text: string | null;
  docked: boolean;
}) {
  const entry = useCavemanWarmupStore((state) => state.entries[target.messageId]);
  const folded = useCavemanWarmupStore((state) => state.folded);
  const toggleFolded = useCavemanWarmupStore((state) => state.toggleFolded);
  const close = useCavemanWarmupStore((state) => state.close);
  const status = entry?.status ?? "streaming";
  const waiting = status === "streaming" && (entry?.text.length ?? 0) === 0;
  const foldLabel = folded ? "Show warm-up" : "Fold warm-up";

  return (
    <div
      data-caveman-warmup={docked ? "dock" : "left"}
      data-caveman-warmup-status={status}
      data-caveman-warmup-first-text-ms={entry?.firstTextMs ?? undefined}
      className="group/warmup pointer-events-auto flex min-h-0 flex-col text-sm leading-relaxed text-muted-foreground"
    >
      <div className="-ms-1.5 flex items-center gap-1">
        <span className="flex items-center gap-1.5 ps-1.5 text-xs font-medium tracking-wide text-muted-foreground/80">
          {status === "streaming" ? <Spinner className="size-3" /> : null}
          Warm-up
        </span>
        <RowButton
          label={foldLabel}
          onClick={toggleFolded}
          expanded={!folded}
          className={cn("ms-auto", !folded && "opacity-0 group-hover/warmup:opacity-100 pointer-coarse:opacity-100")}
        >
          {folded ? <ChevronUpIcon className="size-3.5" /> : <ChevronDownIcon className="size-3.5" />}
        </RowButton>
        <RowButton label="Close warm-up" onClick={close}>
          <XIcon className="size-3.5" />
        </RowButton>
      </div>
      <div
        aria-hidden={folded}
        inert={folded}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
          folded ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div
            className={cn(
              "overflow-y-auto overscroll-contain pe-1 text-pretty text-foreground/85",
              docked ? "max-h-[35vh]" : "max-h-[min(60vh,40rem)]",
            )}
          >
            {waiting ? (
              <p className="text-muted-foreground/70">Reading the reply…</p>
            ) : status === "error" && (entry?.text.length ?? 0) === 0 ? (
              <div className="flex flex-col items-start gap-2">
                <p>{entry?.error ?? "The warm-up could not be written."}</p>
                {text === null ? null : (
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                    onClick={() => {
                      close();
                      toggleCavemanWarmup({ ...target, text });
                    }}
                  >
                    <RotateCwIcon className="size-3" />
                    Try again
                  </button>
                )}
              </div>
            ) : (
              <ChatMarkdown
                text={entry?.text ?? ""}
                cwd={undefined}
                isStreaming={status === "streaming"}
                className="text-sm leading-relaxed"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
