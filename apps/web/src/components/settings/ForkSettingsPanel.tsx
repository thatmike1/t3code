import { ForkArtworkSettings } from "./fork-artwork";
import {
  CHAT_LEFT_GUTTER_STEP,
  MIN_CHAT_LEFT_GUTTER,
  MAX_CHAT_LEFT_GUTTER,
} from "@t3tools/contracts/settings";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import type { CSSProperties } from "react";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { shortcutLabelForCommand } from "../../keybindings";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import {
  keybindingSearchAnchorId,
  SETTINGS_SECTION_LABELS,
  useSearchableSetting,
} from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import { ForkPreferences } from "./fork-preferences";
import { WorkingShelfSettings } from "./fork-working-shelf";
import { ClaudeVoiceSettingsRow } from "./ClaudeVoiceSettingsRow";

export function ForkSettingsPanel() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const chatLeftGutterRatio =
    (settings.chatLeftGutter - MIN_CHAT_LEFT_GUTTER) /
    (MAX_CHAT_LEFT_GUTTER - MIN_CHAT_LEFT_GUTTER);
  const chatLeftGutterSliderStyle: CSSProperties & {
    "--settings-slider-progress": string;
    "--settings-slider-fill-offset": string;
  } = {
    "--settings-slider-progress": `${chatLeftGutterRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - chatLeftGutterRatio}rem`,
  };

  const links = [
    [
      gt`Numbered model shortcuts`,
      gt`Choose a model and a key for each of the nine slots.`,
      "/settings/keybindings",
      keybindingSearchAnchorId("composer.model.slot1"),
    ],
    [
      gt`Home project and voice shortcuts`,
      gt`Start a thread in Home, pause playback or fold a summary or warm-up.`,
      "/settings/keybindings",
      keybindingSearchAnchorId("chat.newHome"),
    ],
    [
      gt`Sidebar thread rows`,
      gt`Place the fork origin and tab colour in the thread row.`,
      "/settings/appearance",
      "sidebar-row-layout",
    ],
    [
      gt`Working section`,
      gt`Turn the sidebar’s Working section on or off.`,
      "/settings/general",
      "working-shelf",
    ],
    [gt`Telemetry`, gt`Off by default in this fork.`, "/settings/general", "telemetry"],
    [
      gt`Catch up today if missed`,
      gt`Available on each fixed-time schedule.`,
      "/settings/scheduled-tasks",
      "scheduled-tasks",
    ],
    [
      gt`Open subagents and side chats in`,
      gt`Choose where an existing side chat opens.`,
      "/settings/chat",
      "side-thread-open-target",
    ],
  ] as const;
  return (
    <SettingsPageContainer>
      <MessageBoxSettings settings={settings} updateSettings={updateSettings} />
      <SettingsSection id="chat-layout" title={gt`Appearance`}>
        <ForkArtworkSettings />
        <SettingsRow
          {...searchableSetting("chat-alignment")}
          description={gt`Choose where the conversation column sits in the chat pane.`}
          resetAction={
            settings.chatAlignment !== DEFAULT_UNIFIED_SETTINGS.chatAlignment ? (
              <SettingResetButton
                ariaLabel={gt`Reset chat alignment to default`}
                onClick={() =>
                  updateSettings({ chatAlignment: DEFAULT_UNIFIED_SETTINGS.chatAlignment })
                }
              />
            ) : null
          }
          control={
            <Select
              value={settings.chatAlignment}
              onValueChange={(value) => {
                if (value === "centered" || value === "left") {
                  updateSettings({ chatAlignment: value });
                }
              }}
            >
              <SelectTrigger size="sm" className="w-full sm:w-40" aria-label={gt`Chat alignment`}>
                <SelectValue>
                  {settings.chatAlignment === "left" ? gt`Left` : gt`Centered`}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem value="centered">{gt`Centered`}</SelectItem>
                <SelectItem value="left">{gt`Left`}</SelectItem>
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          {...searchableSetting("chat-left-gutter")}
          description={gt`Adds space beyond the normal edge padding. It automatically shrinks in narrow panes.`}
          resetAction={
            settings.chatLeftGutter !== DEFAULT_UNIFIED_SETTINGS.chatLeftGutter ? (
              <SettingResetButton
                ariaLabel={gt`Reset chat left gutter to default`}
                onClick={() =>
                  updateSettings({ chatLeftGutter: DEFAULT_UNIFIED_SETTINGS.chatLeftGutter })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className="min-w-14 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                htmlFor="chat-left-gutter-slider"
              >
                {settings.chatLeftGutter} px
              </output>
              <input
                aria-label={gt`Chat left gutter`}
                className="settings-slider min-w-0 flex-1 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={settings.chatAlignment === "centered"}
                id="chat-left-gutter-slider"
                max={MAX_CHAT_LEFT_GUTTER}
                min={MIN_CHAT_LEFT_GUTTER}
                onChange={(event) => {
                  const chatLeftGutter = Number(event.currentTarget.value);
                  if (
                    Number.isInteger(chatLeftGutter) &&
                    chatLeftGutter >= MIN_CHAT_LEFT_GUTTER &&
                    chatLeftGutter <= MAX_CHAT_LEFT_GUTTER &&
                    chatLeftGutter % CHAT_LEFT_GUTTER_STEP === 0
                  ) {
                    updateSettings({ chatLeftGutter });
                  }
                }}
                step={CHAT_LEFT_GUTTER_STEP}
                style={chatLeftGutterSliderStyle}
                type="range"
                value={settings.chatLeftGutter}
              />
            </div>
          }
        />
      </SettingsSection>

      <SettingsSection id="fork-working-shelf" title={gt`Working section`}>
        {settings.sidebarWorkingShelfEnabled ? (
          <WorkingShelfSettings />
        ) : (
          <SettingsRow
            title={gt`The Working section is off`}
            description={gt`Turn it on to choose which threads to shelve and where they return.`}
            control={
              <Button
                size="sm"
                variant="outline"
                render={<Link to="/settings/general" hash="working-shelf" />}
              >{gt`Open General`}</Button>
            }
          />
        )}
      </SettingsSection>
      <SettingsSection title={gt`Read aloud`}>
        <ClaudeVoiceSettingsRow />
      </SettingsSection>
      <ForkPreferences />
      <SettingsSection title={gt`In other settings`}>
        {links.map(([title, description, to, hash]) => (
          <SettingsRow
            key={hash}
            title={title}
            description={description}
            control={
              <Button size="sm" variant="outline" render={<Link to={to} hash={hash} />}>
                {m(SETTINGS_SECTION_LABELS[to])}
              </Button>
            }
          />
        ))}
      </SettingsSection>
    </SettingsPageContainer>
  );
}

export function MessageBoxSettings({
  settings,
  updateSettings,
}: {
  settings: Pick<typeof DEFAULT_UNIFIED_SETTINGS, "sideChatButton" | "microphoneButton">;
  updateSettings: (patch: Partial<typeof settings>) => void;
}) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const side = shortcutLabelForCommand(keybindings, "composer.sideChat", {
    context: { composerFocus: true },
  });
  const dictate = shortcutLabelForCommand(keybindings, "composer.dictation", {
    context: { composerFocus: true },
  });
  const defaults = DEFAULT_UNIFIED_SETTINGS;
  const resetButtons =
    settings.sideChatButton !== defaults.sideChatButton ||
    settings.microphoneButton !== defaults.microphoneButton;
  return (
    <SettingsSection
      title={gt`Message box`}
      headerAction={
        resetButtons ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              updateSettings({
                sideChatButton: defaults.sideChatButton,
                microphoneButton: defaults.microphoneButton,
              })
            }
          >{gt`Use defaults`}</Button>
        ) : null
      }
    >
      <SettingsRow
        {...searchableSetting("side-chat-button")}
        description={
          side
            ? gt`${{ shortcut: side }} sends the draft to a side chat or opens an empty one.`
            : gt`Send the draft to a side chat or open an empty one.`
        }
        control={
          <ToggleGroup
            aria-label={gt`Side chat button`}
            value={[settings.sideChatButton]}
            onValueChange={([value]) => {
              if (value === "split" || value === "separate" || value === "off")
                updateSettings({ sideChatButton: value });
            }}
          >
            <Toggle value="split">{gt`Split send`}</Toggle>
            <Toggle value="separate">{gt`Separate icon`}</Toggle>
            <Toggle value="off">{gt`Off`}</Toggle>
          </ToggleGroup>
        }
      />
      <SettingsRow
        {...searchableSetting("microphone-button")}
        description={
          dictate
            ? gt`${{ shortcut: dictate }} starts dictation even when the button is hidden.`
            : gt`Show the dictation button beside Send.`
        }
        control={
          <Switch
            checked={settings.microphoneButton}
            aria-label={gt`Microphone button`}
            onCheckedChange={(microphoneButton) => updateSettings({ microphoneButton })}
          />
        }
      />
    </SettingsSection>
  );
}
