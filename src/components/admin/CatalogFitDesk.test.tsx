/**
 * The fits vocabulary desk, tested on the four things a vocabulary screen gets wrong.
 *
 * A tree is only useful while it can be walked one tap at a time and while the same words answer every
 * vertical — so the vehicles branch (Bajaj > Boxer) and the phones branch (Samsung > Galaxy A15) are
 * both pinned here, because a desk that reads only one of them is a second table wearing the first one's
 * name.
 *
 * Then the two ways a filing goes wrong quietly. A duplicate filed twice splits the answers to
 * "what fits a Boxer" across two rows, so the server's own sentence — with the count of products
 * standing on the branch — must reach the lead unchanged rather than as a paraphrase. And a branch filed
 * with no vertical is invisible to every lane's picker forever, so the desk refuses before it sends,
 * which this file proves by asserting no request went out at all.
 *
 * Also pinned: a forty-branch read says it stopped at forty (a lead who cannot see a make files a second
 * one), filing controls belong to a lead alone, and the panel does not hide itself before a vertical is
 * picked — the picker is the first tap, so a desk that vanished while empty could never be reached.
 * Nothing here deletes a branch, so there is no test for a delete button; the absence is the rule.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CatalogFitDesk from "./CatalogFitDesk";
import { ApiError } from "@/lib/api/errors";
import type { CatalogFitment, CatalogSectionStat } from "@/lib/api/domains/catalogCurator";

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => ({
      "admin.fitsTreeHeading": "Models a part fits",
      "admin.fitsTreeDesc": "The make, then the model, then the engine.",
      "admin.fitsTreePickSection": "Pick a vertical first",
      "admin.fitsTreeSearch": "Search models",
      "admin.fitsTreeRetry": "Try again",
      "admin.fitsTreeRoot": "All makes",
      "admin.fitsTreeSearchResults": "Search results",
      "admin.fitsTreeTruncated": "Showing first 40. Search to narrow.",
      "admin.fitsTreeEmpty": "Nothing filed in this vertical yet.",
      "admin.fitsTreeNoResults": "Nothing filed matches {q}",
      "admin.fitsTreeOpen": "Open",
      "admin.fitsTreeAddMake": "Add a make",
      "admin.fitsTreeAddModel": "Add a model under {name}",
      "admin.fitsTreeAddEngine": "Add an engine under {name}",
      "admin.fitsTreeNeedsName": "Name the make, model or engine you are filing.",
      "admin.fitsTreeNeedsSection": "Name the vertical these fits belong to. A fit filed with no "
        + "vertical is invisible to every lane's picker.",
      "admin.fitsTreeDepthNote": "An engine is the deepest level this desk can name.",
      "admin.fitsTreeNamePlaceholder": "e.g. Boxer, HLX 125, Galaxy A15",
      "admin.fitsTreeFile": "File it",
      "admin.fitsTreeFiledToast": "{name} is filed under {path}",
      "admin.fitsTreeLeadOnly": "A catalogue lead files what a part fits.",
      "admin.fitsKindMake": "Make",
      "admin.fitsKindModel": "Model",
      "admin.fitsKindEngine": "Engine",
      "admin.fitsKindDevice": "Device",
      "admin.fitsKindOther": "Other",
    }[key] ?? key),
    lang: "en",
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const api = vi.hoisted(() => ({
  reads: [] as Record<string, string | undefined>[],
  trees: {} as Record<string, unknown[]>,
  error: null as unknown,
  createError: null as unknown,
  sent: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/api/domains/catalogCurator", () => ({
  fetchCatalogFitments: vi.fn(async (input: Record<string, string | undefined> = {}) => {
    api.reads.push(input);
    if (api.error) throw api.error;
    const key = `${input.section ?? ""}|${input.parent ?? ""}|${input.q ?? ""}`;
    return api.trees[key] ?? [];
  }),
  createCatalogFitment: vi.fn(async (input: Record<string, unknown>) => {
    api.sent.push(input);
    if (api.createError) throw api.createError;
    return {
      id: `filed-${api.sent.length}`, name: String(input.name), target_type: String(input.kind),
      parent_id: input.parent ?? null, full_path: String(input.name),
    };
  }),
}));

function node(id: string, name: string, kind: string, parentId: string | null = null): CatalogFitment {
  return {
    id, name, targetType: kind, parentId, fullPath: parentId ? `x > ${name}` : name,
    note: "", verified: false,
  };
}

function section(key: string, name: string): CatalogSectionStat {
  return {
    key, name, nameSw: name, live: 20, pending: 3, canWrite: true, rows: 27, tapped: 9,
    shops: 4, coded: 12, sized: 2, wordsFiled: 6, wordsUnused: 1, asksOpen: 3,
  };
}

const SECTIONS = [section("vehicles", "Automotive & Parts"), section("electronics", "Electronics & Phones")];

function desk(isLead = true) {
  return render(<CatalogFitDesk isLead={isLead} sections={SECTIONS} />);
}

async function pickVertical(name = "Pick a vertical first", value = "vehicles") {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
}

beforeEach(() => {
  api.reads = [];
  api.sent = [];
  api.error = null;
  api.createError = null;
  api.trees = {
    "vehicles||": [node("bajaj", "Bajaj", "make"), node("toyota", "Toyota", "make")],
    "vehicles|bajaj|": [node("boxer", "Boxer", "model", "bajaj")],
    "vehicles|boxer|": [node("bm150", "BM150", "engine", "boxer")],
    "electronics||": [node("samsung", "Samsung", "make"), node("tecno", "Tecno", "make")],
    "electronics|samsung|": [node("a15", "Galaxy A15", "model", "samsung")],
  };
});

describe("CatalogFitDesk", () => {
  it("walks a vertical from the make to the model", async () => {
    desk();
    pickVertical();
    expect(await screen.findByText("Bajaj")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Bajaj — Open" }));

    expect(await screen.findByText("Boxer")).toBeTruthy();
    expect(api.reads[1]).toEqual({ section: "vehicles", parent: "bajaj" });
  });

  it("walks the same tree in phones, because one table serves every vertical", async () => {
    desk();
    pickVertical("Pick a vertical first", "electronics");
    expect(await screen.findByText("Samsung")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Samsung — Open" }));

    expect(await screen.findByText("Galaxy A15")).toBeTruthy();
    expect(api.reads[1]).toEqual({ section: "electronics", parent: "samsung" });
  });

  it("refuses to file without a vertical, and sends nothing to the server", async () => {
    desk();
    fireEvent.change(screen.getByLabelText("Add a make"), { target: { value: "Haojue" } });
    fireEvent.click(screen.getByRole("button", { name: "File it" }));

    expect((await screen.findByRole("alert")).textContent)
      .toContain("A fit filed with no vertical is invisible");
    expect(api.sent).toEqual([]);
    expect(api.reads).toEqual([]);
  });

  it("shows the server's own duplicate sentence, count and all", async () => {
    api.createError = new ApiError("clash", {
      status: 400,
      data: { name: ['"Boxer" is already filed as a model under Bajaj, which 14 product(s) claim to fit.'] },
    });
    desk();
    pickVertical();
    fireEvent.click(await screen.findByRole("button", { name: "Bajaj — Open" }));
    fireEvent.change(await screen.findByLabelText("Add a model under Bajaj"),
      { target: { value: "Boxer" } });
    fireEvent.click(screen.getByRole("button", { name: "File it" }));

    expect((await screen.findByRole("alert")).textContent)
      .toContain('"Boxer" is already filed as a model under Bajaj, which 14 product(s) claim to fit.');
  });

  it("files the model under the make it was standing in", async () => {
    desk();
    pickVertical();
    fireEvent.click(await screen.findByRole("button", { name: "Bajaj — Open" }));
    fireEvent.change(await screen.findByLabelText("Add a model under Bajaj"),
      { target: { value: "Pulsar" } });
    fireEvent.click(screen.getByRole("button", { name: "File it" }));

    await waitFor(() => expect(api.sent).toEqual([{
      name: "Pulsar", kind: "model", section: "vehicles", parent: "bajaj",
    }]));
    expect(await screen.findByText("Pulsar")).toBeTruthy();
  });

  it("says out loud when a read stopped at forty branches", async () => {
    api.trees["vehicles||"] = Array.from({ length: 40 },
      (_, index) => node(`make-${index}`, `Make ${index}`, "make"));
    desk();
    pickVertical();

    expect(await screen.findByText("Showing first 40. Search to narrow.")).toBeTruthy();
  });

  it("keeps quiet about the limit while the list is shorter than it", async () => {
    desk();
    pickVertical();
    expect(await screen.findByText("Toyota")).toBeTruthy();
    expect(screen.queryByText("Showing first 40. Search to narrow.")).toBeNull();
  });

  it("searches the vertical rather than the branch it is standing in", async () => {
    api.trees["vehicles||hlx"] = [node("hlx", "HLX 125", "model", "tvs")];
    desk();
    pickVertical();
    fireEvent.change(screen.getByLabelText("Search models"), { target: { value: "hlx" } });

    expect((await screen.findByText("HLX 125")).closest("li")?.textContent).toContain("x > HLX 125");
    await waitFor(() => expect(api.reads[api.reads.length - 1]).toEqual({
      section: "vehicles", q: "hlx",
    }));
  });

  it("keeps the picker on the page before a vertical is chosen, because that is the first tap", async () => {
    const { container } = desk(false);
    await waitFor(() => expect(container.textContent).not.toBe(""));
    expect(screen.getByLabelText("Pick a vertical first")).toBeTruthy();
  });

  it("leaves a curator reading the vocabulary without a form to file", async () => {
    desk(false);
    pickVertical();
    expect(await screen.findByText("Bajaj")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "File it" })).toBeNull();
    expect(screen.getByText("A catalogue lead files what a part fits.")).toBeTruthy();
  });

  it("removes itself when the grant has lapsed rather than explaining access", async () => {
    api.error = new ApiError("refused", {
      status: 403, data: { detail: ["Catalogue curator access required."] },
    });
    const { container } = desk();
    pickVertical();

    await waitFor(() => expect(container.textContent).toBe(""));
  });
});
