import {
  ChevronDownIcon,
  ChevronUpIcon,
  PauseIcon,
  PlayIcon,
  RotateCwIcon,
  XIcon,
} from "lucide-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { memo, useEffect } from "react";

import { useCavemanWarmupStore, type CavemanWarmupTarget } from "~/cavemanWarmupStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { offersCavemanWarmup } from "~/lib/cavemanWarmup.logic";
import { openOrFoldCavemanWarmup, toggleCavemanWarmup } from "~/lib/cavemanWarmupRunner";
import {
  pauseSpeaking,
  resumeSpeaking,
  speak,
  stopSpeaking,
  useVoicePlayerStore,
  useVoiceProgressStore,
} from "~/lib/claudeVoicePlayer";
import { cn } from "~/lib/utils";
import { parseWarmup, type WarmupBlock, type WarmupWordPart } from "~/lib/warmupSpeech.logic";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { registerCommands } from "~/shortcuts/dispatcher";
import { GutterPanelLabel, VoiceSpeedSlider } from "./VoiceSpeedSlider";

/**
 * Ctrl+Alt+W, live while a server thread is open: opens the warm-up of the newest long reply,
 * asking for it if there is none yet, or folds and unfolds it once it shows. Nothing is written
 * until the key is pressed.
 */
export function useCavemanWarmupCommand(
  threadRef: ScopedThreadRef | null,
  messages: ReadonlyArray<{
    readonly id: string;
    readonly text: string;
    readonly streaming: boolean;
  }>,
) {
  const latest = messages.findLast(
    (message) => !message.streaming && offersCavemanWarmup(message.text),
  );
  const toggle = useStableCallback(() => {
    if (threadRef === null || latest === undefined) return;
    openOrFoldCavemanWarmup({
      environmentId: threadRef.environmentId,
      threadId: threadRef.threadId,
      messageId: latest.id,
      text: latest.text,
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers a keyboard command with the app-global shortcut dispatcher
  useEffect(
    () =>
      registerCommands({
        "voice.toggleWarmup": (event) => {
          event.preventDefault();
          toggle();
        },
      }),
    [toggle],
  );
}

/** The player's key for a warm-up, apart from the summary of the same message. */
export function warmupVoiceKey(messageId: string): string {
  return `caveman-warmup:${messageId}`;
}

/** Plays the warm-up from a word, or pauses and resumes it while it is the one reading. */
function toggleWarmupPlayback(spoken: string, key: string) {
  const { status, messageId } = useVoicePlayerStore.getState();
  if (messageId === key && status === "paused") return resumeSpeaking();
  if (messageId === key && status !== "idle") return pauseSpeaking();
  speak(spoken, { mode: "interrupt", messageId: key });
}

const PART_STYLE: Record<WarmupWordPart["style"], string | undefined> = {
  plain: undefined,
  bold: "font-semibold text-foreground",
  code: "rounded-xs bg-muted px-0.5 font-mono text-[0.85em]",
};

/**
 * The warm-up as words, kept to the look of its Markdown (bold labels, bullets, code). While it is
 * read aloud the spoken word lights up as on the summary strip; a click reads from that word.
 */
function WarmupWords({
  blocks,
  spokenIndex,
  active,
  onWord,
}: {
  blocks: ReadonlyArray<WarmupBlock>;
  spokenIndex: number;
  active: boolean;
  onWord: ((index: number) => void) | null;
}) {
  return (
    <div className="flex flex-col">
      {blocks.map((block, blockIndex) => (
        <p
          // oxlint-disable-next-line react/no-array-index-key -- blocks only grow at the end while streaming
          key={blockIndex}
          className={cn(
            block.gapBefore && "mt-2",
            block.kind === "item" && "relative ps-3.5",
            block.kind === "code" && "font-mono text-xs",
          )}
          style={block.depth > 0 ? { marginInlineStart: `${block.depth}rem` } : undefined}
        >
          {block.kind === "item" ? (
            <span aria-hidden className="absolute start-0.5 text-muted-foreground/70">
              •
            </span>
          ) : null}
          {block.words.map((word, wordIndex) => {
            const index = word.index;
            const clickable = onWord !== null && index !== null;
            return (
              // words never reorder, so the index is the word's identity
              // oxlint-disable-next-line react/no-array-index-key
              <span key={wordIndex}>
                <span
                  data-warmup-word={index ?? undefined}
                  onClick={clickable ? () => onWord(index) : undefined}
                  className={cn(
                    "rounded-xs transition-colors duration-150 box-decoration-clone",
                    clickable && "cursor-pointer hover:bg-accent hover:text-foreground",
                    !active || index === null
                      ? undefined
                      : index < spokenIndex
                        ? "text-foreground"
                        : index === spokenIndex
                          ? "bg-primary/15 text-foreground"
                          : "opacity-60",
                  )}
                >
                  {word.parts.map((part, partIndex) => (
                    // oxlint-disable-next-line react/no-array-index-key -- a word's parts never reorder
                    <span key={partIndex} className={PART_STYLE[part.style]}>
                      {part.text}
                    </span>
                  ))}
                </span>{" "}
              </span>
            );
          })}
        </p>
      ))}
    </div>
  );
}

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
  showSpeed = false,
}: {
  target: CavemanWarmupTarget;
  /** The message the warm-up was made from, to ask again after a failure. */
  text: string | null;
  docked: boolean;
  /** Whether the shared reading-speed slider sits in this row. */
  showSpeed?: boolean;
}) {
  const entry = useCavemanWarmupStore((state) => state.entries[target.messageId]);
  const folded = useCavemanWarmupStore((state) => state.folded);
  const toggleFolded = useCavemanWarmupStore((state) => state.toggleFolded);
  const close = useCavemanWarmupStore((state) => state.close);
  const status = entry?.status ?? "streaming";
  const waiting = status === "streaming" && (entry?.text.length ?? 0) === 0;
  const foldLabel = folded ? "Show warm-up" : "Fold warm-up";
  const key = warmupVoiceKey(target.messageId);
  const voice = useVoicePlayerStore((state) => (state.messageId === key ? state.status : "idle"));
  const spokenIndex = useVoiceProgressStore((state) =>
    state.messageId === key ? state.wordIndex : -1,
  );
  const warmupText = entry?.text ?? "";
  const parsed = parseWarmup(warmupText);
  const playable = status === "done" && parsed.spoken.length > 0;
  const speaking = voice !== "idle";
  const playLabel =
    voice === "playing" || voice === "loading"
      ? "Pause warm-up"
      : voice === "paused"
        ? "Resume warm-up"
        : "Read warm-up aloud";

  return (
    <div
      data-caveman-warmup={docked ? "dock" : "left"}
      data-caveman-warmup-status={status}
      data-caveman-warmup-first-text-ms={entry?.firstTextMs ?? undefined}
      className="group/warmup pointer-events-auto flex min-h-0 flex-col text-sm leading-relaxed text-muted-foreground"
    >
      <div className="-ms-1.5 flex items-center gap-1">
        <GutterPanelLabel>
          {status === "streaming" ? <Spinner className="size-3" /> : null}
          Warm-up
        </GutterPanelLabel>
        <span className="ms-auto" />
        {showSpeed ? <VoiceSpeedSlider /> : null}
        {playable ? (
          <RowButton
            label={playLabel}
            onClick={() => toggleWarmupPlayback(parsed.spoken, key)}
            className={cn(speaking && "bg-accent/60 text-foreground")}
          >
            {voice === "loading" ? (
              <Spinner className="size-3.5" />
            ) : voice === "playing" ? (
              <PauseIcon className="size-3.5 fill-current" />
            ) : (
              <PlayIcon className="size-3.5 translate-x-px fill-current" />
            )}
          </RowButton>
        ) : null}
        <RowButton
          label={foldLabel}
          onClick={toggleFolded}
          expanded={!folded}
          className={cn(
            !folded && "opacity-0 group-hover/warmup:opacity-100 pointer-coarse:opacity-100",
          )}
        >
          {folded ? (
            <ChevronUpIcon className="size-3.5" />
          ) : (
            <ChevronDownIcon className="size-3.5" />
          )}
        </RowButton>
        <RowButton
          label="Close warm-up"
          onClick={() => {
            if (speaking) stopSpeaking();
            close();
          }}
        >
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
              <WarmupWords
                blocks={parsed.blocks}
                spokenIndex={spokenIndex}
                active={speaking}
                onWord={
                  playable
                    ? (word) => {
                        // a click that ends a text selection is left alone
                        if (window.getSelection()?.isCollapsed === false) return;
                        speak(parsed.spoken, {
                          mode: "interrupt",
                          messageId: key,
                          startWord: word,
                        });
                      }
                    : null
                }
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
