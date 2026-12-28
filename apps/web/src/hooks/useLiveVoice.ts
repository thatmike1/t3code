import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useMessages } from "gt-react";
import { useEffect, useRef } from "react";

import { advanceLiveVoice, type LiveVoiceMessage, type LiveVoiceTracker } from "~/lib/claudeVoice";
import { liveVoiceReading } from "~/lib/voiceDock.logic";
import { enqueueLiveVoice } from "~/speech/voiceDock";
import { selectLiveVoiceEnabled, useLiveVoiceStore } from "~/liveVoiceStore";

/** The part of a timeline entry live voice reads; `TimelineEntry` fits it. */
export interface LiveVoiceTimelineEntry {
  readonly kind: string;
  readonly message?: LiveVoiceMessage;
  readonly projectedItem?: { readonly visibility: string };
}

/**
 * The assistant messages live voice may read: the thread's own projected
 * messages. Entries inherited from a fork's source thread and client-only
 * messages (optimistic sends, local feedback notes) carry no local projected
 * item and are left out.
 */
export function liveVoiceMessagesFromTimeline(
  entries: ReadonlyArray<LiveVoiceTimelineEntry>,
): LiveVoiceMessage[] {
  const messages: LiveVoiceMessage[] = [];
  for (const entry of entries) {
    const { message } = entry;
    if (entry.kind !== "message" || message === undefined || message.role !== "assistant") continue;
    if (entry.projectedItem?.visibility !== "local") continue;
    messages.push(message);
  }
  return messages;
}

/**
 * Queues each assistant message of the open thread for speech as it finishes,
 * while that thread's live voice toggle is on. History is never replayed. Each plays through the
 * voice dock after the one before it; see `liveVoiceReading` for what is read.
 */
export function useLiveVoice(input: {
  threadRef: ScopedThreadRef | null;
  /** The key whole-reply readings use, so a short reply read live lights up in the thread. */
  replyKey: string;
  /** True once the thread's history has loaded and caught up with the server. */
  ready: boolean;
  timelineEntries: ReadonlyArray<LiveVoiceTimelineEntry>;
  /** The latest run's id once it has settled, else null. */
  settledRunId: string | null;
}) {
  const { threadRef, replyKey, ready, timelineEntries, settledRunId } = input;
  const enabled = useLiveVoiceStore((state) =>
    selectLiveVoiceEnabled(state.byThreadKey, threadRef),
  );
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
  const messages = liveVoiceMessagesFromTimeline(timelineEntries);
  const trackerRef = useRef<LiveVoiceTracker | null>(null);
  const m = useMessages();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- queues new agent messages on the speech player, which lives outside React
  useEffect(() => {
    const { tracker, toSpeak } = advanceLiveVoice(trackerRef.current, {
      threadKey,
      enabled,
      ready,
      messages,
      settledRunId,
      now: Date.now(),
    });
    trackerRef.current = tracker;
    for (const message of toSpeak) {
      const reading = liveVoiceReading(message, replyKey);
      if (reading !== null) enqueueLiveVoice(reading, m);
    }
  }, [enabled, m, messages, ready, replyKey, settledRunId, threadKey]);
}
