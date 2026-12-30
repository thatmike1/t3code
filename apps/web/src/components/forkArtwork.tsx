import { useId } from "react";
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
  slot: "strip" | "circle" | "arrow" | "sideArrow" | "sendSurface" | "sideSurface";
}) {
  const patternId = useId();
  const { resolvedTheme } = useTheme();
  const assets = resolveForkArtworkAssets(direction, resolvedTheme);
  const imageRendering = assets.pixelated ? "pixelated" : "auto";
  if (slot === "sendSurface" || slot === "sideSurface") {
    return (
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit]"
        style={{
          background: assets[slot],
          imageRendering,
          boxShadow:
            slot === "sideSurface" && assets.sideEdge
              ? `inset 0 0 0 1px ${assets.sideEdge}`
              : undefined,
        }}
      />
    );
  }
  if (slot === "strip") {
    return (
      <>
        <svg
          data-fork-artwork={`${direction}-${resolvedTheme}`}
          className="h-full w-full"
          preserveAspectRatio="xMinYMin slice"
          viewBox="0 0 8192 160"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id={patternId} width="1024" height="160" patternUnits="userSpaceOnUse">
              <image style={{ imageRendering }} href={assets.strip} width="1024" height="160" />
            </pattern>
          </defs>
          <rect width="100%" height="160" fill={`url(#${patternId})`} />
        </svg>
        <div className="absolute inset-y-0 left-0 w-48 bg-linear-to-r from-sidebar/85 via-sidebar/40 to-transparent" />
      </>
    );
  }
  if (slot === "circle") {
    return (
      <img
        alt=""
        aria-hidden="true"
        draggable={false}
        src={assets.circle}
        className="h-full w-full object-cover"
        style={{ imageRendering }}
      />
    );
  }
  const { src, size, rotate, ink } = assets[slot];
  const style = {
    width: size,
    height: size,
    rotate: rotate ? `${rotate}deg` : undefined,
    imageRendering,
  } as const;
  return ink ? (
    <span
      aria-hidden="true"
      className="pointer-events-none block"
      style={{
        ...style,
        backgroundColor: ink,
        mask: `url(${src}) center / contain no-repeat`,
      }}
    />
  ) : (
    <img
      alt=""
      aria-hidden="true"
      draggable={false}
      src={src}
      className="pointer-events-none"
      style={style}
    />
  );
}
