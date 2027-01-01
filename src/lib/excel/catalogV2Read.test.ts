import { describe, expect, it, vi } from "vitest";
import {
  CatalogSheetReadError, downloadRefusedCsv, gridOfTab, pickRowsTab, readCatalogV2File, refusedLinesCsv,
} from "./catalogV2Read";
import { CATALOG_V2_ROWS_TAB, CATALOG_V2_UNIVERSAL } from "./catalogTemplate";

/**
 * Reading a filled sheet back, which is the half of this feature a typist actually meets.
 *
 * The five refusals are the contract: each one is a named thing to change in the file, and each is raised
 * before a byte reaches the server. A reader that guesses — reading whichever tab is first, or filling a
 * missing column with a blank — sends a file the desk then watches refuse 150 lines for the wrong reason.
 */

/** A header in the order a typist would meet it, plus a detail column the server is asked about. */
const HEADER = [...CATALOG_V2_UNIVERSAL, "attr_storage"];
const LINE = ["Sunco 0L Bulb", "Bulbs", "Sunco", "6001234567890", "0L", "white",
  "Toyota > Hiace", "12", "12", "1 year"];
const OTHER = ["Item", "Price", "Qty"];

const csvFile = (text: string, name = "sheet.csv") =>
  new File([text], name, { type: "text/csv" });

async function kindOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    if (error instanceof CatalogSheetReadError) return error.kind;
    throw error;
  }
  return "read";
}

/** Real files, built the way Excel writes them: a count on a reference tab arrives as a number, not a string. */
async function xlsxOf(tabs: { name: string; rows: (string | number)[][] }[]): Promise<File> {
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const book = new ExcelJS.Workbook();
  for (const tab of tabs) {
    const sheet = book.addWorksheet(tab.name);
    for (const row of tab.rows) sheet.addRow(row);
  }
  const buffer = await book.xlsx.writeBuffer();
  return new File([buffer as ArrayBuffer], "katalogu.xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

describe("reading a v2 catalogue sheet", () => {
  it("keeps a CSV's own header order and its lines as written", async () => {
    const text = [HEADER, LINE, ["", "", "", "", "", "", "", "", "", ""]].map((row) => row.join(",")).join("\n");
    const grid = await readCatalogV2File(csvFile(text));

    expect(grid.headers).toEqual(HEADER);
    // The all-blank rule below the last product is the template's own formatting, not a line to file.
    expect(grid.rows).toEqual([LINE]);
  });

  it("reads a quoted cell with a comma in it as one cell", async () => {
    const row = [...LINE];
    row[0] = "Cable, 3 metre \"heavy\"";
    const grid = await readCatalogV2File(csvFile(`${HEADER.join(",")}\n${row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")}\n`));

    expect(grid.rows[0][0]).toBe('Cable, 3 metre "heavy"');
  });

  it("pads a short line to the header so every column still answers to its name", async () => {
    const grid = await readCatalogV2File(csvFile(`${HEADER.join(",")}\nBulb,Bulbs\n`));
    expect(grid.rows[0]).toEqual(["Bulb", "Bulbs", "", "", "", "", "", "", "", ""]);
  });

  it("takes the Bidhaa tab when a workbook holds the reference tabs too", async () => {
    const file = await xlsxOf([
      { name: "Maelekezo", rows: [["How to fill this sheet"], ["brand: one maker per line"]] },
      { name: CATALOG_V2_ROWS_TAB, rows: [HEADER, LINE] },
      { name: "Chapa", rows: [["chapa", "bidhaa zilizopo"], ["Sunco", 12]] },
    ]);
    const grid = await readCatalogV2File(file);

    expect(grid.tab).toBe(CATALOG_V2_ROWS_TAB);
    expect(grid.headers).toEqual(HEADER);
    expect(grid.rows).toEqual([LINE]);
  });

  it("forgives a reordered file, because column order is the file's business", async () => {
    const shuffled = [HEADER[1], HEADER[0], ...HEADER.slice(2)];
    const grid = await readCatalogV2File(csvFile([shuffled, LINE].map((row) => row.join(",")).join("\n")));
    expect(shuffled).not.toEqual(HEADER);
    expect(grid.headers).toEqual(shuffled);
  });

  it("finds a renamed rows tab by its header", () => {
    const tab = pickRowsTab([{ name: "Sheet1", matrix: [OTHER] }, { name: "work", matrix: [HEADER, LINE] }]);
    expect(tab.name).toBe("work");
  });

  it("refuses a file with no rows tab by naming the tabs it does hold", async () => {
    const file = await xlsxOf([
      { name: "Price list", rows: [OTHER, ["Bulb", 300, 4]] },
      { name: "Notes", rows: [["from the shop floor"]] },
    ]);
    const error = await readCatalogV2File(file).then(() => null, (caught: CatalogSheetReadError) => caught);

    expect(error.kind).toBe("no-rows-tab");
    expect(error.message).toContain("Price list, Notes");
  });

  it("refuses a headerless rows tab by naming the row that has to hold the columns", async () => {
    const file = await xlsxOf([{ name: CATALOG_V2_ROWS_TAB, rows: [["", "", ""], LINE] }]);
    const error = await readCatalogV2File(file).then(() => null, (caught: CatalogSheetReadError) => caught);

    expect(error.kind).toBe("no-header");
    expect(error.message).toContain("row 1");
  });

  it("refuses a v1 sheet by naming the columns this template has no place for", async () => {
    const v1 = ["name", "category", "brand", "image_url", "section"];
    const failure = await readCatalogV2File(csvFile(`${v1.join(",")}\nBulb,Bulbs,Sunco,http://x,s1\n`))
      .then(() => null, (error: CatalogSheetReadError) => error);

    expect(failure?.kind).toBe("bad-header");
    expect(failure?.message).toContain("image_url");
    expect(failure?.message).toContain("barcode");
  });

  it("refuses an empty sheet rather than sending nothing to be judged", async () => {
    expect(await kindOf(() => readCatalogV2File(csvFile(HEADER.join(",")))))
      .toBe("no-lines");
    expect(await kindOf(async () => gridOfTab({ name: CATALOG_V2_ROWS_TAB, matrix: [HEADER] })))
      .toBe("no-lines");
  });

  it("calls a file that will not open unreadable, not empty", async () => {
    const bytes = Uint8Array.from(Array.from({ length: 400 }, (_, index) => (index * 37) % 251));
    expect(await kindOf(() => readCatalogV2File(new File([bytes], "katalogu.xlsx",
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }))))
      .toBe("unreadable");
  });
});

describe("the refused lines coming back out", () => {
  /** The grid a reader hands back: blank rules already dropped, so line 2 is the first product. */
  const second = ['Kea "big" 5L', "Bulbs", "Kea, Ltd", "", "5L", "", "", "", "", ""];
  const grid = { tab: CATALOG_V2_ROWS_TAB, headers: HEADER, rows: [LINE, second, ["X", "Y"]] };

  it("repeats the file's own header, unchanged, as its first line", () => {
    const [first] = refusedLinesCsv(grid, [3]).split("\n");
    expect(first).toBe(HEADER.join(","));
    expect(first.split(",")).toHaveLength(HEADER.length);
  });

  it("carries the header even when a column name had to be quoted in the file", () => {
    const awkward = { ...grid, headers: ["name", "a,b"] };
    expect(refusedLinesCsv(awkward, []).split("\n")[0]).toBe('name,"a,b"');
  });

  it("sends only the refused lines, with the cells that need quoting quoted", () => {
    const body = refusedLinesCsv(grid, [3]).trim().split("\n");
    expect(body).toHaveLength(2);
    expect(body[1]).toContain('"Kea, Ltd"');
    expect(body[1]).toContain('"Kea ""big"" 5L"');
  });

  it("numbers the lines as the spreadsheet does, so a row 3 is the row the typist sees", () => {
    expect(refusedLinesCsv(grid, [2]).trim().split("\n")[1]).toContain(LINE[0]);
    expect(refusedLinesCsv(grid, [3]).trim().split("\n")[1]).toContain("Kea");
    expect(refusedLinesCsv(grid, [4]).trim().split("\n")[1]).toContain("X,Y");
    expect(refusedLinesCsv(grid, []).trim()).toBe(HEADER.join(","));
  });

  it("writes a CSV named for the vertical and the day, which is the one thing a desk searches for", () => {
    const clicked: string[] = [];
    const types: string[] = [];
    const anchor = { href: "", download: "", click() { clicked.push(this.download); }, remove() {} };
    vi.stubGlobal("URL", {
      createObjectURL: (blob: Blob) => { types.push(blob.type); return "blob:katalogu"; },
      revokeObjectURL: () => {},
    });
    const created = vi.spyOn(document, "createElement").mockReturnValue(anchor as unknown as HTMLElement);
    const appended = vi.spyOn(document.body, "appendChild").mockImplementation((node) => node);

    try {
      downloadRefusedCsv(grid, [3], "auto");
    } finally {
      created.mockRestore();
      appended.mockRestore();
      vi.unstubAllGlobals();
    }

    expect(types[0]).toContain("text/csv");
    expect(clicked).toHaveLength(1);
    expect(clicked[0]).toMatch(/^katalogu-kataliwa-auto-\d{4}-\d{2}-\d{2}\.csv$/);
  });
});
