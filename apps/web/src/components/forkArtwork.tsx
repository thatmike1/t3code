import { FORK_ARTWORK, type ForkArtwork, type ForkArtworkTheme } from "@t3tools/contracts/settings";

import { useTheme } from "../hooks/useTheme";

export type ForkArtworkDirection = Exclude<ForkArtwork, "off" | "scribble">;

export function isForkArtworkDirection(value: string | null): value is ForkArtworkDirection {
  return value !== null && Object.hasOwn(FORK_ARTWORK, value);
}

export function resolveForkArtworkAssets(
  direction: ForkArtworkDirection,
  theme: "dark" | "light",
): ForkArtworkTheme {
  return FORK_ARTWORK[direction][theme];
}

export function ForkArtworkImage({
  direction,
  slot,
}: {
  direction: ForkArtworkDirection;
  slot: "strip" | "circle" | "arrow" | "send";
}) {
  const { resolvedTheme } = useTheme();
  const assets = resolveForkArtworkAssets(direction, resolvedTheme);
  const imageRendering = assets.pixelated ? "pixelated" : "auto";
  if (slot === "strip") {
    return (
      <>
        <div
          data-fork-artwork={`${direction}-${resolvedTheme}`}
          className="h-full w-full"
          style={{ background: `url(${assets.strip}) 0 0 / auto 80px repeat-x`, imageRendering }}
        />
        <div className="absolute inset-y-0 left-0 w-48 bg-linear-to-r from-sidebar/85 via-sidebar/40 to-transparent" />
      </>
    );
  }
  if (slot === "circle" || slot === "send") {
    return (
      <img
        alt=""
        aria-hidden="true"
        draggable={false}
        src={assets[slot]}
        className="h-full w-full object-cover"
        style={{ imageRendering }}
      />
    );
  }
  return (
    <img
      alt=""
      aria-hidden="true"
      draggable={false}
      src={assets.arrow}
      className="pointer-events-none size-5"
      style={{ imageRendering }}
    />
  );
}
