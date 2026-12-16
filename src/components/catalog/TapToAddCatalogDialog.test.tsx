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
}));

vi.mock("@/hooks/useMasterCatalog", () => ({
  useMasterCatalog: () => ({
    data: state.rows.length ? { pages: [{ products: state.rows }] } : undefined,
    isLoading: false,
    isFetchingNextPage: false,
    hasNextPage: false,
    fetchNextPage: () => {},
  }),
  useCatalogFacets: () => ({ data: state.facets, isLoading: state.facetsLoading }),
  useTapToAdd: () => ({
    isPending: false,
    mutateAsync: async () => ({
      products: [],
      summary: { added: 0, restocked: 0, requested: [] },
    }),
  }),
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
    // The rails used to fall back to fourteen hardcoded electronics names.
    expect(screen.queryByText("catalog.allCategories")).not.toBeInTheDocument();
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

  it("sends a row that comes in sizes to the variant sheet instead of adding it whole", () => {
    state.rows = [ndoo];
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

  it("re-offers a size this shop added itself, so it can be restocked", () => {
    state.rows = [{ ...ndoo, addedSizes: ["60L"] }];
    state.facets = { ...emptyKilimo, rows: 1 };
    render(dialog());
    fireEvent.click(screen.getByRole("button", { name: /^Ndoo/ }));
    expect(screen.getByRole("button", { name: "60L" })).toBeInTheDocument();
  });
});
