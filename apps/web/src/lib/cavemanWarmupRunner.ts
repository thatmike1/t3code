/**
 * Asks the server for a message's caveman warm-up and streams it into the store piece by piece,
 * so the first words show while the rest is still being written.
 */

import { EnvironmentRegistry } from "@t3tools/client-runtime/connection";
import { runStream } from "@t3tools/client-runtime/rpc";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { useCavemanWarmupStore } from "../cavemanWarmupStore";
import { readAloudController } from "../speech/readAloud";
import { useVoiceDockStore } from "../voiceDockStore";
import { warmupReadingId } from "./voiceDock.logic";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";

function failureMessage(cause: Cause.Cause<unknown>): string {
  const error = Cause.squash(cause);
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  return "The warm-up could not be written.";
}

/**
 * Opens the message's warm-up as the voice dock's Warm-up tab, or closes it when it is already
 * open. A finished or running warm-up is reused; a failed one is asked for again.
 */
export function toggleCavemanWarmup(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly messageId: string;
  readonly text: string;
}): void {
  const store = useCavemanWarmupStore.getState();
  const { open } = store;
  if (
    open?.messageId === input.messageId &&
    open.threadId === input.threadId &&
    open.environmentId === input.environmentId
  ) {
    // closing it silences it, if it was the one reading
    if (readAloudController.isReading(warmupReadingId(input.messageId))) readAloudController.stop();
    store.close();
    return;
  }
  store.show({
    environmentId: input.environmentId,
    threadId: input.threadId,
    messageId: input.messageId,
  });
  // the click asked to read it, so the dock opens on it
  useVoiceDockStore.getState().show("warmup");
  const existing = store.entries[input.messageId];
  if (existing !== undefined && existing.status !== "error") return;
  startCavemanWarmup(input);
}

function startCavemanWarmup(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly messageId: string;
  readonly text: string;
}): void {
  const { messageId } = input;
  useCavemanWarmupStore.getState().begin(messageId, Date.now());
  const stream = Effect.gen(function* () {
    const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
    yield* registry
      .runStream(
        input.environmentId,
        runStream(WS_METHODS.providerCavemanWarmup, {
          threadId: input.threadId,
          text: input.text,
        }),
      )
      .pipe(
        Stream.runForEach((chunk) =>
          Effect.map(Clock.currentTimeMillis, (now) =>
            useCavemanWarmupStore.getState().append(messageId, chunk.text, now),
          ),
        ),
      );
  });
  void Effect.runPromise(
    AtomRegistry.getResult(appAtomRegistry, connectionAtomRuntime).pipe(
      Effect.flatMap((context) => Effect.provide(stream, context)),
      Effect.matchCauseEffect({
        onSuccess: () =>
          Effect.map(Clock.currentTimeMillis, (now) =>
            useCavemanWarmupStore.getState().finish(messageId, now),
          ),
        onFailure: (cause) =>
          Effect.map(Clock.currentTimeMillis, (now) =>
            useCavemanWarmupStore.getState().fail(messageId, failureMessage(cause), now),
          ),
      }),
    ),
  );
}
