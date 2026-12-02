import { memo } from "react";

import { cn } from "~/lib/utils";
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
        className={cn(
          "h-1 w-16 cursor-pointer appearance-none rounded-full bg-muted-foreground/25 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          "[&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-muted-foreground [&::-webkit-slider-thumb]:transition-colors hover:[&::-webkit-slider-thumb]:bg-foreground",
          "[&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-muted-foreground hover:[&::-moz-range-thumb]:bg-foreground",
        )}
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
