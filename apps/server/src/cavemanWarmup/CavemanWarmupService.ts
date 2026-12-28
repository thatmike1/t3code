import {
  type CavemanWarmupChunk,
  CavemanWarmupError,
  type CavemanWarmupInput,
} from "@t3tools/contracts/cavemanWarmup";
import { defaultInstanceIdForDriver } from "@t3tools/contracts/providerInstance";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import { CLAUDE_PROVIDER } from "../orchestration-v2/Adapters/ClaudeAdapterSupport.ts";
import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as CavemanWarmup from "./CavemanWarmup.ts";

export class CavemanWarmupService extends Context.Service<
  CavemanWarmupService,
  {
    readonly stream: (
      input: CavemanWarmupInput,
    ) => Stream.Stream<CavemanWarmupChunk, CavemanWarmupError>;
  }
>()("t3/cavemanWarmup/CavemanWarmupService") {}

const make = Effect.gen(function* () {
  const sessions = yield* ProviderSessionManager.ProviderSessionManagerV2;

  const stream = ({ threadId, text }: CavemanWarmupInput) => {
    const fail = (detail: string) => new CavemanWarmupError({ threadId, detail });
    const message = CavemanWarmup.stripSayComments(text);
    if (message.length === 0) {
      return Stream.fail(fail("This message has no text to warm up."));
    }
    if (sessions.streamLightAnswer === undefined) {
      return Stream.fail(fail("This server cannot ask Claude a one-shot question."));
    }
    return Stream.unwrap(
      sessions
        .streamLightAnswer({
          threadId,
          driver: CLAUDE_PROVIDER,
          preferredInstanceId: defaultInstanceIdForDriver(CLAUDE_PROVIDER),
          model: CavemanWarmup.CAVEMAN_WARMUP_MODEL,
          systemPrompt: CavemanWarmup.CAVEMAN_WARMUP_SYSTEM_PROMPT,
          prompt: CavemanWarmup.buildCavemanWarmupPrompt(message),
        })
        .pipe(
          Effect.map((answer) =>
            answer === null
              ? Stream.fail(fail("The warm-up needs Claude, and no Claude provider is enabled."))
              : answer.pipe(
                  Stream.map((piece): CavemanWarmupChunk => ({ text: piece })),
                  Stream.mapError((cause) =>
                    fail(`Claude could not write the warm-up. ${cause.message}`),
                  ),
                ),
          ),
        ),
    );
  };

  return CavemanWarmupService.of({ stream });
});

export const layer = Layer.effect(CavemanWarmupService, make);
