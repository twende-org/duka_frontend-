/**
 * The two spreadsheet contracts, kept apart.
 *
 * The staff master-catalogue sheet and a shop's price list are read by the same fold-and-drop rule,
 * so a catalogue file uploaded to the merchant import dialog does not fail — it parses into name,
 * barcode and category, and the import then creates those as shop products priced zero while minting
 * fresh categories around them. Every case below is one side of that mistake: the sheets a typist or
 * an AI hands back are refused before a single row is mapped, and the sheets a shop actually keeps —
 * including one that happens to have a Brand column, or sizes beside its prices — still import.
 *
 * The refusal is judged on the header row, so it is pinned both as read from a .csv and from an
 * .xlsx, where the file arrives as the staff desk exports it. And because a typist can add a column
 * to a sheet after downloading it, the words only a catalogue uses — the vertical, what a part fits —
 * are pinned to refuse with prices standing beside them, while the words shops share still need the
 * missing-price signal to refuse.
 */
import { describe, expect, it, vi } from "vitest";
import {
  CatalogueSheetError,
  isCatalogueSheetHeader,
  parseProductsFile,
} from "./productsWorkbook";

const STAFF_HEADER = "name,category,brand,barcode,sizes,colours,fits,warranty,warranty_months,image_url,requires_imei,section";
const STAFF_ROW = "Pumpkin Oil 5L,Cooking Oil,Tupeuke,8901234567890,1L/5L,,HLX 125,12 months,12,,no,vehicles";
const MERCHANT_HEADER = "Name,Barcode,SKU,Category,Unit,Buying Price,Selling Price,Quantity";
const MERCHANT_ROW = "Sukari,8901058000012,SK-001,Chakula,pcs,1500,2000,24";

/** A stubbed exceljs: the sheets below are built from the same matrix shape readXlsx walks. */
vi.mock("exceljs/dist/exceljs.min.js", () => ({
  default: {
    Workbook: class Workbook {
      worksheets: unknown[] = [];
      xlsx = {
        load: async (buffer: ArrayBuffer) => {
          const matrix = JSON.parse(new TextDecoder().decode(buffer)) as string[][];
          this.worksheets = [{
            eachRow: (visit: (row: unknown) => void) => matrix.forEach((cells) => visit(stubRow(cells))),
          }];
        },
      };
    },
  },
}));

function stubRow(cells: string[]) {
  return {
    cellCount: cells.length,
    getCell: (index: number) => ({ value: cells[index - 1] ?? "" }),
  };
}

function csvFile(text: string, name = "bidhaa.csv"): File {
  return { name, type: "text/csv", text: async () => text } as unknown as File;
}

function xlsxFile(matrix: string[][], name = "bidhaa.xlsx"): File {
  const buffer = new TextEncoder().encode(JSON.stringify(matrix)).buffer;
  return { name, type: "", arrayBuffer: async () => buffer } as unknown as File;
}

describe("isCatalogueSheetHeader", () => {
  it("reads the staff sheet by its columns alone", () => {
    expect(isCatalogueSheetHeader(STAFF_HEADER.split(","))).toBe(true);
  });

  it("reads the merchant template as a price list", () => {
    expect(isCatalogueSheetHeader(MERCHANT_HEADER.split(","))).toBe(false);
  });

  it("says no to an empty header row", () => {
    expect(isCatalogueSheetHeader([])).toBe(false);
  });

  it("refuses on two words no price list uses, even beside a selling price", () => {
    expect(isCatalogueSheetHeader(["Name", "Section", "Fits", "Selling Price"])).toBe(true);
  });

  it("trusts a brand-and-sizes list once it carries money", () => {
    expect(isCatalogueSheetHeader(["Name", "Brand", "Sizes", "Quantity"])).toBe(false);
  });
});

describe("parseProductsFile refuses the staff catalogue sheet", () => {
  it("refuses the sheet as the curator desk exports it", async () => {
    await expect(parseProductsFile(csvFile(`${STAFF_HEADER}\n${STAFF_ROW}`)))
      .rejects.toBeInstanceOf(CatalogueSheetError);
  });

  it("refuses the problems export, which is the same sheet with two columns added", async () => {
    await expect(parseProductsFile(csvFile(`${STAFF_HEADER},line,kosa\n1,Name required,${STAFF_ROW}`)))
      .rejects.toBeInstanceOf(CatalogueSheetError);
  });

  it("refuses the older sheet a typist filed before sizes and fits existed", async () => {
    const old = "Name,Brand,Category,Section,Barcode,Image URL,Warranty,Requires IMEI,Size,Colour";
    await expect(parseProductsFile(csvFile(`${old}\nHaojue 125,1L,2L,3L`)))
      .rejects.toBeInstanceOf(CatalogueSheetError);
  });

  it("refuses the staff sheet with a Quantity column someone added by hand", async () => {
    const headers = `${STAFF_HEADER},quantity`;
    const row = `${STAFF_ROW},6`;
    await expect(parseProductsFile(csvFile(`${headers}\n${row}`)))
      .rejects.toBeInstanceOf(CatalogueSheetError);
  });

  it("refuses a priced sheet that names what a part fits and its vertical", async () => {
    await expect(parseProductsFile(csvFile("Name,Fits,Section,Selling Price\nBoxer pads,HLX 125,vehicles,9000")))
      .rejects.toBeInstanceOf(CatalogueSheetError);
  });

  it("imports a priced list that borrows one catalogue word", async () => {
    const rows = await parseProductsFile(csvFile("Name,Fits,Unit Price,Quantity\nCase,GT 2.0,4000,7"));
    expect(rows).toEqual([{ name: "Case", quantity: "7" }]);
  });

  it("refuses a workbook, the shape an AI-filled sheet really arrives in", async () => {
    await expect(parseProductsFile(xlsxFile([STAFF_HEADER.split(","), STAFF_ROW.split(",")])))
      .rejects.toBeInstanceOf(CatalogueSheetError);
  });

  it("refuses before any row is read, so a sheet with one row and a thousand behave alike", async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => `Oil ${i},Cooking Oil,Tupeuke`).join("\n");
    await expect(parseProductsFile(csvFile(`${STAFF_HEADER}\n${rows}`)))
      .rejects.toBeInstanceOf(CatalogueSheetError);
  });
});

describe("parseProductsFile imports a shop's own file", () => {
  it("imports the template it hands out", async () => {
    const rows = await parseProductsFile(csvFile(`${MERCHANT_HEADER}\n${MERCHANT_ROW}`));
    expect(rows).toEqual([{
      name: "Sukari",
      barcode: "8901058000012",
      sku: "SK-001",
      category: "Chakula",
      unit: "pcs",
      buyingPrice: "1500",
      sellingPrice: "2000",
      quantity: "24",
    }]);
  });

  it("imports a price list that happens to keep a Brand column", async () => {
    const rows = await parseProductsFile(csvFile("Name,Brand,Unit Price,Quantity\nGT 2.0,Eveready,3500,12"));
    expect(rows).toEqual([{ name: "GT 2.0", quantity: "12" }]);
  });

  it("imports a clothing sheet with brands and sizes, because it carries prices", async () => {
    const headers = "Name,Brand,Sizes,Colours,Unit Price,Quantity";
    const rows = await parseProductsFile(csvFile(`${headers}\nKitenge XL,Kitenge,S;M;L,Blue,25000,9`));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ name: "Kitenge XL", quantity: "9" });
  });

  it("imports a bare list of names, which is how a shop opens a product before pricing it", async () => {
    const rows = await parseProductsFile(csvFile("Name,Category\nSukari,Chakula\nMaji,Chakula"));
    expect(rows.map((row) => row.name)).toEqual(["Sukari", "Maji"]);
  });

  it("imports a workbook price list the same way", async () => {
    const rows = await parseProductsFile(xlsxFile([MERCHANT_HEADER.split(","), MERCHANT_ROW.split(",")]));
    expect(rows[0]).toMatchObject({ name: "Sukari", sellingPrice: "2000" });
  });
});
