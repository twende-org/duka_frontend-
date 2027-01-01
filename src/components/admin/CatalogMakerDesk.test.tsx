import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CatalogMakerDesk from "./CatalogMakerDesk";
import { ApiError } from "@/lib/api/errors";
import { MAKER_KINDS } from "@/lib/api/domains/catalogCurator";

/**
 * The makers list, tested on the two things a vocabulary desk gets wrong.
 *
 * The dropdown may only offer the kinds the backend has names for — a sixth option saves a value no
 * filter can ever ask for, and reads as an unset maker everywhere else. And a typist must not be handed
 * a control that refuses them: whether Sundown is a copy of a Bosch is a claim about every row in the
 * book, so the list shows them the answer and keeps the selector for a lead.
 *
 * Also pinned: a refusal stays on the maker it is about, a maker that vanished re-reads the whole page
 * rather than leaving a stale spelling, and a search that answers nothing says so instead of showing an
 * empty vocabulary that reads as "nobody has filed makers yet".
 */
vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => ({
      "admin.makerKindGenuine": "Genuine",
      "admin.makerKindAftermarket": "Aftermarket",
      "admin.makerKindCopy": "Copy",
      "admin.makerKindUniversal": "Universal",
      "admin.makerKindUnbranded": "Unbranded",
      "admin.makersRows": "{n} rows",
      "admin.makersCount": "{n} makers",
      "admin.makersKindSetToast": "{maker} is now {kind}",
      "admin.makersKindLeadOnly": "A catalogue lead settles what kind a maker is",
      "admin.makersUndecided": "nobody has settled the kind",
      "admin.makersLoadMore": "Load the rest",
    }[key] ?? key),
    lang: "en",
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const api = vi.hoisted(() => ({
  pages: [] as Record<string, unknown>[][],
  error: null as unknown,
  settleError: null as unknown,
  reads: [] as { q?: string; page?: number }[],
  sent: [] as { id: string; kind: string }[],
}));

vi.mock("@/lib/api/domains/catalogCurator", async () => {
  const kinds = ["genuine", "aftermarket", "copy", "universal", "unbranded"] as const;
  return {
    MAKER_KINDS: kinds,
    listCatalogMakers: vi.fn(async (query: { q?: string; page?: number } = {}) => {
      api.reads.push(query);
      if (api.error) throw api.error;
      const wanted = (query.q || "").toLowerCase();
      const answers = (row: Record<string, unknown>) => !wanted
        || String(row.name).toLowerCase().includes(wanted);
      const page = query.page ?? 1;
      // ``count`` answers the search rather than the whole table, exactly as the server's does, so the
      // desk cannot show "load the rest" beside a spelling nobody filed.
      const all = api.pages.flat().filter(answers);
      return { makers: (api.pages[page - 1] ?? []).filter(answers), total: all.length, page };
    }),
    settleCatalogMakerKind: vi.fn(async (id: string, kind: string) => {
      api.sent.push({ id, kind });
      if (api.settleError) throw api.settleError;
      const maker = api.pages.flat().find((row) => row.id === id);
      return { ...maker, brandType: kind, typeSetBy: "lead@example.com" };
    }),
  };
});

function maker(overrides: Record<string, unknown> = {}) {
  return {
    id: "b-1", name: "Bosch", brandType: "genuine", rows: 128, typeSetBy: "", ...overrides,
  };
}

function desk(overrides = {}) {
  return render(<CatalogMakerDesk isLead {...overrides} />);
}

beforeEach(() => {
  api.pages = [[maker()]];
  api.error = null;
  api.settleError = null;
  api.reads = [];
  api.sent = [];
});

describe("CatalogMakerDesk", () => {
  it("lists each maker with how many rows stand on it", async () => {
    desk();
    expect(await screen.findByText("Bosch")).toBeTruthy();
    expect(screen.getByText("128 rows")).toBeTruthy();
  });

  it("says nobody has settled a kind rather than hiding the blank", async () => {
    desk();
    expect(await screen.findByText("nobody has settled the kind")).toBeTruthy();
  });

  it("names whoever settled it, so a judged maker reads differently from a default", async () => {
    api.pages = [[maker({ typeSetBy: "amina@example.com" })]];
    desk();
    expect((await screen.findByText(/amina@example.com/)).textContent)
      .toContain("admin.makersSettledBy");
  });

  it("offers exactly the kinds the catalogue has names for", async () => {
    desk();
    const box = await screen.findByLabelText("Bosch — admin.makersKindLabel");
    expect(Array.from((box as HTMLSelectElement).options).map((option) => option.value))
      .toEqual([...MAKER_KINDS]);
  });

  it("settles a maker to the kind a lead picks and keeps the answer on the line", async () => {
    desk();
    const box = await screen.findByLabelText("Bosch — admin.makersKindLabel");
    fireEvent.change(box, { target: { value: "aftermarket" } });
    await waitFor(() => expect(api.sent).toEqual([{ id: "b-1", kind: "aftermarket" }]));
    expect((box as HTMLSelectElement).value).toBe("aftermarket");
    // The answer stays on the line the lead was looking at, with the name that gave it.
    expect(screen.getByText(/lead@example.com/)).toBeTruthy();
  });

  it("sends nothing when the same kind is tapped again", async () => {
    desk();
    const box = await screen.findByLabelText("Bosch — admin.makersKindLabel");
    fireEvent.change(box, { target: { value: "genuine" } });
    await waitFor(() => expect(api.reads.length).toBe(1));
    expect(api.sent).toEqual([]);
  });

  it("refuses a typist the control and tells them who decides", async () => {
    const { container } = render(<CatalogMakerDesk isLead={false} />);
    expect(await screen.findByText("Bosch")).toBeTruthy();
    expect(container.querySelector("select")).toBeNull();
    expect(screen.getByText("Genuine")).toBeTruthy();
    expect(screen.getByText("A catalogue lead settles what kind a maker is")).toBeTruthy();
  });

  it("keeps the server's own sentence on the maker it refused", async () => {
    api.settleError = new ApiError("refused", {
      status: 403, data: { detail: ["Catalogue lead access required."] },
    });
    desk();
    fireEvent.change(await screen.findByLabelText("Bosch — admin.makersKindLabel"),
      { target: { value: "copy" } });
    expect((await screen.findByRole("alert")).textContent).toContain("Catalogue lead access required");
    expect((screen.getByLabelText("Bosch — admin.makersKindLabel") as HTMLSelectElement).value)
      .toBe("genuine");
  });

  it("re-reads the vocabulary when the maker it was shown has gone", async () => {
    api.settleError = new ApiError("gone", {
      status: 400, data: { brand_type: ["No maker with that id. Reload the list."] },
    });
    desk();
    fireEvent.change(await screen.findByLabelText("Bosch — admin.makersKindLabel"),
      { target: { value: "copy" } });
    await waitFor(() => expect(api.reads.length).toBe(2));
    expect(api.reads[1]).toEqual({ q: "", page: 1 });
  });

  it("removes itself when the account cannot open the list at all", async () => {
    api.error = new ApiError("forbidden", { status: 403 });
    const { container } = desk();
    await waitFor(() => expect(api.reads.length).toBe(1));
    expect(container.textContent).toBe("");
  });

  it("says the read failed rather than showing an empty vocabulary", async () => {
    api.error = new ApiError("boom", { status: 500 });
    desk();
    expect(await screen.findByText("boom")).toBeTruthy();
    expect(screen.getByText("admin.makersRetry")).toBeTruthy();
  });

  it("renders nothing while there are no makers filed at all", async () => {
    api.pages = [[]];
    const { container } = desk();
    await waitFor(() => expect(api.reads.length).toBe(1));
    expect(container.textContent).toBe("");
  });

  it("searches on a pause and names a spelling nobody filed", async () => {
    desk();
    const box = await screen.findByLabelText("admin.makersSearch");
    fireEvent.change(box, { target: { value: "Vici" } });
    // One read for the pause in typing, not one per letter — the door searches the whole table.
    await waitFor(() => expect(api.reads).toEqual([{ q: "", page: 1 }, { q: "Vici", page: 1 }]));
    expect(screen.getByText("admin.makersEmptySearch")).toBeTruthy();
  });

  it("loads the rest and shows one line per maker when a page repeats one", async () => {
    api.pages = [[maker()], [maker({ id: "b-1", rows: 130 }), maker({ id: "b-2", name: "Sundown" })]];
    desk();
    fireEvent.click(await screen.findByText("Load the rest"));
    await waitFor(() => expect(api.reads).toEqual([{ q: "", page: 1 }, { q: "", page: 2 }]));
    expect(screen.getAllByText("Bosch")).toHaveLength(1);
    expect(screen.getByText("Sundown")).toBeTruthy();
    expect(screen.getByText("130 rows")).toBeTruthy();
  });
});
