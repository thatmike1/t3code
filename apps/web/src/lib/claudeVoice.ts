/**
 * Text side of the fork's voice feature: which part of a reply is spoken, and which messages
 * live voice reads. The spoken part is the
 * final reply's `<!-- say: ... -->`, invisible when rendered and stripped from copies.
 */

const HTML_COMMENT_PATTERN = /<!--[\s\S]*?(?:-->|$)/g;
const SAY_COMMENT_PATTERN = /<!--\s*say:([\s\S]*?)-->/gi;
// a trailing say comment still being streamed has no closing marker yet
const OPEN_SAY_COMMENT_PATTERN = /<!--\s*say:[\s\S]*$/i;

/** Spoken text longer than this, with no say part, is cut to its first paragraph in live mode. */
export const LIVE_VOICE_FULL_TEXT_LIMIT = 600;

/** Returns the content of the last `<!-- say: ... -->` comment, or null when there is none. */
export function extractSay(text: string): string | null {
  let last: string | null = null;
  for (const match of text.matchAll(SAY_COMMENT_PATTERN)) {
    const content = match[1]?.trim() ?? "";
    if (content.length > 0) last = content;
  }
  return last;
}

/** Removes every say comment, including one still open at the end of a streaming message. */
export function stripSayComments(text: string): string {
  const stripped = text.replace(SAY_COMMENT_PATTERN, "").replace(OPEN_SAY_COMMENT_PATTERN, "");
  return stripped === text ? text : stripped.replace(/\n{3,}/g, "\n\n").trimEnd();
}

export function stripHtmlComments(text: string): string {
  return text.replace(HTML_COMMENT_PATTERN, "");
}

/**
 * What live mode reads for a finished message: the say part when present,
 * the whole text when it is short, otherwise only its first paragraph.
 */
export function liveSpokenText(text: string): string {
  const say = extractSay(text);
  if (say !== null) return say;
  const full = stripHtmlComments(text).trim();
  if (full.length <= LIVE_VOICE_FULL_TEXT_LIMIT) return full;
  return firstParagraph(full);
}

function firstParagraph(text: string): string {
  const paragraphs = text.split(/\n\s*\n/).map((paragraph) => paragraph.trim());
  return paragraphs.find((paragraph) => paragraph.length > 0 && !paragraph.startsWith("```")) ?? "";
}

/** A sentence with no letter or digit (a lone dash, an empty line) is not sent to the speech service. */
export function isSpeakableSentence(sentence: string): boolean {
  return /[\p{L}\p{N}]/u.test(sentence);
}

export interface LiveVoiceMessage {
  readonly id: string;
  readonly role: string;
  readonly text: string;
  readonly streaming: boolean;
  readonly runId: string | null;
  readonly createdAt: string;
}

export interface LiveVoiceTracker {
  readonly threadKey: string | null;
  readonly enabled: boolean;
  readonly ready: boolean;
  /** When the current baseline was taken (thread caught up or toggle switched on), in ms. */
  readonly baselineAt: number;
  /** Ids that are never spoken again: history at baseline and messages already queued. */
  readonly settledIds: ReadonlySet<string>;
  /** Assistant messages seen streaming since the baseline. */
  readonly streamingIds: ReadonlySet<string>;
}

export interface LiveVoiceInput {
  readonly threadKey: string | null;
  readonly enabled: boolean;
  /**
   * Whether the thread's history has finished loading and catching up with the
   * server. Until it has, everything that shows up is history, never spoken.
   */
  readonly ready: boolean;
  readonly messages: ReadonlyArray<LiveVoiceMessage>;
  /**
   * The thread's latest run when it has completed, else null. A message of
   * that run still flagged streaming is treated as done.
   */
  readonly settledRunId: string | null;
  readonly now: number;
}

/**
 * Allowed clock difference between the server's message timestamps and this
 * client when deciding whether a message that arrives already finished is new.
 */
const LIVE_VOICE_CLOCK_SLACK_MS = 10_000;

function baseline(input: LiveVoiceInput): LiveVoiceTracker {
  return {
    threadKey: input.threadKey,
    enabled: input.enabled,
    ready: input.ready,
    baselineAt: input.now,
    settledIds: new Set(input.messages.map((message) => message.id)),
    streamingIds: new Set(),
  };
}

/**
 * Advances the live voice tracker; returns messages to queue, oldest first. Each is spoken
 * once, when it finishes after the toggle went on: its streaming flag clears, it arrives
 * finished after the baseline, or a later message or settled run supersedes a stuck flag.
 * The baseline waits for the thread to be ready, so what loads before it is history.
 */
export function advanceLiveVoice(
  previous: LiveVoiceTracker | null,
  input: LiveVoiceInput,
): { tracker: LiveVoiceTracker; toSpeak: LiveVoiceMessage[] } {
  if (
    previous === null ||
    previous.threadKey !== input.threadKey ||
    previous.enabled !== input.enabled ||
    !input.enabled ||
    !previous.ready ||
    !input.ready
  ) {
    return { tracker: baseline(input), toSpeak: [] };
  }

  const settledIds = new Set(previous.settledIds);
  const streamingIds = new Set(previous.streamingIds);
  const toSpeak: LiveVoiceMessage[] = [];
  const assistantMessages = input.messages.filter((message) => message.role === "assistant");

  for (const [index, message] of assistantMessages.entries()) {
    if (settledIds.has(message.id)) continue;
    const superseded = index < assistantMessages.length - 1;
    const runSettled = input.settledRunId !== null && message.runId === input.settledRunId;
    const finished = !message.streaming || superseded || runSettled;
    if (!finished) {
      streamingIds.add(message.id);
      continue;
    }
    const sawItStream = streamingIds.has(message.id);
    const createdAt = Date.parse(message.createdAt);
    const arrivedAfterBaseline =
      Number.isFinite(createdAt) && createdAt >= previous.baselineAt - LIVE_VOICE_CLOCK_SLACK_MS;
    settledIds.add(message.id);
    streamingIds.delete(message.id);
    if ((sawItStream || arrivedAfterBaseline) && liveSpokenText(message.text).length > 0) {
      toSpeak.push(message);
    }
  }

  return {
    tracker: { ...previous, settledIds, streamingIds },
    toSpeak,
  };
}
