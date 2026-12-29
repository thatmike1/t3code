import { useGT } from "gt-react";
import { useEffect } from "react";

import { checkClaudeVoice, useClaudeVoiceStore } from "~/claudeVoiceStore";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow } from "./settingsLayout";

/**
 * The fork's Claude voice: replies are read by the speech service on this device when it is on
 * and answering, and by the provider in Voice settings when it is not. Stored apart from client settings, so
 * a stock build can still read them.
 */
export function ClaudeVoiceSettingsRow() {
  const gt = useGT();
  const enabled = useClaudeVoiceStore((state) => state.enabled);
  const health = useClaudeVoiceStore((state) => state.health);
  const setEnabled = useClaudeVoiceStore((state) => state.setEnabled);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the local speech service whether it is up while its row is on screen
  useEffect(() => void checkClaudeVoice(), []);
  return (
    <SettingsRow
      id="claude-voice"
      title={gt`Claude voice`}
      resetAction={
        !enabled ? (
          <SettingResetButton
            ariaLabel={gt`Reset Claude voice to default`}
            onClick={() => setEnabled(true)}
          />
        ) : null
      }
      description={
        health === "unavailable" ? (
          <span className="text-warning-foreground">
            {gt`The speech service on 127.0.0.1:1357 is not answering, so the provider in Voice settings reads.`}
          </span>
        ) : (
          gt`Reads replies, summaries and warm-ups with the speech service on this device (127.0.0.1:1357), in place of the provider in Voice settings.`
        )
      }
      control={
        <Switch
          aria-label={gt`Read with the Claude voice`}
          checked={enabled}
          onCheckedChange={setEnabled}
        />
      }
    />
  );
}
