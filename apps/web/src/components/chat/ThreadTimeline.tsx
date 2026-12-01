import { liveVoiceMessagesFromTimeline, useLiveVoice } from "../../hooks/useLiveVoice";
import { latestSaySummary } from "~/lib/sayStrip.logic";
import { useCavemanWarmupStore } from "~/cavemanWarmupStore";
import { useSayStripStore } from "~/sayStripStore";
import { resolveGutterChrome } from "~/lib/voicePlayback.logic";
import { CavemanWarmupPanel, useCavemanWarmupCommand } from "./CavemanWarmupPanel";
import { ComposerGutter } from "./ComposerGutter";
import { SayStrip, useSayStripCommands } from "./SayStrip";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type ComponentProps, useLayoutEffect } from "react";
import { useIncrementalTimelineEntries } from "../../hooks/useIncrementalTimelineEntries";
import type { TimelineEntriesInput, TimelineEntry } from "../../session-logic";
import { useThreadNodes, useTimelineVisibleTurnItems } from "../../state/entities";
import {
  peekRememberedThreadTimeline,
  rememberReadyThreadTimeline,
  resolveThreadSwitchTimeline,
  timelineHasEphemeralPreviewUrls,
} from "../ChatView.logic";
import { FileLinkOpenerContext } from "../files/fileLinkOpener";
import { openFileLinkFromChat } from "../files/FilePreviewDialog";
import { MessagesTimeline } from "./MessagesTimeline";

/**
 * The timeline with the streamed text. ChatView reads the thread through its quiet
 * atoms, which hold through text deltas; this reads the live turn items, so a
 * reasoning delta re-renders the timeline without re-rendering ChatView. Streamed
 * assistant text reaches only its own row, through useAssistantMessageText.
 */
export function ThreadTimeline({
  liveVoiceSettledRunId,
  sayStripSlot,
  threadDetailRef,
  entriesInput,
  draftEntries,
  activeThreadKey,
  syncing,
  detailLoading,
  ...timelineProps
}: Omit<ComponentProps<typeof MessagesTimeline>, "timelineEntries"> & {
  /** Null until the thread's detail may load; see resolveThreadDetailRef. */
  liveVoiceSettledRunId: string | null;
  /** Where the spoken summary strip renders, at the top of the composer stack; null hides it. */
  sayStripSlot: HTMLElement | null;
  threadDetailRef: ScopedThreadRef | null;
  /** Without the nodes: every tool call replaces them, so the timeline reads them itself. */
  entriesInput: Omit<TimelineEntriesInput, "visibleTurnItems" | "nodes">;
  /** A local draft's optimistic rows; null for a server thread. */
  draftEntries: ReadonlyArray<TimelineEntry> | null;
  activeThreadKey: string | null;
  syncing: boolean;
  detailLoading: boolean;
}) {
  const visibleTurnItems = useTimelineVisibleTurnItems(threadDetailRef);
  const nodes = useThreadNodes(threadDetailRef);
  const remembered = peekRememberedThreadTimeline<ReadonlyArray<TimelineEntry>>(activeThreadKey);
  const serverEntries = useIncrementalTimelineEntries(
    activeThreadKey,
    {
      ...entriesInput,
      nodes,
      visibleTurnItems,
    },
    remembered,
  );
  useLiveVoice({
    threadRef: draftEntries === null ? threadDetailRef : null,
    ready: draftEntries === null && !syncing,
    timelineEntries: serverEntries,
    settledRunId: liveVoiceSettledRunId,
  });
  const voiceMessages = draftEntries === null ? liveVoiceMessagesFromTimeline(serverEntries) : [];
  const summary = draftEntries === null ? latestSaySummary(voiceMessages) : null;
  useSayStripCommands(summary);
  useCavemanWarmupCommand(draftEntries === null ? threadDetailRef : null, voiceMessages);
  const openWarmup = useCavemanWarmupStore((state) => state.open);
  const warmupFolded = useCavemanWarmupStore((state) => state.folded);
  const summaryFolded = useSayStripStore((state) => state.collapsed);
  const warmup =
    draftEntries === null &&
    threadDetailRef !== null &&
    openWarmup !== null &&
    openWarmup.threadId === threadDetailRef.threadId &&
    openWarmup.environmentId === threadDetailRef.environmentId
      ? openWarmup
      : null;
  const chrome = resolveGutterChrome({
    summary: summary === null ? null : { folded: summaryFolded },
    warmup: warmup === null ? null : { folded: warmupFolded },
  });
  const entries = draftEntries ?? serverEntries;
  const displayedEntries = resolveThreadSwitchTimeline({
    loading: entries.length === 0 && syncing,
    activeThreadKey,
    nextEntries: entries,
    rememberedForActive: remembered,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stores the committed ready timeline in the module-level cache used during thread switches
  useLayoutEffect(() => {
    if (detailLoading || entries.length === 0 || timelineHasEphemeralPreviewUrls(entries)) {
      return;
    }
    rememberReadyThreadTimeline({ threadKey: activeThreadKey, entries });
  }, [activeThreadKey, detailLoading, entries]);
  return (
    <FileLinkOpenerContext value={openFileLinkFromChat}>
      <MessagesTimeline {...timelineProps} syncing={syncing} timelineEntries={displayedEntries} />
      {(summary !== null || warmup !== null) && sayStripSlot !== null ? (
        <ComposerGutter slot={sayStripSlot}>
          {(kind) => (
            <>
              {warmup !== null ? (
                <CavemanWarmupPanel
                  target={warmup}
                  text={
                    voiceMessages.find((message) => message.id === warmup.messageId)?.text ?? null
                  }
                  docked={kind === "dock"}
                  showSpeed={chrome.speedIn === "warmup"}
                />
              ) : null}
              {summary !== null ? (
                <SayStrip
                  messageId={summary.messageId}
                  say={summary.say}
                  docked={kind === "dock"}
                  labelled={chrome.summaryLabel}
                  showSpeed={chrome.speedIn === "summary"}
                />
              ) : null}
            </>
          )}
        </ComposerGutter>
      ) : null}
    </FileLinkOpenerContext>
  );
}
