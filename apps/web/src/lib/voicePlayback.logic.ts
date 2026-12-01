/**
 * Pure side of the gutter's spoken-playback chrome: the shared reading speed, and which panel
 * carries the "Summary" label and the speed slider.
 */

export const VOICE_RATE_MIN = 1;
export const VOICE_RATE_MAX = 1.5;
export const VOICE_RATE_STEP = 0.05;
export const VOICE_RATE_DEFAULT = 1;

/** Any value to a speed on the slider's grid: inside 1 to 1.5, on a 0.05 step; junk reads as 1. */
export function clampVoiceRate(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return VOICE_RATE_DEFAULT;
  const bounded = Math.min(VOICE_RATE_MAX, Math.max(VOICE_RATE_MIN, value));
  const steps = Math.round((bounded - VOICE_RATE_MIN) / VOICE_RATE_STEP);
  return Number((VOICE_RATE_MIN + steps * VOICE_RATE_STEP).toFixed(2));
}

/** The value shown beside the slider, as in "1.25×". */
export function formatVoiceRate(rate: number): string {
  return `${clampVoiceRate(rate).toFixed(2)}×`;
}

export interface GutterPanels {
  /** Null when the panel is not rendered at all. */
  readonly summary: { readonly folded: boolean } | null;
  readonly warmup: { readonly folded: boolean } | null;
}

export interface GutterChrome {
  /** The summary names itself only beside a warm-up; alone it looks as it always has. */
  readonly summaryLabel: boolean;
  /** Which row holds the speed slider: only an unfolded panel's, and the summary's when both are. */
  readonly speedIn: "summary" | "warmup" | null;
}

export function resolveGutterChrome(panels: GutterPanels): GutterChrome {
  const { summary, warmup } = panels;
  return {
    summaryLabel: summary !== null && warmup !== null,
    speedIn:
      summary !== null && !summary.folded
        ? "summary"
        : warmup !== null && !warmup.folded
          ? "warmup"
          : null,
  };
}
