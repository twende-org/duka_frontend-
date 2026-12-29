import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CatalogShelfDialog } from "./CatalogShelfDialog";
import type { CatalogPhotoDraft } from "@/lib/api/domains/catalogCurator";

/**
 * "Photo a shelf" is the door a batch of sizes arrives through, and until now it had no way to say so:
 * a shelf photographed as two cartons became two master rows, and every shop that tapped the row in
 * inherited one bucket split in two. These tests follow one tapped size from the chip to the filed
 * body, because a control that only looks right on screen and drops the value on save is the failure
 * that reaches a merchant.
 */
const api = vi.hoisted(() => ({
  filed: [] as Record<string, unknown>[],
  offered: [] as { value: string; count: number }[],
}));

vi.mock("@/lib/api/domains/catalogCurator", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/domains/catalogCurator")>()),
  createCatalogRow: vi.fn(async (body: Record<string, unknown>) => {
    api.filed.push(body);
    return { id: "row-1", name: String(body.name ?? "") } as never;
  }),
  fetchCatalogVariants: vi.fn(async () => api.offered),
}));

vi.mock("@/lib/imageUtils", () => ({ compressImage: vi.fn(async (x: string) => x) }));
vi.mock("@/components/common/CameraCapture", () => ({
  CameraCapture: () => null,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, lang: "en" }),
}));

function draft(over: Partial<CatalogPhotoDraft> = {}): CatalogPhotoDraft {
  return {
    name: "Ndoo 20L", brand: "Sunco", barcode: "", warranty: "", categoryId: "w-bucket",
    categoryName: "Bucket", categorySw: "Ndoo", sectionKey: "food",
    fields: [], other: {}, missing: [], already: null, requiresImei: false,
    unplacedCategory: "", ...over,
  };
}

function openDialog() {
  return render(
    <CatalogShelfDialog
      open onClose={vi.fn()} sectionKey="food" sectionLabel="Food & Grocery"
      words={[{ id: "w-bucket", name: "Bucket", nameSw: "Ndoo", fields: [] } as never]}
      initialDrafts={[draft()]}
      onFiled={vi.fn()}
    />,
  );
}

beforeEach(() => {
  api.filed = [];
  api.offered = [];
});

describe("CatalogShelfDialog sizes", () => {
  it("shows the size and colour boxes on a card the typist opens", () => {
    openDialog();
    fireEvent.click(screen.getByLabelText(/admin.catalogShelfShow|admin.catalogShelfHide/i));

    expect(screen.getByRole("textbox", { name: "admin.catalogVariantAddSize" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "admin.catalogVariantAddColour" })).toBeInTheDocument();
  });

  it("files the size the typist tapped, on the row it files", async () => {
    api.offered = [{ value: "30L", count: 4 }];
    openDialog();
    fireEvent.click(screen.getByLabelText(/admin.catalogShelfShow|admin.catalogShelfHide/i));

    fireEvent.focus(screen.getByRole("textbox", { name: "admin.catalogVariantAddSize" }));
    fireEvent.click(await screen.findByRole("button", { name: "30L" }));
    fireEvent.click(screen.getByRole("button", { name: "admin.catalogShelfSubmit" }));

    await waitFor(() => expect(api.filed).toHaveLength(1));
    expect(api.filed[0].sizeOptions).toEqual([{ value: "30L", barcode: "" }]);
    expect(api.filed[0].viaAi).toBe(true);
  });

  it("files no variants for a card nobody expanded", async () => {
    openDialog();
    fireEvent.click(screen.getByRole("button", { name: "admin.catalogShelfSubmit" }));

    await waitFor(() => expect(api.filed).toHaveLength(1));
    expect(api.filed[0]).not.toHaveProperty("sizeOptions");
  });
});
