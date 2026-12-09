import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  PauseIcon,
  PlayIcon,
  RotateCwIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { useCavemanWarmupStore } from "~/cavemanWarmupStore";
import { claudeVoiceActive, useClaudeVoiceStore } from "~/claudeVoiceStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { getClientSettings, updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { shortcutLabelForCommand } from "~/keybindings";
import { offersCavemanWarmup } from "~/lib/cavemanWarmup.logic";
import { toggleCavemanWarmup } from "~/lib/cavemanWarmupRunner";
import { cn } from "~/lib/utils";
import {
  clampVoiceSpeed,
  dockModeOfReading,
  dockWords,
  latestReply,
  latestSaySummary,
  replyReadingId,
  resolveDockView,
  sayReadingId,
  VOICE_SPEED_MAX,
  VOICE_SPEED_MIN,
  VOICE_SPEED_STEP,
  warmupReadingId,
  wordReadState,
  type VoiceDockMode,
  type VoiceReading,
} from "~/lib/voiceDock.logic";
import { parseWarmup, type WarmupBlock, type WarmupWordPart } from "~/lib/warmupSpeech.logic";
import { registerCommands } from "~/shortcuts/dispatcher";
import { readAloudController } from "~/speech/readAloud";
import {
  readAloudAway,
  returnToReadAloud,
  subscribeReadAloudAway,
} from "~/speech/readAloudHighlight";
import { migrateSavedVoiceRate, readFromWord, stopVoice, toggleReading } from "~/speech/voiceDock";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { useVoiceDockStore } from "~/voiceDockStore";
import { Badge } from "../ui/badge";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { ComposerBanner } from "./ComposerBanner";
import { VoiceWaveform } from "./VoiceInputPill";

interface VoiceMessage {
  readonly id: string;
  readonly text: string;
  readonly streaming: boolean;
}

/**
 * Publishes what the open thread offers the voice dock: its newest summary and reply, the reply
 * a warm-up can be made from, and the text behind the open warm-up. Cleared when the thread
 * closes, so a dock never offers another thread's words.
 */
export function useVoiceDockSource(input: {
  threadRef: ScopedThreadRef | null;
  replyKey: string;
  messages: ReadonlyArray<VoiceMessage>;
}) {
  const { threadRef, replyKey, messages } = input;
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
  const summary = latestSaySummary(messages);
  const reply = latestReply(messages);
  const candidate = messages.findLast(
    (message) => !message.streaming && offersCavemanWarmup(message.text),
  );
  const openWarmupId = useCavemanWarmupStore((state) =>
    threadRef !== null &&
    state.open !== null &&
    state.open.threadId === threadRef.threadId &&
    state.open.environmentId === threadRef.environmentId
      ? state.open.messageId
      : null,
  );
  const warmupSourceText =
    openWarmupId === null
      ? null
      : (messages.find((message) => message.id === openWarmupId)?.text ?? null);
  const publish = useVoiceDockStore((state) => state.publish);
  const environmentId = threadRef?.environmentId ?? null;
  const threadId = threadRef?.threadId ?? null;
  // plain values, so the effect runs when what the dock offers changes, not on every delta
  const summaryId = summary?.messageId ?? null;
  const summarySay = summary?.say ?? null;
  const replyId = reply?.messageId ?? null;
  const replyText = reply?.text ?? null;
  const candidateId = candidate?.id ?? null;
  const candidateText = candidate?.text ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the thread's readable text to the dock above its composer, which ChatComposer renders apart from the timeline
  useEffect(() => {
    if (threadKey === null || environmentId === null || threadId === null) return;
    publish(threadKey, {
      threadRef: { environmentId, threadId },
      replyKey,
      summary:
        summaryId === null || summarySay === null
          ? null
          : { messageId: summaryId, say: summarySay },
      reply:
        replyId === null || replyText === null ? null : { messageId: replyId, text: replyText },
      warmupCandidate:
        candidateId === null || candidateText === null
          ? null
          : { messageId: candidateId, text: candidateText },
      warmupSourceText,
    });
    return () => publish(threadKey, null);
  }, [
    publish,
    threadKey,
    environmentId,
    threadId,
    replyKey,
    summaryId,
    summarySay,
    replyId,
    replyText,
    candidateId,
    candidateText,
    warmupSourceText,
  ]);
}

const ACTIVE_STATUSES = new Set(["loading", "playing", "paused"]);

/** Everything the dock and its folded tab read, for the thread above whose composer they sit. */
function useDockModel(threadRef: ScopedThreadRef) {
  const threadKey = scopedThreadKey(threadRef);
  const source = useVoiceDockStore((state) => state.sources[threadKey] ?? null);
  const folded = useVoiceDockStore((state) => state.folded);
  const selected = useVoiceDockStore((state) => state.selected);
  const state = useSyncExternalStore(
    readAloudController.subscribe,
    readAloudController.getSnapshot,
  );
  const warmup = useCavemanWarmupStore((store) =>
    store.open !== null &&
    store.open.threadId === threadRef.threadId &&
    store.open.environmentId === threadRef.environmentId
      ? store.open
      : null,
  );
  const warmupEntry = useCavemanWarmupStore((store) =>
    warmup === null ? undefined : store.entries[warmup.messageId],
  );
  const settings = useClientSettings((value) => value.readAloud);
  const claude = useClaudeVoiceStore(claudeVoiceActive);
  const active = state.id !== null && ACTIVE_STATUSES.has(state.status);
  const activeMode = active ? dockModeOfReading(state.id!) : null;
  const view = resolveDockView({
    hasSummary: source?.summary != null,
    hasWarmup: warmup !== null,
    hasReply: source?.reply != null,
    reading: active ? state : null,
    selected,
  });
  const parsedWarmup = warmupEntry ? parseWarmup(warmupEntry.text) : null;
  const readings: Partial<Record<VoiceDockMode, VoiceReading>> = {};
  if (source?.summary)
    readings.summary = {
      id: sayReadingId(source.summary.messageId),
      markdown: source.summary.say,
    };
  if (warmup && warmupEntry?.status === "done" && parsedWarmup && parsedWarmup.spoken.length > 0)
    readings.warmup = { id: warmupReadingId(warmup.messageId), markdown: parsedWarmup.spoken };
  if (source?.reply)
    readings.reply = {
      id: replyReadingId(source.replyKey, source.reply.messageId),
      markdown: source.reply.text,
    };
  const mode = view.mode;
  // the mode's own reading is the one in progress when it plays in that mode
  const modeIsActive = mode !== null && activeMode === mode;
  const status = modeIsActive ? state.status : "idle";
  const playable = settings.provider !== "off" || claude;
  return {
    source,
    folded,
    view,
    mode,
    state,
    active,
    activeMode,
    modeIsActive,
    status,
    readings,
    warmup,
    warmupEntry,
    parsedWarmup,
    settings,
    claude,
    playable,
  };
}

type DockModel = ReturnType<typeof useDockModel>;

/** Play or pause what the dock shows; while another mode speaks, the first press switches to this. */
function togglePlayback(model: DockModel) {
  const { mode, modeIsActive, readings } = model;
  if (mode === null) return;
  if (modeIsActive) {
    if (model.state.status === "paused") void readAloudController.resume();
    else readAloudController.pause();
    return;
  }
  const reading = readings[mode];
  if (reading) toggleReading(reading);
}

/** Ctrl+Alt+W, Ctrl+Alt+S and the play key, live while the dock's thread is open. */
function useDockCommands(model: DockModel) {
  const playPause = useStableCallback(() => togglePlayback(model));
  const toggleSummary = useStableCallback(() => {
    const store = useVoiceDockStore.getState();
    if (store.folded)
      store.show(model.view.modes.includes("summary") ? "summary" : (model.mode ?? "summary"));
    else store.setFolded(true);
  });
  const toggleWarmup = useStableCallback(() => {
    const candidate = model.source?.warmupCandidate;
    const store = useVoiceDockStore.getState();
    const open = model.warmup;
    if (open === null || (candidate && open.messageId !== candidate.messageId)) {
      if (candidate && model.source)
        toggleCavemanWarmup({ ...model.source.threadRef, ...candidate });
      return;
    }
    if (!store.folded && model.mode === "warmup") store.setFolded(true);
    else store.show("warmup");
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers keyboard commands with the app-global shortcut dispatcher
  useEffect(
    () =>
      registerCommands({
        "voice.playPause": (event) => {
          event.preventDefault();
          playPause();
        },
        "voice.toggleSummary": (event) => {
          event.preventDefault();
          toggleSummary();
        },
        "voice.toggleWarmup": (event) => {
          event.preventDefault();
          toggleWarmup();
        },
      }),
    [playPause, toggleSummary, toggleWarmup],
  );
}

/** A reading that starts switches the dock to its mode, so what speaks is what shows. */
function useFollowReadings() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the read-aloud controller, which lives outside React
  useEffect(() => {
    let last: string | null = readAloudController.getSnapshot().id;
    return readAloudController.subscribe(() => {
      const { id, status } = readAloudController.getSnapshot();
      if (id !== null && id !== last && ACTIVE_STATUSES.has(status))
        useVoiceDockStore.getState().select(dockModeOfReading(id));
      last = id;
    });
  }, []);
}

function useLevel(active: boolean) {
  const [level, setLevel] = useState(0);
  const view = useOwnerWindow();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the playing audio's loudness, which only the player reports
  useEffect(() => (active ? readAloudController.subscribeLevel(setLevel) : undefined), [active]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds a document listener that pauses reading when a page video or audio starts
  useEffect(() => {
    if (!active) return;
    // media events do not bubble, so only a capture listener hears every page video start; the
    // read-aloud audio is never in the document, so it does not pause itself
    const pauseForMedia = () => readAloudController.pause();
    view.document.addEventListener("play", pauseForMedia, true);
    return () => view.document.removeEventListener("play", pauseForMedia, true);
  }, [active, view]);
  return active ? level : 0;
}

/** Where the word being read is, as an offset in the reading's markdown; null when none is. */
function useSpokenAt(readingId: string | null) {
  const highlight = useSyncExternalStore(
    readAloudController.subscribeHighlight,
    readAloudController.getHighlight,
  );
  return readingId !== null && highlight?.id === readingId ? highlight.word.start : null;
}

function IconButton(props: {
  label: string;
  shortcut?: string | null;
  onClick: () => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  pressed?: boolean;
  expanded?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        delay={0}
        render={
          <button
            type="button"
            aria-label={props.label}
            {...(props.pressed === undefined ? {} : { "aria-pressed": props.pressed })}
            {...(props.expanded === undefined ? {} : { "aria-expanded": props.expanded })}
            disabled={props.disabled}
            onClick={props.onClick}
            className={cn(
              "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent [&>svg]:size-3.5",
              props.className,
            )}
          />
        }
      >
        {props.children}
      </TooltipTrigger>
      <TooltipPopup>
        <span className="flex items-center gap-2">
          <span>{props.label}</span>
          {props.shortcut ? (
            <kbd className="font-sans text-muted-foreground">{props.shortcut}</kbd>
          ) : null}
        </span>
      </TooltipPopup>
    </Tooltip>
  );
}

function PlayButton({ model, round = false }: { model: DockModel; round?: boolean }) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const { status, playable } = model;
  const label = !playable
    ? gt`Turn on a voice in Settings → Voice`
    : status === "playing" || status === "loading"
      ? gt`Pause`
      : status === "paused"
        ? gt`Resume`
        : model.mode === "warmup"
          ? gt`Read the warm-up`
          : model.mode === "reply"
            ? gt`Read the whole reply`
            : gt`Play the summary`;
  const ready = model.mode !== null && model.readings[model.mode] !== undefined;
  return (
    <IconButton
      label={label}
      shortcut={shortcutLabelForCommand(keybindings, "voice.playPause")}
      onClick={() => togglePlayback(model)}
      disabled={!playable || (!ready && !model.modeIsActive)}
      pressed={status === "playing"}
      className={cn(
        round && "rounded-full",
        status !== "idle" ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {status === "loading" ? (
        <Spinner className="size-3.5" />
      ) : status === "playing" ? (
        <PauseIcon className="fill-current" />
      ) : (
        <PlayIcon className="translate-x-px fill-current" />
      )}
    </IconButton>
  );
}

function useModeLabels() {
  const gt = useGT();
  return {
    summary: gt({ context: "the short spoken summary of a reply" })`Summary`,
    warmup: gt({ context: "a short caveman-voice version of a reply, read first" })`Warm-up`,
    reply: gt`Whole reply`,
    replyShort: gt({ context: "short for whole reply" })`Reply`,
  };
}

/** Summary, Warm-up, Whole reply: what the dock shows and plays. A dot marks the one speaking. */
function ModeSwitch({ model }: { model: DockModel }) {
  const gt = useGT();
  const labels = useModeLabels();
  const select = useVoiceDockStore((state) => state.select);
  if (model.view.modes.length < 2) {
    const only = model.mode;
    return only === null ? null : (
      <span className="truncate px-1.5 font-medium text-muted-foreground">
        {only === "reply" ? labels.reply : labels[only]}
      </span>
    );
  }
  return (
    <div
      role="radiogroup"
      aria-label={gt`What the voice reads`}
      className="flex min-w-0 items-center"
    >
      {model.view.modes.map((mode) => {
        const chosen = mode === model.mode;
        const speaking = model.activeMode === mode && !chosen;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={chosen}
            onClick={() => select(mode)}
            className={cn(
              "relative inline-flex h-6 shrink-0 cursor-pointer items-center rounded-md px-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              chosen
                ? "bg-foreground/7 font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {mode === "reply" ? (
              <>
                <span className="@max-[30rem]:hidden">{labels.reply}</span>
                <span className="@min-[30rem]:hidden">{labels.replyShort}</span>
              </>
            ) : (
              labels[mode]
            )}
            {speaking ? (
              <span
                aria-hidden
                className="absolute top-1 right-0.5 size-1 rounded-full bg-primary"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** The reading speed on the fork's 0.05 grid, one speed for every voice. */
function SpeedSlider({ speed }: { speed: number }) {
  const gt = useGT();
  const format = new Intl.NumberFormat(useFormattingLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? speed;
  const apply = (value: number) => {
    const next = clampVoiceSpeed(value);
    setDragging(next);
    void readAloudController.setSpeed(next);
  };
  const commit = () => {
    if (dragging === null) return;
    const next = dragging;
    setDragging(null);
    // commits onto the latest settings, not the ones the slider rendered with
    const current = getClientSettings().readAloud;
    if (next !== current.speed)
      void updateClientSettings({ readAloud: { ...current, speed: next } });
  };
  return (
    <label
      data-voice-speed="true"
      className="flex shrink-0 items-center gap-1.5 text-muted-foreground"
    >
      <input
        aria-label={gt`Reading speed`}
        aria-valuetext={`${format.format(shown)}×`}
        type="range"
        min={VOICE_SPEED_MIN}
        max={VOICE_SPEED_MAX}
        step={VOICE_SPEED_STEP}
        value={shown}
        onChange={(event) => apply(Number(event.currentTarget.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className={cn(
          "h-1 w-14 cursor-pointer appearance-none rounded-full bg-muted-foreground/25 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @max-[24rem]:w-10",
          "[&::-webkit-slider-thumb]:size-2.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-muted-foreground [&::-webkit-slider-thumb]:transition-colors hover:[&::-webkit-slider-thumb]:bg-foreground",
          "[&::-moz-range-thumb]:size-2.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-muted-foreground hover:[&::-moz-range-thumb]:bg-foreground",
        )}
      />
      <span className="w-[3.1em] tabular-nums">{format.format(shown)}×</span>
    </label>
  );
}

/** The summary as words: the one being read lights up, a click reads from that word. */
function SummaryWords({ reading, spokenAt }: { reading: VoiceReading; spokenAt: number | null }) {
  const words = dockWords(reading.markdown);
  return (
    <p className="text-pretty">
      {words.map((word) => {
        const read = wordReadState(word.start, spokenAt, word.start + word.text.length);
        return (
          <span key={word.start}>
            <span
              onClick={() => readFromWord(reading, word.start)}
              className={cn(
                "cursor-pointer rounded-xs box-decoration-clone transition-colors duration-150 hover:bg-foreground/6 hover:text-foreground",
                WORD_STYLE[read],
              )}
            >
              {word.text}
            </span>{" "}
          </span>
        );
      })}
    </p>
  );
}

const WORD_STYLE = {
  idle: undefined,
  read: "text-foreground",
  current: "bg-primary/15 text-foreground",
  ahead: "text-muted-foreground/65",
} as const;

const PART_STYLE: Record<WarmupWordPart["style"], string | undefined> = {
  plain: undefined,
  bold: "font-semibold text-foreground",
  code: "rounded-xs bg-muted px-0.5 font-mono text-[0.85em]",
};

/** The warm-up kept to the look of its Markdown, with the same word lighting as the summary. */
function WarmupWords(props: {
  blocks: ReadonlyArray<WarmupBlock>;
  spokenAt: number | null;
  reading: VoiceReading | null;
}) {
  const { reading, spokenAt } = props;
  return (
    <div className="flex flex-col">
      {props.blocks.map((block, blockIndex) => (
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
            const offset = word.offset;
            const length = word.parts.reduce((sum, part) => sum + part.text.length, 0);
            const read =
              offset === null ? "idle" : wordReadState(offset, spokenAt, offset + length);
            const clickable = reading !== null && offset !== null;
            return (
              // oxlint-disable-next-line react/no-array-index-key -- words never reorder
              <span key={wordIndex}>
                <span
                  onClick={clickable ? () => readFromWord(reading, offset) : undefined}
                  className={cn(
                    "rounded-xs box-decoration-clone transition-colors duration-150",
                    clickable && "cursor-pointer hover:bg-foreground/6 hover:text-foreground",
                    WORD_STYLE[read],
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

function WarmupBody({ model }: { model: DockModel }) {
  const gt = useGT();
  const reading = model.readings.warmup ?? null;
  const spokenAt = useSpokenAt(reading?.id ?? null);
  const entry = model.warmupEntry;
  const status = entry?.status ?? "streaming";
  if (status === "streaming" && (entry?.text.length ?? 0) === 0)
    return <p className="text-muted-foreground/70">{gt`Writing the warm-up…`}</p>;
  if (status === "error" && (entry?.text.length ?? 0) === 0) {
    const text = model.source?.warmupSourceText ?? null;
    const warmup = model.warmup;
    return (
      <div className="flex flex-col items-start gap-1.5">
        <p>{entry?.error ?? gt`The warm-up could not be written.`}</p>
        {text === null || warmup === null ? null : (
          <button
            type="button"
            className="-ms-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-foreground/6 hover:text-foreground"
            onClick={() => {
              useCavemanWarmupStore.getState().close();
              toggleCavemanWarmup({ ...warmup, text });
            }}
          >
            <RotateCwIcon className="size-3" />
            {gt`Try again`}
          </button>
        )}
      </div>
    );
  }
  return (
    <WarmupWords blocks={model.parsedWarmup?.blocks ?? []} spokenAt={spokenAt} reading={reading} />
  );
}

function SummaryBody({ model }: { model: DockModel }) {
  const reading = model.readings.summary ?? null;
  const spokenAt = useSpokenAt(reading?.id ?? null);
  return reading === null ? null : <SummaryWords reading={reading} spokenAt={spokenAt} />;
}

/** The mode's label, for the folded tab and a dock with a single mode. */
function useCurrentLabel(model: DockModel) {
  const labels = useModeLabels();
  return model.mode === null ? "" : model.mode === "reply" ? labels.reply : labels[model.mode];
}

/**
 * The voice dock, open: one row to play, pick the summary, the warm-up or the whole reply, see
 * it speak and set the speed, then the summary's or the warm-up's words under it, lit as they
 * are read. The whole reply lights up in the thread itself, so its dock is the row alone.
 * Sits in the composer's banner column; folded, {@link VoiceDockTab} stands in for it.
 */
export function VoiceDock({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const model = useDockModel(threadRef);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const away = useSyncExternalStore(subscribeReadAloudAway, readAloudAway);
  const level = useLevel(model.active && model.state.status === "playing");
  const setFolded = useVoiceDockStore((state) => state.setFolded);
  useDockCommands(model);
  useFollowReadings();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the speed the fork's old speed store saved into read-aloud settings, once
  useEffect(() => migrateSavedVoiceRate(), []);
  if (model.folded || model.mode === null) return null;
  const { mode } = model;
  const body = mode === "summary" || mode === "warmup";
  const awayHere = away !== null && model.activeMode === "reply";
  return (
    <ComposerBanner.Attachment className="transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none">
      <ComposerBanner.Root
        role="region"
        aria-label={gt`Voice`}
        data-voice-dock="open"
        data-voice-dock-mode={mode}
        data-voice-dock-state={model.state.status}
      >
        <div className="flex min-w-0 items-center gap-1">
          <PlayButton model={model} round />
          <ModeSwitch model={model} />
          {model.state.status === "loading" && model.modeIsActive ? (
            <span className="truncate text-muted-foreground/80 @max-[26rem]:hidden">
              {gt`Preparing`}
            </span>
          ) : null}
          <span className="ms-auto" />
          {awayHere ? (
            <Badge
              variant="info"
              size="control"
              className="shrink-0"
              render={<button type="button" onClick={returnToReadAloud} />}
            >
              {away === "above" ? <ArrowUpIcon /> : <ArrowDownIcon />}
              <span className="@max-[26rem]:hidden">{gt`Jump to current`}</span>
            </Badge>
          ) : null}
          {model.active ? (
            <div className="flex w-10 shrink-0 items-center @max-[22rem]:hidden">
              <VoiceWaveform level={model.state.status === "paused" ? 0 : level} />
            </div>
          ) : null}
          <SpeedSlider speed={model.settings.speed} />
          {mode === "warmup" ? (
            <IconButton
              label={gt`Close the warm-up`}
              onClick={() => {
                if (model.activeMode === "warmup") stopVoice();
                useCavemanWarmupStore.getState().close();
              }}
            >
              <XIcon />
            </IconButton>
          ) : null}
          {model.active ? (
            <IconButton label={gt`Stop reading`} onClick={stopVoice}>
              <SquareIcon className="size-3! fill-current" />
            </IconButton>
          ) : null}
          <IconButton
            label={gt`Fold the voice dock`}
            shortcut={shortcutLabelForCommand(keybindings, "voice.toggleSummary")}
            onClick={() => setFolded(true)}
            expanded
          >
            <ChevronDownIcon />
          </IconButton>
        </div>
        {body ? (
          <div
            data-voice-dock-text={mode}
            className="max-h-[min(30vh,16rem)] overflow-y-auto overscroll-contain px-2 pt-0.5 pb-1.5 text-sm leading-relaxed text-muted-foreground"
          >
            {mode === "summary" ? <SummaryBody model={model} /> : <WarmupBody model={model} />}
          </div>
        ) : null}
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
}

/**
 * The folded dock: a faint tab on the composer's shoulder beside Asks and Stash, with play and
 * the way back. It brightens while it speaks and under the pointer.
 */
export function VoiceDockTab({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const model = useDockModel(threadRef);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const level = useLevel(model.folded && model.active && model.state.status === "playing");
  const show = useVoiceDockStore((state) => state.setFolded);
  const label = useCurrentLabel(model);
  if (!model.folded || model.mode === null) return null;
  return (
    <ComposerBanner.Root
      density="comfortable"
      width="content"
      data-composer-shoulder-tab
      data-voice-dock="folded"
      className={cn(
        "transition-opacity duration-200 motion-reduce:transition-none",
        model.active
          ? "opacity-100"
          : "opacity-45 hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100",
      )}
    >
      <div className="flex items-center gap-0.5 ps-0.5">
        <PlayButton model={model} round />
        {model.active && model.state.status !== "loading" ? (
          <div className="flex w-6 items-center">
            <VoiceWaveform level={model.state.status === "paused" ? 0 : level} />
          </div>
        ) : null}
        <Tooltip>
          <TooltipTrigger
            delay={0}
            render={
              <button
                type="button"
                aria-expanded={false}
                aria-label={gt`Open the voice dock`}
                onClick={() => show(false)}
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md ps-1 pe-1.5 text-muted-foreground outline-none transition-colors hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            }
          >
            <span>{label}</span>
            <ChevronUpIcon className="size-3" />
          </TooltipTrigger>
          <TooltipPopup>
            <span className="flex items-center gap-2">
              <span>{gt`Open the voice dock`}</span>
              {shortcutLabelForCommand(keybindings, "voice.toggleSummary") ? (
                <kbd className="font-sans text-muted-foreground">
                  {shortcutLabelForCommand(keybindings, "voice.toggleSummary")}
                </kbd>
              ) : null}
            </span>
          </TooltipPopup>
        </Tooltip>
      </div>
    </ComposerBanner.Root>
  );
}
