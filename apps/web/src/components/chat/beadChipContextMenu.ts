import type { ContextMenuItem } from "@t3tools/contracts/ipc";

export type BeadChipContextMenuAction = "copy-id" | "copy-link" | "open-in-preview";

/** Copy the id first: it is what goes into a prompt or a `bd` command. */
const BEAD_CHIP_COPY_ITEMS = [
  { id: "copy-id", label: "Copy bead ID", icon: "copy" },
  { id: "copy-link", label: "Copy link" },
] as const satisfies readonly ContextMenuItem<BeadChipContextMenuAction>[];

const BEAD_CHIP_OPEN_IN_PREVIEW_ITEM = {
  id: "open-in-preview",
  label: "Open in T3 browser",
} as const satisfies ContextMenuItem<BeadChipContextMenuAction>;

/**
 * The right-click on a bead chip, so a copy gives the id rather than the board URL; left-click
 * still opens the board. "Open in T3 browser" shows only when `openInPreview` is given. A menu
 * that could not show resolves quietly, a failed copy rejects, the open reports its own errors.
 */
export async function showBeadChipContextMenu(options: {
  readonly id: string;
  readonly href: string;
  readonly position: { readonly x: number; readonly y: number };
  readonly showContextMenu: (
    items: readonly ContextMenuItem<BeadChipContextMenuAction>[],
    position: { readonly x: number; readonly y: number },
  ) => Promise<BeadChipContextMenuAction | null>;
  readonly copyText: (text: string, target: string) => Promise<unknown>;
  readonly openInPreview?: ((href: string) => Promise<void>) | undefined;
}): Promise<void> {
  const items = options.openInPreview
    ? [...BEAD_CHIP_COPY_ITEMS, BEAD_CHIP_OPEN_IN_PREVIEW_ITEM]
    : BEAD_CHIP_COPY_ITEMS;
  let action: BeadChipContextMenuAction | null;
  try {
    action = await options.showContextMenu(items, options.position);
  } catch {
    return;
  }
  if (action === "copy-id") await options.copyText(options.id, "bead ID");
  else if (action === "copy-link") await options.copyText(options.href, "link");
  else if (action === "open-in-preview") await options.openInPreview?.(options.href);
}
