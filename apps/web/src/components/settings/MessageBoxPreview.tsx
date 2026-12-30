import { useGT } from "gt-react";
import { MicIcon, PaperclipIcon } from "lucide-react";

import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { ComposerBanner } from "../chat/ComposerBanner";
import { ComposerPrimaryActions } from "../chat/ComposerPrimaryActions";
import { SideChatButton } from "../chat/SideChatButton";
import { Button } from "../ui/button";

const nothing = () => {};

/** The message box as the settings below it leave it. A picture: nothing in it takes input. */
export function MessageBoxPreview({
  settings,
}: {
  settings: Pick<
    typeof DEFAULT_UNIFIED_SETTINGS,
    "sideChatPlacement" | "sideChatIcon" | "sideChatIconSize" | "microphoneButton"
  >;
}) {
  const gt = useGT();
  const place = settings.sideChatPlacement;
  const action = {
    icon: settings.sideChatIcon,
    iconSize: settings.sideChatIconSize,
    onStart: nothing,
    disabled: false,
    shortcut: null,
  };
  return (
    <div className="px-4 pt-7 pb-5 sm:px-5" data-message-box-preview>
      <div inert aria-hidden="true" className="relative mx-auto max-w-lg select-none">
        {/* out of the flow, so choosing the top edge does not move the settings below. */}
        <div className="absolute inset-x-0 bottom-full [--chat-composer-drawer-inset:1rem]">
          {place === "edge" ? (
            <ComposerBanner.Dock className="justify-end">
              <SideChatButton action={action} hasDraft place="edge" />
            </ComposerBanner.Dock>
          ) : null}
        </div>
        <div className="relative rounded-2xl border border-border bg-card shadow-composer dark:bg-(--surface-raised) dark:shadow-composer-dark">
          <p className="px-4 pt-3 pb-5 text-sm">{gt`Can you check this on the side?`}</p>
          <div className="flex items-center px-2 pb-2">
            <div className="me-2 flex items-center gap-0.5">
              <Button variant="ghost" size="icon-sm">
                <PaperclipIcon className="translate-y-px" />
              </Button>
              {place === "tools" ? <SideChatButton action={action} hasDraft place="icon" /> : null}
            </div>
            <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
              {settings.microphoneButton ? (
                <Button variant="ghost" size="icon-sm">
                  <MicIcon />
                </Button>
              ) : null}
              <ComposerPrimaryActions
                compact
                canOperateThread
                pendingAction={null}
                isRunning={false}
                canInterrupt={false}
                isSendBusy={false}
                sendDisabledReason={null}
                isEnvironmentUnavailable={false}
                isPreparingWorktree={false}
                hasSendableContent
                sideChat={
                  place === "send" || place === "split"
                    ? { ...action, split: place === "split" }
                    : undefined
                }
                onPreviousPendingQuestion={nothing}
                onInterrupt={nothing}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
