import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { CatalogBrandInput, CatalogWarrantyInput } from "./CatalogBrandInput";
import type {
  CatalogBrandSuggestion, CatalogWarrantySuggestion,
} from "@/lib/api/domains/catalogCurator";

/**
 * The box that stops one thing being typed four ways — tested through both doors it now serves.
 *
 * What would otherwise be believed here is the list's own behaviour: a suggestion that filled the box
 * with `Tecno 212` would file a brand no shop can filter on, and a field that only ever offered what
 * already exists is the closed list that keeps a new maker out of the catalogue. So the tap, the
 * free-typed new value, and the read that fails are all tested — the last one because a suggestion
 * service that is down must never become a typist who cannot work.
 *
 * The two boxes share their plumbing, which makes the wrong words travelling down the right pipe the
 * failure worth pinning: a warranty field that asks the brand read, or answers with brand wording,
 * looks like a working form and files a promise nobody can find again.
 */
const api = vi.hoisted(() => ({
  brands: [] as CatalogBrandSuggestion[],
  warranties: [] as CatalogWarrantySuggestion[],
  error: false,
  reads: [] as string[],
  warrantyReads: [] as string[],
  sections: [] as (string | undefined)[],
}));

vi.mock("@/lib/api/domains/catalogCurator", () => ({
  fetchCatalogBrands: vi.fn(async ({ q, section }: { q?: string; section?: string }) => {
    api.reads.push(q ?? "");
    api.sections.push(section);
    if (api.error) throw new Error("offline");
    return api.brands;
  }),
  fetchCatalogWarranties: vi.fn(async ({ q, section }: { q?: string; section?: string }) => {
    api.warrantyReads.push(q ?? "");
    api.sections.push(section);
    if (api.error) throw new Error("offline");
    return api.warranties;
  }),
}));

const t = (key: string) => ({
  "admin.catalogFieldBrand": "Brand",
  "admin.catalogBrandSuggest": "Brands already filed",
  "admin.catalogBrandNew": "New — saved exactly as typed",
}[key] ?? key) as string;

/** Every string here is the key's own, so a label borrowed from the brand box cannot pass. */
const tw = (key: string) => ({
  "admin.catalogFieldWarranty": "Warranty",
  "admin.catalogWarrantySuggest": "Warranties already filed",
  "admin.catalogWarrantyNew": "New promise — saved exactly as typed",
}[key] ?? key) as string;

function Harness({ initial = "" }: { initial?: string }) {
  const [brand, setBrand] = useState(initial);
  return <CatalogBrandInput value={brand} onChange={setBrand} t={t} section="electronics" />;
}

beforeEach(() => {
  api.brands = [];
  api.warranties = [];
  api.error = false;
  api.reads = [];
  api.warrantyReads = [];
  api.sections = [];
});

describe("CatalogBrandInput", () => {
  it("fills the box with the brand alone, never the count beside it", async () => {
    api.brands = [{ brand: "Tecno", count: 212 }, { brand: "Teclast", count: 4 }];
    render(<Harness />);

    const box = screen.getByRole("textbox", { name: "Brand" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "tec" } });

    const row = await screen.findByRole("button", { name: /Tecno/ });
    expect(row).toHaveTextContent("212");

    fireEvent.click(row);
    expect((box as HTMLInputElement).value).toBe("Tecno");
    expect(screen.queryByRole("button", { name: /Teclast/ })).toBeNull();
    expect(api.reads[api.reads.length - 1]).toBe("tec");
    expect(api.warrantyReads).toEqual([]);
  });

  it("keeps a maker nobody has filed typable and says so", async () => {
    api.brands = [];
    render(<Harness />);

    const box = screen.getByRole("textbox", { name: "Brand" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Suaic" } });

    await waitFor(() => expect(screen.getByText("New — saved exactly as typed")).toBeInTheDocument());
    expect((box as HTMLInputElement).value).toBe("Suaic");
  });

  it("asks within the vertical being filed", async () => {
    api.brands = [{ brand: "Tecno", count: 212 }];
    render(<Harness initial="Sunco" />);
    fireEvent.focus(screen.getByRole("textbox", { name: "Brand" }));

    await waitFor(() => expect(api.reads.length).toBeGreaterThan(0));
    expect(api.sections).toContain("electronics");
  });

  it("stays usable when the read fails", async () => {
    api.error = true;
    render(<Harness />);

    const box = screen.getByRole("textbox", { name: "Brand" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "tec" } });

    await waitFor(() => expect(api.reads.length).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: /Tecno/ })).toBeNull();
    expect((box as HTMLInputElement).value).toBe("tec");
  });

  it("leaves a filed row's brand alone", async () => {
    api.brands = [{ brand: "Tecno", count: 212 }];
    render(<CatalogBrandInput value="Tecno" onChange={vi.fn()} t={t} readOnly />);

    const box = screen.getByRole("textbox", { name: "Brand" });
    fireEvent.focus(box);
    await new Promise((next) => { setTimeout(next, 350); });
    expect(screen.queryByText("Brands already filed")).toBeNull();
    expect(api.reads).toEqual([]);
  });

  it("picks a brand with the keyboard, and only when one is highlighted", async () => {
    api.brands = [{ brand: "Tecno", count: 212 }, { brand: "Teclast", count: 4 }];
    render(<Harness />);

    const box = screen.getByRole("textbox", { name: "Brand" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "tec" } });
    await screen.findByRole("button", { name: /Tecno/ });

    // Enter with nothing highlighted finishes the field. Auto-taking the top hit would file a
    // brand the typist never chose, which is the mistake this whole field exists to stop.
    fireEvent.keyDown(box, { key: "Enter" });
    expect((box as HTMLInputElement).value).toBe("tec");

    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect((box as HTMLInputElement).value).toBe("Tecno");
    expect(screen.queryByRole("button", { name: /Teclast/ })).toBeNull();
  });
});

describe("CatalogWarrantyInput", () => {
  function WarrantyHarness({ initial = "" }: { initial?: string }) {
    const [warranty, setWarranty] = useState(initial);
    return <CatalogWarrantyInput value={warranty} onChange={setWarranty} t={tw} section="electronics" />;
  }

  it("offers the promise most rows already wear, in the warranty's own words", async () => {
    api.warranties = [
      { warranty: "12 months warranty", count: 148 },
      { warranty: "1 year warranty", count: 15 },
    ];
    render(<WarrantyHarness />);

    const box = screen.getByRole("textbox", { name: "Warranty" });
    fireEvent.focus(box);

    const row = await screen.findByRole("button", { name: /12 months warranty/ });
    expect(screen.getByText("Warranties already filed")).toBeInTheDocument();
    expect(row).toHaveTextContent("148");

    fireEvent.click(row);
    expect((box as HTMLInputElement).value).toBe("12 months warranty");
    // The two doors share their plumbing, so the read they ask is a fact worth pinning.
    expect(api.reads).toEqual([]);
  });

  it("narrows by the letters typed and stays inside the vertical being filed", async () => {
    api.warranties = [{ warranty: "6 months warranty", count: 38 }];
    render(<WarrantyHarness />);

    const box = screen.getByRole("textbox", { name: "Warranty" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "6 mon" } });

    await waitFor(() => expect(api.warrantyReads[api.warrantyReads.length - 1]).toBe("6 mon"));
    expect(api.sections).toContain("electronics");
  });

  it("keeps a promise nobody has filed typeable and says so", async () => {
    api.warranties = [];
    render(<WarrantyHarness />);

    const box = screen.getByRole("textbox", { name: "Warranty" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Lifetime" } });

    await waitFor(() => expect(
      screen.getByText("New promise — saved exactly as typed"),
    ).toBeInTheDocument());
    expect((box as HTMLInputElement).value).toBe("Lifetime");
  });

  it("stays a plain box when the read fails", async () => {
    api.error = true;
    render(<WarrantyHarness />);

    const box = screen.getByRole("textbox", { name: "Warranty" });
    fireEvent.focus(box);
    await waitFor(() => expect(api.warrantyReads.length).toBeGreaterThan(0));
    expect(screen.queryByText("Warranties already filed")).toBeNull();
    fireEvent.change(box, { target: { value: "12 months" } });
    expect((box as HTMLInputElement).value).toBe("12 months");
  });
});
