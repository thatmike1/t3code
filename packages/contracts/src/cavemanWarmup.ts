import * as Schema from "effect/Schema";

import { ThreadId } from "./baseSchemas.ts";

/**
 * the message action that streams a short caveman-voice warm-up of a long assistant reply, read
 * before the reply itself. a fresh one-shot query on a small Claude model writes it; it sees only
 * the message text, never the thread.
 */
export const CAVEMAN_WARMUP_MAX_LENGTH = 200_000;

export const CavemanWarmupInput = Schema.Struct({
  /** the thread the message belongs to; names the query in logs, its conversation is not read. */
  threadId: ThreadId,
  /** the assistant message as shown, say comment included; the server strips it. */
  text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(CAVEMAN_WARMUP_MAX_LENGTH)),
});
export type CavemanWarmupInput = typeof CavemanWarmupInput.Type;

/** one piece of the warm-up's text, in order; the stream ends when the warm-up is complete. */
export const CavemanWarmupChunk = Schema.Struct({
  text: Schema.String,
});
export type CavemanWarmupChunk = typeof CavemanWarmupChunk.Type;

export class CavemanWarmupError extends Schema.TaggedError<CavemanWarmupError>()(
  "CavemanWarmupError",
  {
    threadId: ThreadId,
    detail: Schema.String,
  },
) {
  override get message(): string {
    return this.detail;
  }
}
