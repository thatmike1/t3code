import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { type M, useGT, useMessages } from "gt-react";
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
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";

import { useCavemanWarmupStore } from "~/cavemanWarmupStore";
import { claudeVoiceActive, useClaudeVoiceStore } from "~/claudeVoiceStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { getClientSettings, updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { shortcutLabelForCommand } from "~/keybindings";
import { offersCavemanWarmup } from "~/lib/cavemanWarmup.logic";
import { toggleCavemanWarmup } from "~/lib/cavemanWarmupRunner";
import { cn } from "~/lib/utils";
import {
  clampVoiceSpeed,
  DOCK_SNAKE_MS,
  DOCK_SNAKE_PHASES,
  DOCK_SWELL_EASING,
  dockModeOfReading,
  dockSnake,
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
  type DockBox,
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
import { useVoiceDockStore, type VoiceDockMorph } from "~/voiceDockStore";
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
  const morph = useVoiceDockStore((state) => state.morph);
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
    morph,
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
function togglePlayback(model: DockModel, m: M) {
  const { mode, modeIsActive, readings } = model;
  if (mode === null) return;
  if (modeIsActive) {
    if (model.state.status === "paused") void readAloudController.resume();
    else readAloudController.pause();
    return;
  }
  const reading = readings[mode];
  if (reading) toggleReading(reading, m);
}

/** Ctrl+Alt+W, Ctrl+Alt+S and the play key, live while the dock's thread is open. */
function useDockCommands(model: DockModel) {
  const m = useMessages();
  const playPause = useStableCallback(() => togglePlayback(model, m));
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
  const m = useMessages();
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
      onClick={() => togglePlayback(model, m)}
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
      className="flex shrink-0 items-center gap-1.5 text-muted-foreground @max-[16rem]:hidden"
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
      <span className="w-[3.1em] tabular-nums @max-[18rem]:hidden">{format.format(shown)}×</span>
    </label>
  );
}

/** The summary as words: the one being read lights up, a click reads from that word. */
function SummaryWords({ reading, spokenAt }: { reading: VoiceReading; spokenAt: number | null }) {
  const m = useMessages();
  const words = dockWords(reading.markdown);
  return (
    <p className="text-pretty">
      {words.map((word) => {
        const read = wordReadState(word.start, spokenAt, word.start + word.text.length);
        return (
          <span key={word.start}>
            <span
              onClick={() => readFromWord(reading, word.start, m)}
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
  const m = useMessages();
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
                  onClick={clickable ? () => readFromWord(reading, offset, m) : undefined}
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

/**
 * The voice dock, open: a row to play, pick Summary, Warm-up or Whole reply and set the speed,
 * over the summary's or warm-up's words, lit as read (a whole reply lights up in the thread).
 * Folded, {@link VoiceDockGutter} or, without a gutter, {@link VoiceDockShoulderTab} stands in.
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
  // folding keeps the dock in place until the shell has taken over from it
  if (model.mode === null || (model.folded && model.morph !== "fold")) return null;
  const { mode } = model;
  const morphing = model.morph !== null;
  const body = mode === "summary" || mode === "warmup";
  const awayHere = away !== null && model.activeMode === "reply";
  return (
    <ComposerBanner.Attachment
      data-voice-dock-attachment
      className={cn(!morphing && "transition-opacity duration-150 ease-out starting:opacity-0")}
    >
      <ComposerBanner.Root
        role="region"
        aria-label={gt`Voice`}
        data-voice-dock="open"
        data-voice-dock-mode={mode}
        data-voice-dock-state={model.state.status}
        data-voice-dock-morph={model.morph ?? undefined}
        data-voice-dock-settled={morphing ? undefined : "true"}
        className={cn(
          "px-1.5 [--composer-banner-padding-block:--spacing(1.5)]",
          morphing && "pointer-events-none",
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5">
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
          {model.active && model.state.status === "playing" ? (
            <div className="flex w-10 shrink-0 items-center @max-[22rem]:hidden">
              <VoiceWaveform level={level} />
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
            className="max-h-[min(30vh,16rem)] overflow-y-auto overscroll-contain px-2.5 pt-1 pb-2 text-sm leading-relaxed text-muted-foreground"
          >
            {mode === "summary" ? <SummaryBody model={model} /> : <WarmupBody model={model} />}
          </div>
        ) : null}
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
}

// the folded tab and the shell that travels between it and the dock share the composer's glass,
// so the tab reads as a sliver of the composer and the shell lands on the dock without a seam
const GLASS = cn(
  "border border-(--chat-composer-outline) bg-(--chat-composer-glass-surface)/(--glass-opacity) backdrop-blur-(--glass-blur) backdrop-saturate-(--glass-saturation)",
  "not-supports-[((backdrop-filter:blur(1px))_or_(-webkit-backdrop-filter:blur(1px)))]:bg-(--chat-composer-glass-surface)",
);

// three bars at rest heights, an echo of the dock's waveform; they lift with the voice
const GLYPH_BARS = [0.45, 1, 0.65] as const;

/** The tabs' mark. Still unless audio plays, then each bar follows the voice a beat apart. */
const DockGlyph = memo(function DockGlyph({
  level,
  live,
  className,
}: {
  level: number;
  live: boolean;
  className?: string;
}) {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const barsRef = useRef<Array<HTMLSpanElement | null>>([]);
  const levelsRef = useRef<number[]>(GLYPH_BARS.map(() => 0));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the bars by style as the player reports loudness, without re-rendering them
  useEffect(() => {
    const levels = levelsRef.current;
    levels.copyWithin(0, 1);
    levels[levels.length - 1] = live && !reducedMotion ? level : 0;
    barsRef.current.forEach((bar, index) => {
      if (!bar) return;
      const rest = GLYPH_BARS[index] ?? 1;
      const lift = levels[(index + 1) % levels.length] ?? 0;
      bar.style.transform = `scaleY(${Math.min(1, rest * (0.8 + lift * 0.9))})`;
    });
  }, [level, live, reducedMotion]);
  return (
    <span aria-hidden className={cn("flex h-3 items-center gap-0.5", className)}>
      {GLYPH_BARS.map((rest, index) => (
        <span
          // oxlint-disable-next-line react/no-array-index-key -- a fixed set of bars
          key={index}
          ref={(bar) => {
            barsRef.current[index] = bar;
          }}
          className="h-full w-0.5 origin-center rounded-full bg-current transition-transform duration-150 ease-out motion-reduce:transition-none"
          style={{ transform: `scaleY(${rest * 0.8})` }}
        />
      ))}
    </span>
  );
});

function OpenDockTooltip() {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const shortcut = shortcutLabelForCommand(keybindings, "voice.toggleSummary");
  return (
    <TooltipPopup>
      <span className="flex items-center gap-2">
        <span>{gt`Open the voice dock`}</span>
        {shortcut ? <kbd className="font-sans text-muted-foreground">{shortcut}</kbd> : null}
      </span>
    </TooltipPopup>
  );
}

/**
 * Plays the snake: the tab hands over to a band that slides out from behind the composer and
 * round its corner, then a glass shell swells out of it into the dock, its slot rising in step.
 * A fold plays it backwards; anything it cannot measure ends the morph at once (a plain fold).
 */
function useDockSnake(
  morph: VoiceDockMorph | null,
  tabRef: RefObject<HTMLButtonElement | null>,
  bandRef: RefObject<SVGSVGElement | null>,
  shellRef: RefObject<HTMLDivElement | null>,
) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates DOM boxes in two React subtrees, measured after the commit and before paint
  useLayoutEffect(() => {
    if (morph === null) return;
    const end = () => useVoiceDockStore.getState().endMorph();
    const tab = tabRef.current;
    const band = bandRef.current;
    const shell = shellRef.current;
    const frame = shell?.parentElement ?? null;
    const attachment =
      frame
        ?.closest("[data-chat-composer-form]")
        ?.querySelector<HTMLElement>("[data-voice-dock-attachment]") ?? null;
    const dock = attachment?.querySelector<HTMLElement>("[data-voice-dock=open]") ?? null;
    const strokes = band ? Array.from(band.querySelectorAll("path")) : [];
    // a drawer under the dock would move with it, so the shell would land beside the dock
    if (
      !tab ||
      !band ||
      !shell ||
      !frame ||
      !attachment ||
      !dock ||
      strokes.length === 0 ||
      attachment.nextElementSibling !== null ||
      typeof shell.animate !== "function"
    ) {
      end();
      return;
    }
    const bounds = frame.getBoundingClientRect();
    const box = (element: Element): DockBox => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left - bounds.left,
        top: rect.top - bounds.top,
        right: rect.right - bounds.left,
        bottom: rect.bottom - bounds.top,
      };
    };
    const tabBox = box(tab);
    const dockBox = box(dock);
    const snake = dockSnake(tabBox, dockBox);
    if (snake === null) {
      end();
      return;
    }
    for (const stroke of strokes) stroke.setAttribute("d", snake.path);
    const tabOpacity = Number(getComputedStyle(tab).opacity) || 1;
    const dockRadius = getComputedStyle(dock, "::before").borderTopLeftRadius;
    const cap = `${snake.width / 2}px`;
    // the shell starts as the band's straight run, a pill on the composer's top edge
    Object.assign(shell.style, {
      left: `${dockBox.left}px`,
      width: `${dockBox.right - dockBox.left}px`,
      bottom: `${bounds.height - dockBox.bottom}px`,
    });
    // the dock's slot is never shorter than the part of it tucked under the composer
    const slotRest = Math.max(0, dockBox.bottom);
    const slotOpen = attachment.offsetHeight;
    const [swellFrom, swellTo] = DOCK_SNAKE_PHASES.swell;
    const at = (fraction: number) => swellFrom + (swellTo - swellFrom) * fraction;
    const timing = {
      duration: DOCK_SNAKE_MS,
      fill: "both",
      direction: morph === "unfold" ? "normal" : "reverse",
    } as const;

    const animations: Animation[] = [
      // the tab fades into the band that takes its place, its bars with it
      tab.animate(
        [
          { opacity: tabOpacity, offset: 0 },
          { opacity: 0, offset: 0.1 },
          { opacity: 0, offset: 1 },
        ],
        timing,
      ),
      ...strokes.map((stroke) =>
        stroke.animate(
          snake.frames.map((step) => ({ ...step })),
          timing,
        ),
      ),
      band.animate(
        [
          { opacity: tabOpacity, offset: 0 },
          { opacity: 1, offset: 0.12 },
          { opacity: 1, offset: swellFrom },
          { opacity: 0, offset: at(0.25) },
          { opacity: 0, offset: 1 },
        ],
        timing,
      ),
      // the shell appears over the band's straight run and swells up into the dock
      shell.animate(
        [
          { opacity: 0, offset: 0 },
          { opacity: 0, offset: swellFrom },
          { opacity: 1, offset: swellFrom },
          { opacity: 1, offset: at(0.7) },
          { opacity: 0, offset: 1 },
        ],
        timing,
      ),
      shell.animate(
        [
          { top: `${-snake.width}px`, borderRadius: `${cap} ${cap} 0 0`, offset: 0 },
          {
            top: `${-snake.width}px`,
            borderRadius: `${cap} ${cap} 0 0`,
            offset: swellFrom,
            easing: DOCK_SWELL_EASING,
          },
          { top: `${dockBox.top}px`, borderRadius: `${dockRadius} ${dockRadius} 0 0`, offset: 1 },
        ],
        timing,
      ),
      // the slot rises with the shell's top edge, so the rows above lift in step with it
      attachment.animate(
        [
          { height: `${slotRest}px`, offset: 0 },
          { height: `${slotRest}px`, offset: swellFrom, easing: DOCK_SWELL_EASING },
          { height: `${slotOpen}px`, offset: 1 },
        ],
        timing,
      ),
      // the dock's own glass takes over from the shell as it settles
      dock.animate(
        [
          { opacity: 0, offset: 0 },
          { opacity: 0, offset: at(0.7) },
          { opacity: 1, offset: 1 },
        ],
        { ...timing, pseudoElement: "::before" },
      ),
    ];
    // the words arrive as the dock nears its height, and leave before it shrinks
    for (const child of dock.children)
      animations.push(
        child.animate(
          [
            { opacity: 0, offset: 0 },
            { opacity: 0, offset: at(0.55) },
            { opacity: 1, offset: 1 },
          ],
          timing,
        ),
      );
    let live = true;
    void Promise.all(animations.map((animation) => animation.finished)).then(
      () => {
        if (live) end();
      },
      () => {},
    );
    return () => {
      live = false;
      for (const animation of animations) animation.cancel();
    };
  }, [morph, tabRef, bandRef, shellRef]);
}

/**
 * The folded dock tucked behind the composer's left edge: a glass tab that shows only a sliver,
 * with the voice's three bars lying sideways in it as a grip. It stays faint until the pointer
 * finds it or the voice speaks. A click slides the dock out from behind the composer, and
 * folding draws it back in. Renders only where the lane leaves a gutter.
 */
export function VoiceDockGutter({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const wide = useMediaQuery("sm");
  const model = useDockModel(threadRef);
  const setFolded = useVoiceDockStore((state) => state.setFolded);
  const registerGutter = useVoiceDockStore((state) => state.registerGutter);
  const tabRef = useRef<HTMLButtonElement>(null);
  const bandRef = useRef<SVGSVGElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const present = wide && model.mode !== null;
  const playing = model.active && model.state.status === "playing";
  const level = useLevel(present && model.folded && playing);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the dock's store a gutter can show the fold, so folding animates only where it is seen
  useEffect(() => (present ? registerGutter() : undefined), [present, registerGutter]);
  useDockSnake(present ? model.morph : null, tabRef, bandRef, shellRef);
  if (!present) return null;
  const morphing = model.morph !== null;
  return (
    <>
      {morphing ? (
        <>
          {/* the band: an outline stroke 2 px wider under the body, both one travelling dash */}
          <svg
            ref={bandRef}
            aria-hidden
            data-voice-dock-band
            className="pointer-events-none absolute top-0 left-0 size-px overflow-visible opacity-0"
          >
            <path
              fill="none"
              strokeLinecap="round"
              strokeWidth={18}
              className="stroke-(--chat-composer-outline)"
            />
            <path
              fill="none"
              strokeLinecap="round"
              strokeWidth={16}
              className="stroke-(--chat-composer-glass-surface)"
            />
          </svg>
          <div
            ref={shellRef}
            aria-hidden
            data-voice-dock-shell
            className={cn("pointer-events-none absolute opacity-0", GLASS)}
          />
        </>
      ) : null}
      {model.folded || model.morph === "unfold" ? (
        <Tooltip>
          <TooltipTrigger
            delay={0}
            render={
              <button
                ref={tabRef}
                type="button"
                aria-expanded={false}
                aria-label={gt`Open the voice dock`}
                data-voice-dock="folded"
                data-voice-dock-tab="gutter"
                data-voice-dock-state={model.state.status}
                onClick={() => setFolded(false)}
                className={cn(
                  // tucked under the composer's left edge, 11 px of it peeking out
                  "absolute top-2.5 -left-2.75 h-12 w-4 cursor-pointer rounded-full outline-none",
                  "transition-[opacity,color,translate] duration-200 ease-out starting:opacity-0 motion-reduce:transition-[opacity,color]",
                  // a wider hit area than the sliver, out into the gutter
                  "before:absolute before:-inset-y-1.5 before:right-0 before:-left-2.5 before:content-['']",
                  "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  GLASS,
                  playing
                    ? "text-foreground opacity-100"
                    : "text-muted-foreground opacity-45 hover:text-foreground hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
                  // it leans out a little further when the pointer finds it
                  "hover:-translate-x-0.75 focus-visible:-translate-x-0.75 motion-reduce:translate-x-0!",
                  morphing && "pointer-events-none",
                )}
              />
            }
          >
            <DockGlyph
              level={level}
              live={playing}
              className="absolute top-1/2 left-1.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rotate-90"
            />
          </TooltipTrigger>
          <OpenDockTooltip />
        </Tooltip>
      ) : null}
    </>
  );
}

/**
 * The folded dock where the window leaves no gutter beside the composer (a phone, T3 over
 * Connect): the same mark in a small tab on the composer's shoulder, beside Asks and Stash.
 */
export function VoiceDockShoulderTab({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const wide = useMediaQuery("sm");
  const model = useDockModel(threadRef);
  const setFolded = useVoiceDockStore((state) => state.setFolded);
  const playing = model.active && model.state.status === "playing";
  const level = useLevel(!wide && model.folded && playing);
  if (wide || !model.folded || model.mode === null) return null;
  return (
    <ComposerBanner.Root
      density="comfortable"
      width="content"
      data-composer-shoulder-tab
      className={cn(
        "transition-opacity duration-150 ease-out starting:opacity-0",
        playing
          ? "opacity-100"
          : "opacity-50 hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100",
      )}
    >
      <Tooltip>
        <TooltipTrigger
          delay={0}
          render={
            <button
              type="button"
              aria-expanded={false}
              aria-label={gt`Open the voice dock`}
              data-voice-dock="folded"
              data-voice-dock-tab="shoulder"
              onClick={() => setFolded(false)}
              className={cn(
                "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-md px-2 outline-none transition-colors hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                playing ? "text-foreground" : "text-muted-foreground",
              )}
            />
          }
        >
          <DockGlyph level={level} live={playing} />
          <ChevronUpIcon className="size-3" />
        </TooltipTrigger>
        <OpenDockTooltip />
      </Tooltip>
    </ComposerBanner.Root>
  );
}
