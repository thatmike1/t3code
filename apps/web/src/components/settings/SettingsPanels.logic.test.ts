import { describe, expect, it } from "vite-plus/test";
import {
  autoSettleDaysField,
  type AutoSettleDaysField,
  commitAutoSettleDaysField,
  editAutoSettleDaysField,
  syncAutoSettleDaysField,
  resolveAboutVersion,
} from "./SettingsPanels.logic";

describe("auto-settle days field", () => {
  const type = (field: AutoSettleDaysField, ...drafts: string[]) =>
    drafts.reduce(editAutoSettleDaysField, field);

  it("saves only the finished edit, never a value typed on the way", () => {
    const typed = type(autoSettleDaysField(14), "1", "", "3", "30");
    expect(typed.pending).toBeNull();

    const committed = commitAutoSettleDaysField(typed);
    expect(committed.submit).toBe(30);
    expect(commitAutoSettleDaysField(committed.field).submit).toBeNull();

    const confirmed = syncAutoSettleDaysField(committed.field, 30);
    expect(confirmed).toMatchObject({ saved: 30, draft: "30", pending: null });
  });

  it.each(["0", "91"])("restores the saved value for %j", (draft) => {
    const committed = commitAutoSettleDaysField(type(autoSettleDaysField(14), draft));
    expect(committed.submit).toBeNull();
    expect(committed.field.draft).toBe("14");
  });
});

describe("about version", () => {
  it("prefers the desktop build version over the web bundle version", () => {
    expect(resolveAboutVersion("0.1.0", "0.1.0-fork.20261020.1432")).toBe(
      "0.1.0-fork.20261020.1432",
    );
  });

  it("falls back to the web bundle version without a desktop bridge", () => {
    expect(resolveAboutVersion("0.1.0", null)).toBe("0.1.0");
    expect(resolveAboutVersion("0.1.0", undefined)).toBe("0.1.0");
    expect(resolveAboutVersion("0.1.0", "  ")).toBe("0.1.0");
  });
});
