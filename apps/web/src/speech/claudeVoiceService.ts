/**
 * The Claude voice wired to the real service and the page's audio: clips come from
 * 127.0.0.1:1357/speak and play in an audio element. A reading the service fails before any
 * audio is read by the provider picked in settings (see `readAloud.ts`), and the failure marks
 * the voice unavailable, so the next reading starts there.
 */

import { CLAUDE_VOICE_URL, checkClaudeVoice, useClaudeVoiceStore } from "../claudeVoiceStore";
import { parseWordTimings } from "./claudeVoice.logic";
import { createClaudeVoice, type ClaudeVoiceClip } from "./claudeVoicePlayback";
import { playbackLevels } from "./playbackLevels";

/**
 * One clip from the service. Any failure, a refused connection, an error status, a body cut
 * short or the render deadline, marks the voice unavailable, so later readings start on the
 * fallback until a health check finds it again.
 */
async function fetchClip(text: string, signal: AbortSignal): Promise<ClaudeVoiceClip> {
  const unavailable = (message: string, cause?: unknown): never => {
    useClaudeVoiceStore.getState().setHealth("unavailable");
    throw new Error(message, { cause });
  };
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
    return unavailable("The Claude voice is not answering on this device.", error);
  }
  if (!response.ok) return unavailable(`The Claude voice answered ${response.status}.`);
  let audio: Blob;
  try {
    audio = await response.blob();
  } catch (error) {
    return unavailable("The Claude voice stopped partway through a clip.", error);
  }
  useClaudeVoiceStore.getState().setHealth("available");
  return { audio, timings: parseWordTimings(response.headers.get("X-Word-Timings")) };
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
