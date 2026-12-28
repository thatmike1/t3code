import { expect, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import { CAVEMAN_WARMUP_MODEL, CAVEMAN_WARMUP_SYSTEM_PROMPT } from "./CavemanWarmup.ts";
import * as CavemanWarmup from "./CavemanWarmupService.ts";

const threadId = ThreadId.make("warm-up-thread");

type LightAnswerInput = Parameters<
  NonNullable<ProviderSessionManager.ProviderSessionManagerV2["Service"]["streamLightAnswer"]>
>[0];

const warmUp = Effect.fn("test.warmUp")(function* (options: {
  readonly text: string;
  readonly answer: Stream.Stream<string, ProviderAdapter.ProviderAdapterError> | null;
}) {
  const calls: LightAnswerInput[] = [];
  const dependencies = Layer.mock(ProviderSessionManager.ProviderSessionManagerV2)({
    streamLightAnswer: (input) =>
      Effect.sync(() => {
        calls.push(input);
        return options.answer;
      }),
  });
  const outcome = yield* Effect.gen(function* () {
    const service = yield* CavemanWarmup.CavemanWarmupService;
    return yield* Stream.runCollect(service.stream({ threadId, text: options.text }));
  }).pipe(Effect.provide(CavemanWarmup.layer.pipe(Layer.provide(dependencies))), Effect.result);
  return { calls, outcome };
});

it.effect("streams the small model's pieces from a fresh query that sees only the reply", () =>
  Effect.gen(function* () {
    const { calls, outcome } = yield* warmUp({
      text: "Long reply.\n\n<!-- say: spoken part -->",
      answer: Stream.make("**Done:** ", "reply short."),
    });
    expect(outcome).toMatchObject({
      _tag: "Success",
      success: [{ text: "**Done:** " }, { text: "reply short." }],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      threadId,
      driver: "claudeAgent",
      preferredInstanceId: "claudeAgent",
      model: CAVEMAN_WARMUP_MODEL,
      systemPrompt: CAVEMAN_WARMUP_SYSTEM_PROMPT,
    });
    expect(calls[0]?.prompt).toContain("<reply>\nLong reply.\n</reply>");
    expect(calls[0]?.prompt).not.toContain("spoken part");
  }),
);

it.effect("refuses a reply that is only a say comment without asking Claude", () =>
  Effect.gen(function* () {
    const { calls, outcome } = yield* warmUp({
      text: "<!-- say: hi -->",
      answer: Stream.make("x"),
    });
    expect(calls).toHaveLength(0);
    expect(outcome).toMatchObject({ _tag: "Failure", failure: { _tag: "CavemanWarmupError" } });
  }),
);

it.effect("says so when no Claude provider can answer", () =>
  Effect.gen(function* () {
    const { outcome } = yield* warmUp({ text: "Long reply.", answer: null });
    expect(outcome).toMatchObject({
      _tag: "Failure",
      failure: {
        _tag: "CavemanWarmupError",
        detail: "The warm-up needs Claude, and no Claude provider is enabled.",
      },
    });
  }),
);

it.effect("turns a provider failure mid-stream into a warm-up error", () =>
  Effect.gen(function* () {
    const { outcome } = yield* warmUp({
      text: "Long reply.",
      answer: Stream.concat(
        Stream.make("first "),
        Stream.fail(
          new ProviderAdapter.ProviderAdapterProtocolError({
            driver: "claudeAgent" as never,
            detail: "Claude gave no answer",
          }),
        ),
      ),
    });
    expect(outcome).toMatchObject({ _tag: "Failure", failure: { _tag: "CavemanWarmupError" } });
  }),
);
