import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { CatalogBrandInput } from "./CatalogBrandInput";
import type { CatalogBrandSuggestion } from "@/lib/api/domains/catalogCurator";

/**
 * The brand box that stops a maker being typed four ways.
 *
 * What would otherwise be believed here is the list's own behaviour: a suggestion that filled the
 * box with `Tecno 212` would file a brand no shop can filter on, and a field that only ever offered
 * what already exists is the closed list that keeps a new maker out of the catalogue. So the tap, the
 * free-typed new brand, and the read that fails are all tested — the last one because a suggestion
 * service that is down must never become a typist who cannot work.
 */
const api = vi.hoisted(() => ({
  brands: [] as CatalogBrandSuggestion[],
  error: false,
  reads: [] as string[],
  sections: [] as (string | undefined)[],
}));

vi.mock("@/lib/api/domains/catalogCurator", () => ({
  fetchCatalogBrands: vi.fn(async ({ q, section }: { q?: string; section?: string }) => {
    api.reads.push(q ?? "");
    api.sections.push(section);
    if (api.error) throw new Error("offline");
    return api.brands;
  }),
}));

const t = (key: string) => ({
  "admin.catalogFieldBrand": "Brand",
  "admin.catalogBrandSuggest": "Brands already filed",
  "admin.catalogBrandNew": "New — saved exactly as typed",
}[key] ?? key) as string;

function Harness({ initial = "" }: { initial?: string }) {
  const [brand, setBrand] = useState(initial);
  return <CatalogBrandInput value={brand} onChange={setBrand} t={t} section="electronics" />;
}

beforeEach(() => {
  api.brands = [];
  api.error = false;
  api.reads = [];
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
