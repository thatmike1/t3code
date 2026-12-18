import { CommandId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import { canShareGroup } from "../orchestration-v2/threadGroups.ts";
import type * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import type { McpInvocationScope } from "./McpInvocationContext.ts";

type Threads = ThreadManagement.ThreadManagementService["Service"];

/**
 * Puts a thread this machine just created in `group`. The command id is the thread's, so it joins
 * a launch group once, and never again after the user moves it.
 */
export const joinSpawnGroup = (threads: Threads, threadId: ThreadId, group: ThreadGroup) =>
  threads.dispatch({
    type: "thread.group.set",
    commandId: CommandId.make(`spawn-group:child:${threadId}`),
    threadId,
    group,
    expectedGroup: null,
  });

/**
 * Puts a thread `parentId` just launched in the parent's group; fork: an ungrouped parent makes
 * no group, so a helper's unrelated jobs stay separate rows (ccChat-general-k2b3.34).
 * Never call it for a retry. A linked launch cannot tell, so it passes `once`, a key that lets
 * the parent's command run one time per launched thread.
 */
export const groupSpawnedThread = Effect.fn("SpawnGroup.groupSpawnedThread")(function* <E, R>(
  scope: McpInvocationScope,
  threads: Threads,
  parentId: ThreadId,
  joinChild: (group: ThreadGroup) => Effect.Effect<unknown, E, R>,
  once?: string,
) {
  if (scope.threadGroups !== true) return;
  const groupOfParent = threads.getThreadShell(parentId).pipe(
    Effect.map((parent) => parent?.group ?? undefined),
    Effect.orElseSucceed(() => undefined),
  );
  const parent = yield* threads.getThreadShell(parentId).pipe(Effect.orElseSucceed(() => null));
  // A subagent made before subagents stopped inheriting groups still carries its parent's.
  if (parent === null || !canShareGroup(parent)) return;
  let group = parent.group ?? undefined;
  if (group === undefined) return;
  if (once !== undefined) {
    // setting the group the parent already has changes nothing and claims the key.
    const claim = yield* threads
      .dispatch({
        type: "thread.group.set",
        commandId: CommandId.make(`spawn-group:launch:${once}`),
        threadId: parentId,
        group,
        expectedGroup: group,
      })
      .pipe(
        Effect.match({
          onSuccess: (result) => (result.replayed ? "seen" : "claimed"),
          onFailure: (error) =>
            error._tag === "OrchestratorCommandPreviouslyRejectedError" ? "seen" : "lost",
        }),
      );
    if (claim === "seen") return;
    // the user moved the parent first; the new thread follows it, or stays out of groups.
    if (claim === "lost") group = yield* groupOfParent;
    if (group === undefined) return;
  }
  yield* joinChild(group).pipe(Effect.ignore);
});
