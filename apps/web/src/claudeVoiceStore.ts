/**
 * The Claude voice (127.0.0.1:1357), chosen here and not in client settings: stock T3 Code
 * rejects the whole `client-settings.json` on an unknown provider. When the service does not
 * answer, read aloud uses the provider picked in Settings → Voice.
 */

import type { ReadAloudSettings } from "@t3tools/contracts/readAloud";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { useClientSettings, getClientSettings } from "./hooks/useSettings";
import { resolveStorage } from "./lib/storage";

export const CLAUDE_VOICE_URL = "http://127.0.0.1:1357";
const CLAUDE_VOICE_STORAGE_KEY = "t3code:claude-voice:v1";

export type ClaudeVoiceHealth = "unknown" | "available" | "unavailable";

interface ClaudeVoiceState {
  /** The user's choice; on by default, since the fork ships the voice. */
  enabled: boolean;
  health: ClaudeVoiceHealth;
  setEnabled: (enabled: boolean) => void;
  setHealth: (health: ClaudeVoiceHealth) => void;
}

export const useClaudeVoiceStore = create<ClaudeVoiceState>()(
  persist(
    (set) => ({
      enabled: true,
      health: "unknown",
      setEnabled: (enabled) => set({ enabled }),
      setHealth: (health) => set((state) => (state.health === health ? state : { health })),
    }),
    {
      name: CLAUDE_VOICE_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state) => ({ enabled: state.enabled }),
      merge: (persisted, current) => ({
        ...current,
        enabled: (persisted as Partial<ClaudeVoiceState> | undefined)?.enabled !== false,
      }),
    },
  ),
);

let checking: Promise<void> | null = null;

/** Asks the service whether it is up; a loopback answer comes back in milliseconds. */
export function checkClaudeVoice(): Promise<void> {
  if (checking) return checking;
  checking = fetch(`${CLAUDE_VOICE_URL}/health`, { signal: AbortSignal.timeout(2_000) })
    .then((response) => response.json() as Promise<{ ok?: unknown }>)
    .then((body) =>
      useClaudeVoiceStore.getState().setHealth(body.ok === true ? "available" : "unavailable"),
    )
    .catch(() => useClaudeVoiceStore.getState().setHealth("unavailable"))
    .finally(() => {
      checking = null;
    });
  return checking;
}

/** Whether the Claude voice reads: chosen, and not known to be down. */
export function claudeVoiceActive(state: Pick<ClaudeVoiceState, "enabled" | "health">): boolean {
  return state.enabled && state.health !== "unavailable";
}

/**
 * Read-aloud settings that ask `prepare` for the Claude voice; never persisted. `claudeFallback`
 * is the provider picked in settings.
 */
export type ClaudeVoiceSettings = ReadAloudSettings & {
  readonly voiceEngine: "claude";
  readonly claudeFallback: ReadAloudSettings["provider"];
};

export function isClaudeVoiceSettings(
  settings: ReadAloudSettings,
): settings is ClaudeVoiceSettings {
  return (settings as Partial<ClaudeVoiceSettings>).voiceEngine === "claude";
}

/**
 * The settings of the provider picked in settings, which reads when the Claude voice fails
 * before any audio; null when that provider is off.
 */
export function claudeVoiceFallback(settings: ClaudeVoiceSettings): ReadAloudSettings | null {
  const { voiceEngine: _engine, claudeFallback, ...rest } = settings;
  return claudeFallback === "off" ? null : { ...rest, provider: claudeFallback };
}

/**
 * The settings a reading starts with. With the Claude voice on, they keep the provider picked in
 * settings, so the controller cuts and starts the reading the way that provider wants and it can
 * take over unchanged; when that provider is off, a remote one stands in, so the reply is read
 * in one piece (the Claude player cuts its own clips) from the start of a sentence.
 */
function playbackReadAloudSettings(
  settings: ReadAloudSettings,
  claude: boolean,
): ReadAloudSettings {
  if (!claude) return settings;
  const marked: ClaudeVoiceSettings = {
    ...settings,
    provider: settings.provider === "off" ? "local" : settings.provider,
    voiceEngine: "claude",
    claudeFallback: settings.provider,
  };
  return marked;
}

/** {@link playbackReadAloudSettings} for code outside React. */
export function currentPlaybackReadAloudSettings(): ReadAloudSettings {
  return playbackReadAloudSettings(
    getClientSettings().readAloud,
    claudeVoiceActive(useClaudeVoiceStore.getState()),
  );
}

/** {@link playbackReadAloudSettings} for components; the compiler keeps it stable. */
export function usePlaybackReadAloudSettings(): ReadAloudSettings {
  const settings = useClientSettings((value) => value.readAloud);
  const claude = useClaudeVoiceStore(claudeVoiceActive);
  return playbackReadAloudSettings(settings, claude);
}
