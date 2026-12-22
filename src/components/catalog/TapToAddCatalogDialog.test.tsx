import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TapToAddCatalogDialog from "./TapToAddCatalogDialog";

/**
 * What a picker says when it has nothing to show is a decision, not a detail.
 *
 * The backend used to rescue an unfiled vertical by returning every other trade's
 * rows, and this dialog made that look deliberate by seeding fourteen electronics
 * pills of its own — so a shop that sells seed met "Simu Janja" twice. These tests
 * pin the honest half: an empty vertical explains itself, names itself, and offers
 * nothing that belongs to another shelf.
 */
vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, lang: "sw" }),
}));
vi.mock("./CatalogStagingSheet", () => ({ default: () => null }));

const state = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  facets: null as Record<string, unknown> | null,
  facetsLoading: false,
  /** Every filter the dialog asked the catalog feed with, oldest first. */
  filters: [] as Record<string, unknown>[],
  laneReads: {} as Record<string, unknown>,
  laneLoad: [] as string[],
  /** What the shop's own door said back: answers about every duka this rep belongs to. */
  myAsks: [] as Record<string, unknown>[],
}));

vi.mock("@/hooks/useMasterCatalog", () => ({
  useMasterCatalog: (filter: Record<string, unknown>) => {
    state.filters.push(filter);
    return {
      data: state.rows.length ? { pages: [{ products: state.rows }] } : undefined,
      isLoading: false,
      isFetchingNextPage: false,
      hasNextPage: false,
      fetchNextPage: () => {},
    };
  },
  useCatalogFacets: () => ({ data: state.facets, isLoading: state.facetsLoading }),
  useCatalogLaneFacets: () => ({
    reads: state.laneReads,
    loading: [],
    error: "",
    load: (key: string) => { state.laneLoad.push(key); },
  }),
  useTapToAdd: () => ({
    isPending: false,
    mutateAsync: async () => ({
      products: [],
      summary: { added: 0, restocked: 0, requested: [] },
    }),
  }),
  useCatalogMyAsks: () => ({ data: state.myAsks }),
}));

const emptyKilimo = {
  categories: [],
  brands: [],
  lanes: [{ key: "agriculture", name: "Agriculture", nameSw: "Kilimo" }],
  rows: 0,
};

/** A catalogue row a lead gave sizes to: it cannot be added whole, only chosen. */
const ndoo = {
  id: "m9",
  name: "Ndoo",
  brand: "Dawid",
  categoryName: "Buckets",
  sizes: [{ value: "20L", barcode: "" }, { value: "30L", barcode: "" }],
  colours: [],
  addedSizes: [],
  addedColours: [],
};

const dialog = () => (
  <TapToAddCatalogDialog shopId="shop-1" open onOpenChange={() => {}} />
);

beforeEach(() => {
  state.rows = [];
  state.facets = null;
  state.facetsLoading = false;
  state.filters = [];
  state.laneReads = {};
  state.laneLoad = [];
  state.myAsks = [];
});

describe("TapToAddCatalogDialog", () => {
  it("names the vertical that has no rows yet", () => {
    state.facets = emptyKilimo;
    render(dialog());
    expect(screen.getByText("catalog.laneEmpty")).toBeInTheDocument();
    expect(screen.getByText("catalog.laneEmptyHint")).toBeInTheDocument();
  });

  it("never offers another trade's filter words", () => {
    state.facets = emptyKilimo;
    render(dialog());
    // The rails used to fall back to fourteen hardcoded electronics names, and a vertical with no
    // filed rows has no shelf to walk down to either.
    expect(screen.queryByRole("tree")).not.toBeInTheDocument();
    expect(screen.queryByText("catalog.pickHeading")).not.toBeInTheDocument();
    expect(screen.queryByText("catalog.allBrands")).not.toBeInTheDocument();
  });

  it("points a shop with no vertical at its categories instead", () => {
    state.facets = { categories: [], brands: [], lanes: [], rows: 0 };
    render(dialog());
    expect(screen.getByText("catalog.noLanes")).toBeInTheDocument();
    expect(screen.queryByText("catalog.laneEmpty")).not.toBeInTheDocument();
  });

  it("offers to clear a filter rather than blaming the vertical", () => {
    vi.useFakeTimers();
    state.facets = { ...emptyKilimo, rows: 4, categories: [{ name: "Viazi", nameSw: "", count: 4 }] };
    render(dialog());
    fireEvent.change(screen.getByPlaceholderText("catalog.searchPlaceholder"), {
      target: { value: "pasofi" },
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByText("catalog.noResults")).toBeInTheDocument();
    expect(screen.getByText("catalog.clearFilters")).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("still shows rows and Swahili shelf words once the lane is filed", () => {
    state.rows = [{
      id: "m1", name: "Spark 20", brand: "Tecno", categoryName: "Smartphones",
      sizes: [], colours: [], addedSizes: [], addedColours: [],
    }];
    state.facets = {
      categories: [{ name: "Smartphones", nameSw: "Simu Janja", count: 1 }],
      brands: [{ name: "Tecno", count: 1 }],
      lanes: [{ key: "electronics", name: "Electronics", nameSw: "Elektroniki" }],
      rows: 1,
    };
    render(dialog());
    expect(screen.getByText("Spark 20")).toBeInTheDocument();
    expect(screen.getByText("Simu Janja")).toBeInTheDocument();
  });

  // The rails became a tree: Sehemu › Kundi for a shop placed in more than one vertical, plain
  // Kundi for the usual one, and every figure on it a number the server counted over the whole lane.
  const electronics = { key: "electronics", name: "Electronics", nameSw: "Elektroniki" };
  const kilimo = { key: "agriculture", name: "Agriculture", nameSw: "Kilimo" };
  const filedShelves = {
    categories: [
      { name: "Smartphones", nameSw: "Simu Janja", count: 4 },
      { name: "Tablets", nameSw: "Tableti", count: 2 },
    ],
    brands: [{ name: "Tecno", count: 4 }],
    lanes: [electronics],
    rows: 6,
  };

  it("filters by the shelf tapped instead of by a rail the merchant scrolled past", () => {
    state.facets = filedShelves;
    render(dialog());
    // One vertical is no choice at all, so the tree starts where the choice is.
    expect(screen.queryByRole("treeitem", { name: /Elektroniki/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("treeitem", { name: /Simu Janja/ }));
    expect(state.filters.at(-1)).toMatchObject({ category: "Smartphones", niche: "" });
  });

  it("prints the count the server made and drops it the moment a search runs", () => {
    vi.useFakeTimers();
    state.facets = filedShelves;
    render(dialog());
    expect(screen.getByRole("treeitem", { name: /Simu Janja/ })).toHaveTextContent("4");
    fireEvent.change(screen.getByPlaceholderText("catalog.searchPlaceholder"), {
      target: { value: "tecno" },
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    // Facet counts ignore `q` on purpose, so leaving them up would price a shelf that is no longer
    // the list the merchant is looking at.
    expect(screen.getByRole("treeitem", { name: /Simu Janja/ })).not.toHaveTextContent("4");
    vi.useRealTimers();
  });

  it("asks for a vertical's shelves when its branch opens", () => {
    state.facets = { ...filedShelves, lanes: [electronics, kilimo] };
    render(dialog());
    expect(screen.getByRole("treeitem", { name: /Kilimo/ })).toBeInTheDocument();
    expect(screen.queryByRole("treeitem", { name: /Simu Janja/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("treeitem", { name: /Kilimo/ }));
    expect(state.laneLoad).toEqual(["agriculture"]);
    // A branch stands for a vertical, so tapping one narrows the browse without naming a word.
    expect(state.filters.at(-1)).toMatchObject({ niche: "agriculture", category: "" });
  });

  it("filters a shelf inside the vertical it was read from", () => {
    state.facets = { ...filedShelves, lanes: [electronics, kilimo] };
    state.laneReads = {
      electronics: { categories: [{ name: "Simu", nameSw: "", count: 9 }], brands: [], lanes: [], rows: 9 },
      agriculture: { categories: [{ name: "Simu", nameSw: "", count: 2 }], brands: [], lanes: [], rows: 2 },
    };
    render(dialog());
    // Open the other vertical first: without that, the niche the tap has to carry could just be the
    // one the branch above it left behind.
    fireEvent.click(screen.getByRole("treeitem", { name: /Elektroniki/ }));
    fireEvent.click(screen.getByRole("treeitem", { name: /Kilimo/ }));
    // The same word lives in both verticals: the tap has to say which one, or the picker answers
    // with handsets when the merchant asked for the two irrigation phone mounts.
    fireEvent.click(screen.getAllByRole("treeitem", { name: /^Simu/ }).at(-1));
    expect(state.filters.at(-1)).toMatchObject({ niche: "agriculture", category: "Simu" });
  });

  it("keeps the open panel on a vertical and folds it once a shelf is chosen", () => {
    state.facets = { ...filedShelves, lanes: [electronics, kilimo] };
    state.laneReads = {
      agriculture: { categories: [{ name: "Matungu", nameSw: "", count: 2 }], brands: [], lanes: [], rows: 2 },
    };
    render(dialog());
    // jsdom has no stylesheet, so the phone panel and the wide column are both in the document here;
    // counting the trees is how the panel's own open/closed state is read.
    const trees = () => screen.getAllByRole("tree").length;
    const row = (name: RegExp) => screen.getAllByRole("treeitem", { name }).at(-1)!;
    expect(trees()).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "catalog.pickHeading" }));
    expect(trees()).toBe(2);
    // A vertical is a step, not a destination: folding the panel here would make the merchant reopen
    // it to reach the shelf they were already walking toward.
    fireEvent.click(row(/Kilimo/));
    expect(trees()).toBe(2);
    fireEvent.click(row(/Matungu/));
    expect(trees()).toBe(1);
  });

  it("returns to the whole shop browse from the crumb", () => {
    state.facets = filedShelves;
    render(dialog());
    fireEvent.click(screen.getByRole("treeitem", { name: /Tableti/ }));
    fireEvent.click(screen.getByLabelText("catalog.pickClear"));
    expect(state.filters.at(-1)).toMatchObject({ niche: "", category: "" });
  });

  it("sends a row that comes in sizes to the variant sheet instead of adding it whole", () => {    state.rows = [ndoo];
    state.facets = { ...emptyKilimo, rows: 1 };
    render(dialog());
    fireEvent.click(screen.getByRole("button", { name: /^Ndoo/ }));
    expect(screen.getByText("catalog.variantTitle")).toBeInTheDocument();
  });

  it("keeps two sizes of one catalogue row as two separate lines", () => {
    state.rows = [ndoo];
    state.facets = { ...emptyKilimo, rows: 1 };
    render(dialog());
    fireEvent.click(screen.getByRole("button", { name: /^Ndoo/ }));
    for (const size of ["20L", "30L"]) {
      fireEvent.click(screen.getByRole("button", { name: size }));
      fireEvent.click(screen.getByRole("button", { name: "catalog.variantStage" }));
    }
    // The card behind the sheet now lists both: one master row, two shelves in this shop.
    expect(screen.getByText("20L, 30L")).toBeInTheDocument();
    expect(screen.queryByText("catalog.variantPick")).not.toBeInTheDocument();
  });

  it("offers a size the catalogue never filed straight from the sheet", () => {
    state.rows = [ndoo];
    state.facets = { ...emptyKilimo, rows: 1 };
    render(dialog());
    fireEvent.click(screen.getByRole("button", { name: /^Ndoo/ }));
    fireEvent.click(screen.getByRole("button", { name: "catalog.variantAddSize" }));
    fireEvent.change(screen.getByPlaceholderText("catalog.variantSizeExample"), {
      target: { value: "60L" },
    });
    fireEvent.click(screen.getByRole("button", { name: "catalog.variantAdd" }));
    expect(screen.getByText("Ndoo 60L")).toBeInTheDocument();
    expect(screen.getByText("catalog.variantShopOnly")).toBeInTheDocument();
  });

  /** A refused ask as the shop's own door serves it: this rep's duka, this row, this size. */
  const refused = {
    rowId: "m9", kind: "size", value: "60L", spellings: ["60L"], shopIds: ["shop-1"],
    status: "refused", note: "Tunaujaza 20L tu.",
  };

  it("carries the lead's answer to the shelf that asked, without another tap", () => {
    state.rows = [{ ...ndoo, addedSizes: ["60L"] }];
    state.myAsks = [refused];
    state.facets = { ...emptyKilimo, rows: 1 };
    render(dialog());
    fireEvent.click(screen.getByRole("button", { name: /^Ndoo/ }));
    // Before this, the answer only reached a rep who happened to tap 60L again and read a toast.
    expect(screen.getByRole("button", { name: /^60L/ }).getAttribute("aria-label"))
      .toContain("catalog.askRefused");
  });

  it("says nothing here about another duka's refusal or another row's", () => {
    state.rows = [{ ...ndoo, addedSizes: ["60L"] }];
    // One rep can belong to two shops, and the door answers for both; a picker that showed the rival's
    // news would tell this shelf it was declined when the other duka was the one refused.
    state.myAsks = [
      { ...refused, shopIds: ["shop-2"] },
      { ...refused, rowId: "m-other" },
    ];
    state.facets = { ...emptyKilimo, rows: 1 };
    render(dialog());
    fireEvent.click(screen.getByRole("button", { name: /^Ndoo/ }));
    expect(screen.getByRole("button", { name: "60L" }).getAttribute("aria-label")).toBeNull();
  });

  it("re-offers a size this shop added itself, so it can be restocked", () => {
    state.rows = [{ ...ndoo, addedSizes: ["60L"] }];
    state.facets = { ...emptyKilimo, rows: 1 };
    render(dialog());
    fireEvent.click(screen.getByRole("button", { name: /^Ndoo/ }));
    expect(screen.getByRole("button", { name: "60L" })).toBeInTheDocument();
  });
});
