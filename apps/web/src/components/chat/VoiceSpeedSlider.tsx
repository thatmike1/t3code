import { memo } from "react";

import { useVoiceRateStore } from "~/voiceRateStore";
import {
  formatVoiceRate,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
  VOICE_RATE_STEP,
} from "~/lib/voicePlayback.logic";

/**
 * The reading speed for spoken playback, shared by the summary strip and the warm-up. A change
 * reaches the clip that is playing at once; the browser keeps the voice's pitch.
 */
export const VoiceSpeedSlider = memo(function VoiceSpeedSlider() {
  const rate = useVoiceRateStore((state) => state.rate);
  const setRate = useVoiceRateStore((state) => state.setRate);
  const label = formatVoiceRate(rate);

  return (
    <label
      data-voice-speed="true"
      className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground/80"
    >
      <input
        aria-label="Reading speed"
        aria-valuetext={label}
        type="range"
        min={VOICE_RATE_MIN}
        max={VOICE_RATE_MAX}
        step={VOICE_RATE_STEP}
        value={rate}
        onChange={(event) => setRate(Number(event.currentTarget.value))}
        className="h-1 w-16 cursor-pointer accent-primary"
      />
      <span className="w-[3.25em] tabular-nums">{label}</span>
    </label>
  );
});

/** The quiet name a gutter panel shows in its row, "Warm-up" or "Summary". */
export function GutterPanelLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 ps-1.5 text-xs font-medium tracking-wide text-muted-foreground/80">
      {children}
    </span>
  );
}
