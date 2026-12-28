import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import CatalogCoveragePanel from "./CatalogCoveragePanel";
import type { CatalogSectionStat, CatalogUnfiledRows } from "@/lib/api/domains/catalogCurator";

/**
 * The scoreboard exists so a lead can see which vertical is thin before picking one, so the tests
 * hold the two ways it could mislead instead: figures copied from the wrong column, and the rows that
 * belong to no vertical being left off the screen entirely.
 */
vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    // Placeholders stay in the copy so the sentence is asserted as it renders.
    t: (key: string) => ({
      "admin.coverageUnfiled": "{rows} rows ({live} live) fit no filed vertical: {keys}",
      "admin.coverageTotals": "{rows} rows filed, {stocked} of them stocked in a shop.",
      "admin.coverageSectionsTail": "{n} verticals",
      "admin.coverageSectionOne": "1 vertical",
      "admin.coverageAsksTail": "{n} asks",
      "admin.coverageAskOne": "1 ask",
    }[key] ?? key),
    lang: "en",
  }),
}));

function section(key: string, extra: Partial<CatalogSectionStat> = {}): CatalogSectionStat {
  return {
    key, name: key === "food" ? "Food & Groceries" : "Electronics & Phones",
    nameSw: key === "food" ? "Chakula" : "Simu", live: 20, pending: 3,
    canWrite: true, rows: 27, tapped: 9, shops: 4, coded: 12, sized: 2,
    wordsFiled: 6, wordsUnused: 1, asksOpen: 3, ...extra,
  };
}

const none: CatalogUnfiledRows = { rows: 0, live: 0, keys: [] };

function panel(overrides: Partial<ComponentProps<typeof CatalogCoveragePanel>> = {}) {
  const props = {
    sections: [section("food"), section("electronics", { rows: 5, tapped: 0, asksOpen: 0 })],
    unfiled: none,
    onPick: vi.fn(),
    ...overrides,
  } as ComponentProps<typeof CatalogCoveragePanel>;
  return { ...props, ...render(<CatalogCoveragePanel {...props} />) };
}

describe("CatalogCoveragePanel", () => {
  it("keeps the figures folded until somebody asks for them", () => {
    panel();
    expect(screen.getByText("admin.coverageHeading")).toBeTruthy();
    expect(screen.queryByText("admin.coverageColRows")).toBeNull();
    fireEvent.click(screen.getByText("admin.coverageHeading"));
    expect(screen.getByText("admin.coverageColRows")).toBeTruthy();
  });

  it("prints the numbers the server counted, in the column they belong to", () => {
    panel();
    fireEvent.click(screen.getByText("admin.coverageHeading"));
    const row = screen.getByRole("row", { name: /Food & Groceries/ });
    expect(["27", "9", "4", "12", "2", "6 (1)", "3"].map((figure) =>
      row.textContent?.includes(figure))).toEqual([true, true, true, true, true, true, true]);
  });

  it("names a vertical and switches to it in one tap", () => {
    const { onPick } = panel();
    fireEvent.click(screen.getByText("admin.coverageHeading"));
    // The scoreboard is staff-facing, so it carries the filing name rather than the pill a
    // merchant reads — a typist told to "fill Simu" has no idea that column is handsets.
    expect(screen.queryByText("Chakula")).toBeNull();
    expect(screen.queryByText("Simu")).toBeNull();
    fireEvent.click(screen.getByText("Electronics & Phones"));
    expect(onPick).toHaveBeenCalledWith("electronics");
  });

  it("says how many asks are waiting without opening the table", () => {
    panel();
    expect(screen.getByText("admin.coverageHeading").parentElement?.textContent)
      .toContain("2 verticals · 3 asks");
  });

  it("says one vertical, not one verticals", () => {
    panel({ sections: [section("food", { asksOpen: 1 })] });
    expect(screen.getByText("admin.coverageHeading").parentElement?.textContent)
      .toContain("1 vertical · 1 ask");
  });

  it("shows the rows no vertical can hold, with the lane texts they sit on", () => {
    panel({ unfiled: { rows: 2, live: 1, keys: ["marine", "unknown"] } });
    fireEvent.click(screen.getByText("admin.coverageHeading"));
    expect(screen.getByText(/fit no filed vertical/).textContent)
      .toContain("marine, unknown");
  });

  it("says nothing when the catalogue has no verticals at all", () => {
    const { container } = panel({ sections: [] });
    expect(container.textContent).toBe("");
  });
});
