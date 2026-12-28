import appCss from "../../index.css?inline";
import { previewThreads } from "@t3tools/client-runtime/thread-row-preview-threads";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { SidebarProvider } from "../ui/sidebar";
import { resolveSidebarRowLayout, type StoredSidebarRowLayout } from "./sidebarRowLayout";
import { SidebarThreadRow } from "./SidebarThreadRow";

const noop = () => {};

// fork: the fork origin glyph and the tab colour are row layout items (forkOrigin, tabTint).
const samples = previewThreads({
  environmentId: EnvironmentId.make("local"),
  providerInstanceId: ProviderInstanceId.make("codex"),
  now: Date.parse("2026-12-09T12:00:00.000Z"),
  random: null,
});
const forked = samples.find((sample) => sample.forkParentTitle !== null)!;
const tinted = samples.find((sample) => sample.tabTint !== null)!;

async function renderRow(sample: (typeof samples)[number], stored: StoredSidebarRowLayout) {
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  const screen = await render(
    <SidebarProvider>
      <ul className="w-64">
        <SidebarThreadRow
          preview
          previewExtras={sample}
          thread={sample.thread}
          variant="card"
          layout={resolveSidebarRowLayout(stored)}
          variantAction="settle"
          settlementSupported
          snoozeSupported
          pinningSupported
          multiplePullRequestsSupported
          isPinned={sample.pinned}
          dropVerb={null}
          dragOverPinned={false}
          sweepAction={null}
          snoozedUntil={null}
          wokeAt={sample.wokeAt}
          isActive={false}
          isRouteThread={false}
          readOpensPullRequestsInRightPanel={() => false}
          jumpLabel={null}
          environmentLabel="This Mac"
          environmentMachine="laptop"
          project={sample.project}
          projectDisplayName={sample.project.title}
          providerEntryByInstanceId={new Map()}
          timestampFormat="locale"
          onThreadClick={noop}
          onThreadActivate={noop}
          onStartRename={noop}
          onRenameTitleChange={noop}
          onCommitRename={noop}
          onCancelRename={noop}
          isRenaming={false}
          renamingTitle=""
          onContextMenu={noop}
          onSettle={noop}
          onActionSweepStart={noop}
          onUnsettle={noop}
          onSnooze={noop}
          onUnsnooze={noop}
          onUnpin={noop}
          onAcknowledgeWoke={noop}
        />
      </ul>
    </SidebarProvider>,
  );
  return {
    screen,
    card: screen.container.querySelector<HTMLElement>("[data-testid=sidebar-row-card]")!,
    async [Symbol.asyncDispose]() {
      style.remove();
      await screen[Symbol.asyncDispose]();
    },
  };
}

describe("sidebar row fork items", () => {
  it("draws the fork origin just before the title in the default layout", async () => {
    await using row = await renderRow(forked, {});
    const glyph = row.card.querySelector("[data-testid=sidebar-fork-origin]");
    expect(glyph?.getAttribute("aria-label")).toBe(`Forked from ${forked.forkParentTitle}`);
    const title = [...row.card.querySelectorAll("span")].find(
      (span) => span.textContent === forked.thread.title,
    )!;
    expect(glyph!.nextElementSibling).toBe(title);
  });

  it("leaves the fork origin out when the layout hides it", async () => {
    await using row = await renderRow(forked, { hidden: ["forkOrigin"] });
    expect(row.card.querySelector("[data-testid=sidebar-fork-origin]")).toBeNull();
  });

  it("draws the tab colour as an edge stripe by default", async () => {
    await using row = await renderRow(tinted, {});
    const marker = row.card.querySelector<HTMLElement>(
      `[data-testid=sidebar-tab-tint-${tinted.thread.id}]`,
    )!;
    expect(marker.dataset.tabTintForm).toBe("stripe");
    expect(marker.dataset.tabTint).toBe(tinted.tabTint);
    expect(getComputedStyle(marker).position).toBe("absolute");
    expect(marker.getBoundingClientRect().left).toBe(row.card.getBoundingClientRect().left);
  });

  it("draws the tab colour as a dot at its place in the line", async () => {
    await using row = await renderRow(tinted, {
      top: ["projectIcon", "projectName", "spacer", "time"],
      middle: ["tabTint:dot", "title"],
    });
    const marker = row.card.querySelector<HTMLElement>(
      `[data-testid=sidebar-tab-tint-${tinted.thread.id}]`,
    )!;
    expect(marker.dataset.tabTintForm).toBe("dot");
    expect(getComputedStyle(marker).position).not.toBe("absolute");
    const title = [...row.card.querySelectorAll("span")].find(
      (span) => span.textContent === tinted.thread.title,
    )!;
    expect(marker.parentElement).toBe(title.parentElement);
    expect(marker.getBoundingClientRect().right).toBeLessThanOrEqual(
      title.getBoundingClientRect().left,
    );
  });

  it("keeps an edge stripe from holding a kept line open", async () => {
    const layout = {
      top: ["projectIcon", "title", "time"],
      middle: [],
      bottom: ["environment", "spacer", "agents"],
      keep: ["middle", "bottom"],
    } as const;
    const withStripe = await renderRow(tinted, { ...layout, middle: ["tabTint:stripe"] });
    const stripeHeight = withStripe.card.getBoundingClientRect().height;
    await withStripe[Symbol.asyncDispose]();
    await using without = await renderRow(tinted, { ...layout, hidden: ["tabTint"] });
    expect(stripeHeight).toBe(without.card.getBoundingClientRect().height);
  });

  it("draws nothing for a thread without a tab colour", async () => {
    const plain = samples.find((sample) => sample.tabTint === null && !sample.forkParentTitle)!;
    await using row = await renderRow(plain, { middle: ["tabTint:dot", "title"] });
    expect(row.card.querySelector("[data-tab-tint]")).toBeNull();
  });
});
