import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { useClosedViewStore } from "../closedViewStore";
import type { ThreadSurface } from "../rightPanelStore";
import { readThreadShell, waitForThreadShellRemoval } from "../state/entities";
import { readEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";

/** Deletes a side chat that never ran once its tab closes, in the panel or in its window. */
export function useDiscardUnusedSideChat() {
  const deleteThread = useAtomCommand(threadEnvironment.delete, "side chat delete");
  return (parentRef: ScopedThreadRef, surface: ThreadSurface) => {
    const sideChatRef = scopeThreadRef(parentRef.environmentId, surface.threadId);
    // Only a side chat the shell still lists is thrown away with its tab; a subagent belongs to
    // its parent's work, and an unlisted side chat is already deleted.
    if (
      readThreadShell(sideChatRef)?.lineage.sideChat !== true ||
      !readEnvironmentScope(parentRef.environmentId, AuthOrchestrationOperateScope)
    ) {
      return;
    }
    // The server keeps a side chat with a run or message. Reopen cannot tell one it deleted from
    // an idle subagent the shell leaves out, so forget the tab once the server has removed it.
    void deleteThread({
      environmentId: parentRef.environmentId,
      input: { threadId: surface.threadId, onlyIfUnused: true },
    }).then(async (result) => {
      if (result._tag !== "Success" || !(await waitForThreadShellRemoval(sideChatRef))) return;
      useClosedViewStore.getState().forget({ kind: "panel-tab", threadRef: parentRef, surface });
    });
  };
}
