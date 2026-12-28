import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CatalogDeskTree from "./CatalogDeskTree";
import type { CatalogSectionStat, CatalogWord } from "@/lib/api/domains/catalogCurator";

/**
 * The desk tree is where "which shelf am I filing?" gets answered, so the tests hold the two
 * things that would silently mislead a typist: the ids the page filters rows with, and the
 * numbers copied straight off the server's counts.
 */
const t = ((key: string) => key) as never;

function section(key: string, extra: Partial<CatalogSectionStat> = {}): CatalogSectionStat {
  return { key, name: key === "food" ? "Food" : "Phones", nameSw: key === "food" ? "Chakula" : "Simu",
    live: 120, pending: 4, canWrite: true,
    rows: 130, tapped: 9, shops: 3, coded: 40, sized: 2,
    wordsFiled: 6, wordsUnused: 1, asksOpen: 0, ...extra };
}

function word(id: string, name: string, nameSw: string, extra: Partial<CatalogWord> = {}): CatalogWord {
  return { id, name, nameSw, label: `${nameSw} (${name})`, rows: 12, pending: 0, fields: [],
    ownFields: false, tracksSerials: false, ...extra };
}

const oils = word("w-1", "Cooking Oil", "Mafuta ya Kupikia", { pending: 3 });
const spices = word("w-2", "Spices", "Viungo", { rows: 0 });

const base = {
  sections: [section("food"), section("electronics", { live: 30, pending: 0 })],
  wordsBySection: { food: [oils, spices] },
  loadingSections: [],
  selectedId: "section:food",
  lang: "sw",
  onSelect: vi.fn(),
  onLoadWords: vi.fn(),
  t,
};

function item(name: string) {
  return screen.getByRole("treeitem", { name: new RegExp(`^${name}`) });
}

describe("CatalogDeskTree", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists the verticals with the counts the server counted", () => {
    render(<CatalogDeskTree {...base} />);
    expect(within(item("Food")).getByText("120")).toBeTruthy();
    expect(within(item("Food")).getByText("4 admin.catalogPendingCount")).toBeTruthy();
    // The open vertical shows its shelves; the other one stays lazy until it is opened.
    expect(screen.getByRole("treeitem", { name: /^Mafuta ya Kupikia/ })).toBeTruthy();
    expect(item("Phones").getAttribute("aria-expanded")).toBe("false");
  });

  it("names a vertical in English while its shelves stay in the reader's language", () => {
    // The vertical names are the curator's filing vocabulary, so they read the same whatever the
    // desk language is. The words underneath are what a merchant's shelf is filed under, so those
    // keep following the switch — one row of this tree has to be readable both ways.
    render(<CatalogDeskTree {...base} lang="sw" />);
    expect(screen.queryByRole("treeitem", { name: /^Chakula/ })).toBeNull();
    expect(within(item("Food")).getByText("Mafuta ya Kupikia")).toBeTruthy();
  });

  it("opens a shelf word with its own live and waiting figures", () => {
    render(<CatalogDeskTree {...base} />);
    const oil = item("Mafuta ya Kupikia");
    expect(within(oil).getByText("12")).toBeTruthy();
    expect(within(oil).getByText("3 admin.catalogPendingCount")).toBeTruthy();
    // A shelf with nothing on it shows its zero but no waiting chip.
    expect(within(item("Viungo")).getByText("0")).toBeTruthy();
    expect(within(item("Viungo")).queryByText("admin.catalogPendingCount")).toBeNull();
  });

  it("filters by the word id and switches vertical by its key", () => {
    const onSelect = vi.fn();
    render(<CatalogDeskTree {...base} onSelect={onSelect} />);
    fireEvent.click(item("Mafuta ya Kupikia"));
    expect(onSelect).toHaveBeenCalledWith("word:w-1");
    fireEvent.click(item("Phones"));
    expect(onSelect).toHaveBeenCalledWith("section:electronics");
  });

  it("strips the node prefix before asking for a vertical's shelves", () => {
    const onLoadWords = vi.fn();
    render(<CatalogDeskTree {...base} selectedId="section:electronics" onLoadWords={onLoadWords} />);
    fireEvent.click(item("Phones"));
    expect(onLoadWords).toHaveBeenCalledWith("electronics");
  });

  it("marks a vertical the account may only read", () => {
    render(
      <CatalogDeskTree
        {...base}
        sections={[section("food", { canWrite: false }), section("electronics")]}
        selectedId="section:electronics"
      />,
    );
    expect(item("Food").textContent).toContain("admin.catalogReadOnly");
  });

  it("ends the branch at a shelf instead of asking the API for shelves inside a shelf", () => {
    const onLoadWords = vi.fn();
    render(<CatalogDeskTree {...base} onLoadWords={onLoadWords} />);
    // This is what the desk did in the browser: an open vertical's own shelves were read as
    // unloaded branches, so each one fired a categories request keyed by a word id and was refused.
    fireEvent.click(item("Mafuta ya Kupikia"));
    fireEvent.click(item("Viungo"));
    expect(onLoadWords.mock.calls.flat()).toEqual([]);
    expect(item("Mafuta ya Kupikia").getAttribute("aria-expanded")).toBeNull();
  });

  it("names shelves in the language the desk works in", () => {
    render(<CatalogDeskTree {...base} lang="en" />);
    expect(screen.getByRole("treeitem", { name: /^Cooking Oil/ })).toBeTruthy();
    expect(screen.queryByRole("treeitem", { name: /^Mafuta ya Kupikia/ })).toBeNull();
  });
});
