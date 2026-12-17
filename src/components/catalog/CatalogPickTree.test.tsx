import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import CatalogPickTree, { shelfNodeId, shelfOfNode } from "./CatalogPickTree";
import type { CatalogFacets } from "@/lib/api/domains/catalog";

const t = (key: string) => key;

const lane = (key: string, nameSw: string) => ({ key, name: key, nameSw });
const read = (rows: number, names: string[]): CatalogFacets => ({
  categories: names.map((name, at) => ({ name, nameSw: "", count: rows - at })),
  brands: [],
  lanes: [],
  rows,
});

const tree = (props: Partial<React.ComponentProps<typeof CatalogPickTree>> = {}) => (
  <CatalogPickTree
    lanes={[lane("electronics", "Elektroniki"), lane("agriculture", "Kilimo")]}
    categories={[{ name: "Simu", nameSw: "", count: 9 }]}
    laneFacets={{}}
    loadingLanes={[]}
    niche=""
    category=""
    totalRows={11}
    hideCounts={false}
    onSelect={() => {}}
    onLoadLane={() => {}}
    t={t as never}
    {...props}
  />
);

describe("CatalogPickTree", () => {
  it("counts what the server counted and stays quiet about what it has not", () => {
    render(tree());
    expect(screen.getByRole("treeitem", { name: /catalog.pickAll/ })).toHaveTextContent("11");
    // Nobody has read Kilimo's shelves yet, so its row carries its name and nothing else.
    expect(screen.getByRole("treeitem", { name: /Kilimo/ })).toHaveTextContent(/^Kilimo$/);
  });

  it("shows a vertical's own row count once its read lands", () => {
    render(tree({ laneFacets: { agriculture: read(2, ["Simu"]) } }));
    expect(screen.getByRole("treeitem", { name: /Kilimo/ })).toHaveTextContent("2");
  });

  it("round-trips a shelf word that carries the id's own separators", () => {
    expect(shelfOfNode(shelfNodeId("electronics", "Chargers & Cables|Pro")))
      .toEqual({ niche: "electronics", category: "Chargers & Cables|Pro" });
  });

  it("refuses to invent a shelf for the rows it did not come from", () => {
    expect(shelfOfNode("all")).toBeNull();
    expect(shelfOfNode("lane:electronics")).toBeNull();
  });
});
