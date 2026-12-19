/**
 * The voice dock's actions outside React: playing, pausing and seeking a reading through the one
 * read-aloud controller, the Live voice queue, and moving the old saved speed over once.
 */

import { type M, mSource, msg } from "gt-react";

import { currentPlaybackReadAloudSettings } from "../claudeVoiceStore";
import { ensureClientSettingsHydrated, persistClientSettingsUpdate } from "../hooks/useSettings";
import {
  createLiveVoiceQueue,
  migrateVoiceRate,
  trackFailedReadings,
  type VoiceReading,
} from "../lib/voiceDock.logic";
import { toastManager } from "../components/ui/toast";
import { readAloudController } from "./readAloud";

function toastFailure(id: string, m: M) {
  const result = readAloudController.getSnapshot();
  if (result.id === id && result.status === "error")
    toastManager.add({
      type: "error",
      title: m(msg("Could not read aloud")),
      description: result.error,
    });
}

/** Reads `reading` from the top, or from markdown offset `from` at a word. */
async function startReading(reading: VoiceReading, m: M, from?: number) {
  await readAloudController.start(
    reading.id,
    reading.markdown,
    currentPlaybackReadAloudSettings(),
    from,
    from !== undefined,
  );
  toastFailure(reading.id, m);
}

const failedReadings = trackFailedReadings(readAloudController);

/**
 * Plays `reading`, or pauses and resumes it while it is the one being read. A reading that failed
 * partway plays on from the last word it spoke.
 */
export function toggleReading(reading: VoiceReading, m: M) {
  const state = readAloudController.getSnapshot();
  if (state.id === reading.id && state.status === "paused")
    return void readAloudController.resume();
  if (state.id === reading.id && (state.status === "playing" || state.status === "loading"))
    return readAloudController.pause();
  void startReading(reading, m, failedReadings.resumeAt(reading.id));
}

/** Reads from the word at markdown offset `from`; a click that ends a text selection is left alone. */
export function readFromWord(reading: VoiceReading, from: number, m: M) {
  if (window.getSelection()?.isCollapsed === false) return;
  const seeking = readAloudController.seek(reading.id, from);
  if (seeking) void seeking.then(() => toastFailure(reading.id, m));
  else void startReading(reading, m, from);
}

// the resolver of the last live reading queued, for the failure toast the queue raises later.
let liveVoiceMessages: M = mSource;

export const liveVoiceQueue = createLiveVoiceQueue({
  start: async (reading) => {
    await readAloudController.start(
      reading.id,
      reading.markdown,
      currentPlaybackReadAloudSettings(),
    );
    toastFailure(reading.id, liveVoiceMessages);
  },
  stop: () => readAloudController.stop(),
  getSnapshot: () => readAloudController.getSnapshot(),
  subscribe: (listener) => readAloudController.subscribe(listener),
});

/** Queues a reply for Live voice to read after what is playing. */
export function enqueueLiveVoice(reading: VoiceReading, m: M) {
  liveVoiceMessages = m;
  liveVoiceQueue.enqueue(reading);
}

/** Stops what is being read and what Live voice still has waiting. */
export function stopVoice() {
  liveVoiceQueue.clear();
  readAloudController.stop();
}

let migrated = false;

/** Moves the speed the fork's old speed store saved into read-aloud settings, once. */
export function migrateSavedVoiceRate() {
  if (migrated || typeof window === "undefined") return;
  migrated = true;
  void ensureClientSettingsHydrated()
    .then(() =>
      migrateVoiceRate(window.localStorage, async (speed) => {
        // rejects when the write fails, unlike updateClientSettings, so the old speed stays
        await persistClientSettingsUpdate((current) => ({
          ...current,
          readAloud: { ...current.readAloud, speed },
        }));
      }),
    )
    .catch(() => {
      migrated = false;
    });
}
