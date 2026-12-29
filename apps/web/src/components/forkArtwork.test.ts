// oxlint-disable effecttsgo/node-builtin-import -- verifies the shipped binary assets on disk.
import * as NodeFS from "node:fs";
import { describe, expect, it } from "vite-plus/test";

import { FORK_ARTWORK_IDS } from "@t3tools/contracts/settings";
import { resolveForkArtworkAssets } from "./forkArtwork";

// assert the resolver points at real, theme-specific files, including transparent glyphs.
describe("fork artwork assets", () => {
  for (const direction of FORK_ARTWORK_IDS) {
    it.each(["dark", "light"] as const)(`${direction} resolves the %s artwork`, (theme) => {
      const assets = resolveForkArtworkAssets(direction, theme);
      for (const path of [
        assets.arrow.src,
        assets.sideArrow.src,
        assets.circle,
        assets.strip,
        ...[assets.sendSurface, assets.sideSurface].flatMap((surface) =>
          Array.from(surface.matchAll(/url\(([^)]+)\)/g), (match) => match[1]!),
        ),
      ]) {
        expect(NodeFS.existsSync(new URL(`../../public${path}`, import.meta.url))).toBe(true);
      }
      const arrow = NodeFS.readFileSync(
        new URL(`../../public${assets.arrow.src}`, import.meta.url),
      );
      expect(arrow[25]).toBe(6); // rgba PNG, including the keyed alpha channel.
    });
  }
});
