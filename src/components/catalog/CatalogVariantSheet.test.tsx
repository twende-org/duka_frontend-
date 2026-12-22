import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CatalogVariantSheet from "./CatalogVariantSheet";
import { I18nProvider } from "@/lib/i18n";
import type { CatalogAsk } from "@/lib/api/domains/catalogCurator";
import type { MasterCatalogProduct } from "@/types";

/**
 * The chip a shop already asked about, marked with what happened to that question.
 *
 * The tap reply reaches only a rep who taps the same size again, so a shop that asked, was refused,
 * and went back to other stock never hears — and the desk's answer dies in a ledger nobody opens.
 * These tests hold the difference between that and a screen that guesses: a declined size is marked
 * before it is chosen, the lead's own reason is what prints when it is, a question still waiting is
 * marked differently from one already answered, and an answered size is left alone because the
 * catalogue now sells it like any other.
 */
const master = (over: Partial<MasterCatalogProduct> = {}): MasterCatalogProduct => ({
  id: "m1",
  name: "Ndoo Kubwa",
  brand: "Oraimo",
  categoryName: "Nyumba",
  niche: "nyumba",
  requiresImei: false,
  isVerified: true,
  isActive: true,
  alreadyAdded: false,
  sizes: [{ value: "20L", barcode: "" }],
  colours: [],
  addedSizes: ["lita 60"],
  addedColours: [],
  ...over,
});

const ask = (over: Partial<CatalogAsk> = {}): CatalogAsk => ({
  rowId: "m1", rowName: "Ndoo Kubwa", sectionKey: "nyumba", kind: "size",
  value: "60L", spellings: ["60L", "lita 60"], shops: 1, shopIds: ["s1"],
  shopNames: ["Duka la Ndoo"], askIds: ["a1"], askedAt: "2026-12-01T10:00:00Z",
  status: "refused", resolvedBy: "lead@x.tz", resolvedAt: "2026-12-02T10:00:00Z",
  note: "Tunaujaza 20L tu.", ...over,
});

function sheet(asks: CatalogAsk[], row: MasterCatalogProduct = master(), lang = "en") {
  localStorage.setItem("twendeduka-lang", lang);
  render(
    <I18nProvider>
      <CatalogVariantSheet
        row={row}
        staged={[]}
        asks={asks}
        onClose={vi.fn()}
        onStage={vi.fn()}
      />
    </I18nProvider>,
  );
}

afterEach(() => localStorage.removeItem("twendeduka-lang"));

describe("CatalogVariantSheet", () => {
  it("marks a declined size the moment the sheet opens, not after it is tapped again", () => {
    sheet([ask()]);
    expect(screen.getByRole("button", { name: /^lita 60/ }).getAttribute("aria-label"))
      .toContain("The catalogue declined lita 60");
    // The words belong to the chip until the rep stands on it, so a declined size never reads as a
    // plain one and the reason is not shouted at every value at once.
    expect(screen.queryByText(/The catalogue declined lita 60/)).toBeNull();
  });

  it("prints the lead's own reason when the marked size is chosen", () => {
    sheet([ask()]);
    fireEvent.click(screen.getByRole("button", { name: /^lita 60/ }));
    expect(screen.getByText("The catalogue declined lita 60 · Tunaujaza 20L tu.")).toBeTruthy();
  });

  it("knows one size by every spelling the rep typed for it", () => {
    // The desk serves the first spelling the shops used; this shelf carries a later one. Matching on
    // the served value alone would leave the chip that was actually refused looking untouched.
    const row = master({ addedSizes: ["60L"] });
    sheet([ask({ value: "lita 60", spellings: ["lita 60", "60L"] })], row);
    expect(screen.getByRole("button", { name: /^60L/ }).getAttribute("aria-label"))
      .toContain("The catalogue declined 60L");
  });

  it("marks a question still waiting apart from one already answered", () => {
    sheet([ask({ status: "open", note: "", resolvedBy: "", resolvedAt: undefined })]);
    const chip = screen.getByRole("button", { name: /^lita 60/ });
    expect(chip.getAttribute("aria-label")).toContain("a lead has not answered");
    expect(chip.getAttribute("aria-label")).not.toContain("declined");
    fireEvent.click(chip);
    expect(screen.getByText(/You asked for lita 60/)).toBeTruthy();
  });

  it("leaves an answered size looking like any other chip", () => {
    // Once the row carries the size it is filed, not pending: a mark here would tell the rep their
    // shelf holds something the catalogue still owes them.
    sheet([ask({ status: "answered" })]);
    expect(screen.queryByRole("button", { name: /declined|has not answered/ })).toBeNull();
  });

  it("says nothing about asks the shop never filed", () => {
    sheet([]);
    expect(screen.getByRole("button", { name: "20L" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "lita 60" })).toBeTruthy();
    expect(screen.queryByText(/declined|has not answered/)).toBeNull();
  });

  it("carries the same two answers in Swahili", () => {
    sheet([ask()], master(), "sw");
    fireEvent.click(screen.getByRole("button", { name: /^lita 60/ }));
    expect(screen.getByText(/Katalogu imekataa lita 60/)).toBeTruthy();
  });
});
