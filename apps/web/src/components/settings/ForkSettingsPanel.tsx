import { ForkArtworkSettings } from "./fork-artwork";
import {
  CHAT_LEFT_GUTTER_STEP,
  MIN_CHAT_LEFT_GUTTER,
  MAX_CHAT_LEFT_GUTTER,
  MAX_SIDE_CHAT_ICON_SIZE,
  MIN_SIDE_CHAT_ICON_SIZE,
  SideChatIcon,
  SideChatPlacement,
} from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import { SIDE_CHAT_ICONS } from "../chat/SideChatButton";
import { MessageBoxPreview } from "./MessageBoxPreview";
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
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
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

function sliderStyle(value: number, min: number, max: number) {
  const ratio = (value - min) / (max - min);
  const style: CSSProperties & {
    "--settings-slider-progress": string;
    "--settings-slider-fill-offset": string;
  } = {
    "--settings-slider-progress": `${ratio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - ratio}rem`,
  };
  return style;
}

export function ForkSettingsPanel() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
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
                style={sliderStyle(
                  settings.chatLeftGutter,
                  MIN_CHAT_LEFT_GUTTER,
                  MAX_CHAT_LEFT_GUTTER,
                )}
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

const MESSAGE_BOX_SETTINGS = [
  "sideChatPlacement",
  "sideChatIcon",
  "sideChatIconSize",
  "microphoneButton",
] as const;
type MessageBoxValues = Pick<
  typeof DEFAULT_UNIFIED_SETTINGS,
  (typeof MESSAGE_BOX_SETTINGS)[number]
>;
const isSideChatPlacement = Schema.is(SideChatPlacement);
const isSideChatIcon = Schema.is(SideChatIcon);

export function MessageBoxSettings({
  settings,
  updateSettings,
}: {
  settings: MessageBoxValues;
  updateSettings: (patch: Partial<MessageBoxValues>) => void;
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
  const { sideChatPlacement, sideChatIcon, sideChatIconSize, microphoneButton } =
    DEFAULT_UNIFIED_SETTINGS;
  const placements: Record<SideChatPlacement, string> = {
    tools: gt`By the paperclip`,
    send: gt`Beside Send`,
    split: gt`Joined to Send`,
    edge: gt`On the top edge`,
    off: gt`Hidden`,
  };
  const icons: Record<SideChatIcon, string> = {
    chats: gt`Chat bubbles`,
    plus: gt`Bubble with a plus`,
    arrow: gt`Diagonal arrow`,
    branch: gt({ context: "icon of a git branch" })`Branch`,
    window: gt`Small window`,
  };
  const hidden = settings.sideChatPlacement === "off";
  return (
    <SettingsSection
      title={gt`Message box`}
      headerAction={
        MESSAGE_BOX_SETTINGS.some((key) => settings[key] !== DEFAULT_UNIFIED_SETTINGS[key]) ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              updateSettings({
                sideChatPlacement,
                sideChatIcon,
                sideChatIconSize,
                microphoneButton,
              })
            }
          >{gt`Use defaults`}</Button>
        ) : null
      }
    >
      <MessageBoxPreview settings={settings} />
      <SettingsRow
        {...searchableSetting("side-chat-button")}
        description={
          side
            ? gt`${{ shortcut: side }} sends the draft to a side chat or opens an empty one.`
            : gt`Send the draft to a side chat or open an empty one.`
        }
        control={
          <Select
            value={settings.sideChatPlacement}
            onValueChange={(value) => {
              if (isSideChatPlacement(value)) updateSettings({ sideChatPlacement: value });
            }}
          >
            <SelectTrigger size="sm" className="w-full sm:w-44" aria-label={gt`Side chat button`}>
              <SelectValue>{placements[settings.sideChatPlacement]}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {SideChatPlacement.literals.map((value) => (
                <SelectItem key={value} value={value}>
                  {placements[value]}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        {...searchableSetting("side-chat-icon")}
        description={gt`Shown on the button above.`}
        control={
          <ToggleGroup
            aria-label={gt`Side chat icon`}
            disabled={hidden}
            value={[settings.sideChatIcon]}
            onValueChange={([value]) => {
              if (isSideChatIcon(value)) updateSettings({ sideChatIcon: value });
            }}
          >
            {SideChatIcon.literals.map((value) => {
              const Icon = SIDE_CHAT_ICONS[value];
              return (
                <SharedTooltipTrigger
                  key={value}
                  label={icons[value]}
                  render={<Toggle value={value} aria-label={icons[value]} />}
                >
                  <Icon aria-hidden="true" />
                </SharedTooltipTrigger>
              );
            })}
          </ToggleGroup>
        }
      />
      <SettingsRow
        {...searchableSetting("side-chat-icon-size")}
        description={gt`The paperclip is 16 px.`}
        control={
          <div className="flex w-full items-center gap-3 sm:w-52">
            <output
              className="min-w-14 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
              htmlFor="side-chat-icon-size-slider"
            >
              {settings.sideChatIconSize} px
            </output>
            <input
              aria-label={gt`Side chat icon size`}
              className="settings-slider min-w-0 flex-1 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={hidden}
              id="side-chat-icon-size-slider"
              max={MAX_SIDE_CHAT_ICON_SIZE}
              min={MIN_SIDE_CHAT_ICON_SIZE}
              onChange={(event) =>
                updateSettings({ sideChatIconSize: Number(event.currentTarget.value) })
              }
              style={sliderStyle(
                settings.sideChatIconSize,
                MIN_SIDE_CHAT_ICON_SIZE,
                MAX_SIDE_CHAT_ICON_SIZE,
              )}
              type="range"
              value={settings.sideChatIconSize}
            />
          </div>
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
