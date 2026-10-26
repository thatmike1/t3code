import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildSidebarProjectScopeMenu,
  isFavouriteProjectGroup,
  OTHER_PROJECTS_TOGGLE_VALUE,
  orderFavouriteProjectGroupsFirst,
} from "./sidebarProjectPreferences";

const desktop = EnvironmentId.make("env-desktop");
const vps = EnvironmentId.make("env-vps");
const laptop = EnvironmentId.make("env-laptop");

function group(projectKey: string, ...physicalProjectKeys: string[]) {
  return {
    projectKey,
    displayName: projectKey,
    memberProjects: physicalProjectKeys.map((physicalProjectKey) => ({ physicalProjectKey })),
  };
}

const ccChat = group("ccChat", "env-desktop:/git/ccchat", "env-vps:/srv/ccchat");
const t3code = group("t3code", "env-desktop:/git/t3code");
const oneOffA = group("one-off-a", "env-vps:/jobs/a");
const oneOffB = group("one-off-b", "env-vps:/jobs/b");
const groups = [oneOffA, ccChat, oneOffB, t3code];

const labelMatches = (item: { label: string }, query: string) =>
  item.label.toLowerCase().includes(query.toLowerCase());

function menu(input: {
  favouriteKeys: string[];
  otherExpanded?: boolean;
  selectedKey?: string | null;
  query?: string;
}) {
  return buildSidebarProjectScopeMenu({
    groups,
    favouriteKeys: new Set(input.favouriteKeys),
    otherExpanded: input.otherExpanded ?? false,
    selectedKey: input.selectedKey ?? null,
    query: input.query ?? "",
    matches: labelMatches,
  });
}

describe("favourite project groups", () => {
  it("treats a grouped repo as favourite when any one of its checkouts is", () => {
    expect(isFavouriteProjectGroup(ccChat, new Set(["env-vps:/srv/ccchat"]))).toBe(true);
    expect(isFavouriteProjectGroup(ccChat, new Set(["env-vps:/jobs/a"]))).toBe(false);
  });

  it("moves favourites to the front without reordering either bucket", () => {
    const ordered = orderFavouriteProjectGroupsFirst(
      groups,
      new Set(["env-desktop:/git/t3code", "env-desktop:/git/ccchat"]),
    );
    expect(ordered.map((entry) => entry.projectKey)).toEqual([
      "ccChat",
      "t3code",
      "one-off-a",
      "one-off-b",
    ]);
  });
});

describe("buildSidebarProjectScopeMenu", () => {
  it("lists every project plainly until the first favourite exists", () => {
    const { visibleItems } = menu({ favouriteKeys: [] });
    expect(visibleItems.map((item) => item.value)).toEqual([
      "all",
      "one-off-a",
      "ccChat",
      "one-off-b",
      "t3code",
    ]);
  });

  it("folds the rest under Other projects once favourites exist", () => {
    const { items, visibleItems } = menu({
      favouriteKeys: ["env-desktop:/git/ccchat", "env-desktop:/git/t3code"],
    });
    expect(visibleItems.map((item) => item.value)).toEqual([
      "all",
      "ccChat",
      "t3code",
      OTHER_PROJECTS_TOGGLE_VALUE,
    ]);
    expect(visibleItems.at(-1)).toMatchObject({ label: "Other projects (2)", expanded: false });
    // the full item list still knows the folded projects, so a stored scope resolves.
    expect(items.map((item) => item.value)).toContain("one-off-b");
  });

  it("shows the folded projects when expanded", () => {
    const { visibleItems } = menu({
      favouriteKeys: ["env-desktop:/git/ccchat"],
      otherExpanded: true,
    });
    expect(visibleItems.map((item) => item.value)).toEqual([
      "all",
      "ccChat",
      OTHER_PROJECTS_TOGGLE_VALUE,
      "one-off-a",
      "one-off-b",
      "t3code",
    ]);
  });

  it("keeps the selected project visible while Other is folded", () => {
    const { visibleItems } = menu({
      favouriteKeys: ["env-desktop:/git/ccchat"],
      selectedKey: "one-off-b",
    });
    expect(visibleItems.map((item) => item.value)).toEqual([
      "all",
      "ccChat",
      OTHER_PROJECTS_TOGGLE_VALUE,
      "one-off-b",
    ]);
  });

  it("searches folded projects too, favourites first", () => {
    const { visibleItems } = menu({
      favouriteKeys: ["env-desktop:/git/t3code"],
      query: "o",
    });
    expect(visibleItems.map((item) => item.value)).toEqual(["t3code", "one-off-a", "one-off-b"]);
  });
});
