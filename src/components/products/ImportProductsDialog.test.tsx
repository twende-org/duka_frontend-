/**
 * The merchant import dialog refusing a staff catalogue file.
 *
 * The two sheets open in the same parser and the parser drops what it does not recognise, so a
 * master-catalogue file dropped here used to reach the preview with three usable columns and post
 * happily — the shop ends up with products priced zero and categories minted from shelf words a
 * curator owns. So the refusal has to happen at the pick stage, before any row is shown and before
 * any request goes out, which is what these tests assert: the dialog is still asking for a file and
 * the mutation was never called.
 *
 * The other side matters just as much. This dialog is how shops load their stock lists, so the file
 * they downloaded from it — and one stray Brand column inside it — has to keep importing.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImportProductsDialog } from "./ImportProductsDialog";
import { toast } from "sonner";

const mutate = vi.hoisted(() => vi.fn());

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, lang: "en" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useProducts", () => ({
  useBulkImportProducts: () => ({ mutate, isPending: false }),
}));

const STAFF_HEADER = "name,category,brand,barcode,sizes,colours,fits,warranty,warranty_months,image_url,requires_imei,section";
const STAFF_ROW = "Tecno Spark 10,Phones,Tecno,8901234567890,64GB,Blue,,12 months,12,https://x/i.jpg,yes,electronics";
const MERCHANT_HEADER = "Name,Barcode,SKU,Category,Unit,Buying Price,Selling Price,Quantity";
const MERCHANT_ROW = "Sukari,8901058000012,SK-001,Chakula,pcs,1500,2000,24";

function csvFile(text: string, name = "bidhaa.csv"): File {
  return { name, type: "text/csv", text: async () => text } as unknown as File;
}

function dialog() {
  return render(
    <ImportProductsDialog isOpen onClose={vi.fn()} shopId="shop-1" branchId="branch-1" />
  );
}

/** The dialog renders through a portal, and the file input is deliberately invisible. */
async function upload(file: File) {
  let input: HTMLInputElement | null = null;
  await waitFor(() => {
    input = document.querySelector('input[type="file"]');
    expect(input).toBeTruthy();
  });
  fireEvent.change(input as HTMLInputElement, { target: { files: [file] } });
}

beforeEach(() => {
  vi.mocked(toast.error).mockClear();
  mutate.mockClear();
});

describe("ImportProductsDialog", () => {
  it("refuses a staff catalogue sheet without leaving the file-picking stage", async () => {
    dialog();
    await upload(csvFile(`${STAFF_HEADER}\n${STAFF_ROW}`, "katalogu-motokaa.csv"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("inventory.import.catalogueSheet"));
    expect(screen.queryByRole("button", { name: /inventory.import.apply/ })).toBeNull();
    expect(document.body.textContent).not.toContain("Tecno Spark 10");
  });

  it("never sends a refused sheet to the import endpoint", async () => {
    dialog();
    await upload(csvFile(`${STAFF_HEADER}\n${STAFF_ROW}`));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(mutate).not.toHaveBeenCalled();
  });

  it("refuses the same sheet after a typist added a Quantity column to it", async () => {
    dialog();
    await upload(csvFile(`${STAFF_HEADER},quantity\n${STAFF_ROW},6`));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("inventory.import.catalogueSheet"));
    expect(mutate).not.toHaveBeenCalled();
  });

  it("still reads the file again after a refusal, so the typist is not stuck", async () => {
    dialog();
    await upload(csvFile(`${STAFF_HEADER}\n${STAFF_ROW}`));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    await upload(csvFile(`${MERCHANT_HEADER}\n${MERCHANT_ROW}`));
    expect(await screen.findByText(/inventory.import.rowsReady/)).toBeTruthy();
  });

  it("previews the shop's own template and imports it on the tap", async () => {
    dialog();
    await upload(csvFile(`${MERCHANT_HEADER}\n${MERCHANT_ROW}`, "stoo.csv"));

    expect(await screen.findByText("Sukari")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /inventory.import.apply/ }));
    await waitFor(() => expect(mutate).toHaveBeenCalledWith(
      { rows: [{
        name: "Sukari", barcode: "8901058000012", sku: "SK-001", category: "Chakula",
        unit: "pcs", buyingPrice: "1500", sellingPrice: "2000", quantity: "24",
      }], branchId: "branch-1" },
      expect.anything(),
    ));
  });

  it("imports a price list that carries an extra Brand column", async () => {
    dialog();
    await upload(csvFile("Name,Brand,Quantity\nGT 2.0,Eveready,12"));

    expect(await screen.findByText("GT 2.0")).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("imports a clothing list whose brands and sizes stand beside its prices", async () => {
    dialog();
    await upload(csvFile("Name,Brand,Sizes,Colours,Unit Price,Quantity\nKitenge XL,Kitenge,S;M;L,Blue,25000,9"));

    expect(await screen.findByText("Kitenge XL")).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("keeps saying so when a file simply has no rows", async () => {
    dialog();
    await upload(csvFile(""));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("inventory.import.noRows"));
    expect(mutate).not.toHaveBeenCalled();
  });
});
