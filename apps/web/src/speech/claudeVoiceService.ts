/**
 * The Claude voice wired to the real service and the page's audio: clips come from
 * 127.0.0.1:1357/speak, play in an audio element, and a failure marks the voice unavailable so
 * the next reading falls back to the provider picked in settings.
 */

import { CLAUDE_VOICE_URL, checkClaudeVoice, useClaudeVoiceStore } from "../claudeVoiceStore";
import { parseWordTimings } from "./claudeVoice.logic";
import { createClaudeVoice, type ClaudeVoiceClip } from "./claudeVoicePlayback";
import { playbackLevels } from "./playbackLevels";

async function fetchClip(text: string, signal: AbortSignal): Promise<ClaudeVoiceClip> {
  let response: Response;
  try {
    // text/plain keeps this a simple CORS request: no preflight to the loopback service
    response = await fetch(`${CLAUDE_VOICE_URL}/speak`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ text }),
      signal,
    });
  } catch (error) {
    if (!signal.aborted) useClaudeVoiceStore.getState().setHealth("unavailable");
    throw new Error("The Claude voice is not answering on this device.", { cause: error });
  }
  if (!response.ok) throw new Error(`The Claude voice answered ${response.status}.`);
  useClaudeVoiceStore.getState().setHealth("available");
  return {
    audio: await response.blob(),
    timings: parseWordTimings(response.headers.get("X-Word-Timings")),
  };
}

function openAudio(clip: ClaudeVoiceClip) {
  const url = URL.createObjectURL(clip.audio);
  const audio = new Audio(url);
  const close = () => {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
  };
  return new Promise<{ audio: HTMLAudioElement; close: () => void }>((resolve, reject) => {
    audio.addEventListener("loadedmetadata", () => resolve({ audio, close }), { once: true });
    audio.addEventListener(
      "error",
      () => {
        close();
        reject(new Error("Could not open the Claude voice clip."));
      },
      { once: true },
    );
  });
}

export const prepareClaudeVoice = createClaudeVoice({
  fetchClip,
  openAudio,
  measure: (audio, listener) => playbackLevels(audio as HTMLAudioElement, listener),
});

// the voice's state is known before the first reply wants it, and again after a wake
if (typeof window !== "undefined") {
  void checkClaudeVoice();
  window.addEventListener("focus", () => {
    if (useClaudeVoiceStore.getState().health !== "available") void checkClaudeVoice();
  });
}
