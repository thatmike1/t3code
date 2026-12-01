/**
 * How fast spoken playback runs, one speed for the summary strip and the caveman warm-up,
 * remembered across restarts. The voice player applies it to the clip that is playing.
 */

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage, type StateStorage } from "./lib/storage";
import { clampVoiceRate, VOICE_RATE_DEFAULT } from "./lib/voicePlayback.logic";

export const VOICE_RATE_STORAGE_KEY = "t3code:voice-rate:v1";

export interface VoiceRateState {
  rate: number;
  setRate: (rate: number) => void;
}

export function createVoiceRateStore(storage: () => StateStorage) {
  return create<VoiceRateState>()(
    persist(
      (set) => ({
        rate: VOICE_RATE_DEFAULT,
        setRate: (rate) => set({ rate: clampVoiceRate(rate) }),
      }),
      {
        name: VOICE_RATE_STORAGE_KEY,
        version: 1,
        storage: createJSONStorage(storage),
        partialize: (state) => ({ rate: state.rate }),
        merge: (persisted, current) => ({
          ...current,
          rate: clampVoiceRate((persisted as Partial<VoiceRateState> | undefined)?.rate),
        }),
      },
    ),
  );
}

export const useVoiceRateStore = createVoiceRateStore(() =>
  resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
);
