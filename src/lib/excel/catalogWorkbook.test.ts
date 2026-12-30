import { describe, expect, it } from "vitest";
import {
  CATALOG_COLUMNS,
  eanCheckDigitOk,
  fillerIn,
  foldCode,
  judgeRows,
  parseCatalogFile,
  parseCsvMatrix,
  problemsCsv,
  type CatalogSheetCells,
  type SheetReason,
} from "./catalogWorkbook";
import type { CatalogWord } from "@/lib/api/domains/catalogCurator";

/**
 * The sheet is judged on a phone and filed on a server, so this file is really one question asked
 * twelve ways: does the desk refuse exactly what `import_catalog` refuses?
 *
 * The barcode answers below were read out of the server's own rule rather than written from the
 * EAN spec, including the two that surprise: the merchant workbook's example code is not a valid
 * EAN-13, and a 7-digit shop SKU passes because it is not EAN-shaped at all. A stricter or looser
 * copy here is the defect that tells a typist "clear" and then refuses the row.
 */

const WORDS = [
  { name: "Cooking Oil", nameSw: "Mafuta ya Kupikia", rows: 4 },
  { name: "Bottled Water", nameSw: "Maji", rows: 11 },
] as unknown as CatalogWord[];

function cells(over: Partial<CatalogSheetCells> = {}): CatalogSheetCells {
  return {
    name: "Maji Viczi 1litre", category: "Bottled Water", brand: "Viczi", barcode: "",
    sizes: "", colours: "", warranty: "", image_url: "", requires_imei: "", section: "food", ...over,
  };
}

function judge(rows: CatalogSheetCells[]) {
  return judgeRows(rows, { sectionKey: "food", words: WORDS });
}

function statusOf(rows: CatalogSheetCells[]) {
  return judge(rows).map((verdict) => `${verdict.status}:${verdict.reasonKey}`);
}

describe("eanCheckDigitOk", () => {
  it.each([
    ["8901058000012", false],
    ["8901058000013", false],
    ["61891041500213", true],
    ["618-9104-150021-3", true],
    ["12345678", false],
    ["1234567", true],
    ["ABC123", true],
    ["SKU-99", true],
    ["", true],
  ])("answers for %s exactly what the server answers", (code, expected) => {
    expect(eanCheckDigitOk(code)).toBe(expected);
  });

  it("accepts a code whose guard digit the typist has not mistyped", () => {
    expect(eanCheckDigitOk("4006381333931")).toBe(true);
    expect(eanCheckDigitOk("4006381333932")).toBe(false);
  });
});

describe("foldCode and fillerIn", () => {
  it("reads a pasted code as the camera would", () => {
    expect(foldCode("618-9104 150021-3")).toBe("61891041500213");
  });

  it("catches a word standing in for a blank in either list", () => {
    expect(fillerIn("20L · hakuna · 5L")).toBe("hakuna");
    expect(fillerIn("nyekundu, blue")).toBe("");
    expect(fillerIn("0")).toBe("0");
  });
});

describe("judgeRows", () => {
  it("numbers lines the way Excel shows them, header included", () => {
    const verdicts = judge([cells(), cells({ name: "Maji Viczi 500ml" })]);
    expect(verdicts.map((row) => row.line)).toEqual([2, 3]);
    expect(verdicts.every((row) => row.status === "ready")).toBe(true);
  });

  it("refuses a row with no name before it looks at anything else", () => {
    expect(statusOf([cells({ name: "  ", barcode: "9999999" })]))
      .toEqual(["refused:admin.catalogSheetErrName"]);
  });

  it("refuses a row that never says which shelf it belongs on", () => {
    expect(statusOf([cells({ category: "" })]))
      .toEqual(["refused:admin.catalogSheetErrCategoryMissing"]);
  });

  it("matches an approved word whatever case and spacing the typist used", () => {
    expect(statusOf([cells({ category: "  bottled   WATER " })])).toEqual(["ready:"]);
  });

  it("refuses a shelf word a lead never listed, and names it", () => {
    const [verdict] = judge([cells({ category: "Unga wa ngano" })]);
    expect(verdict.status).toBe("refused");
    expect(verdict.reasonKey).toBe("admin.catalogSheetErrCategoryUnknown");
    expect(verdict.detail).toBe("Unga wa ngano");
  });

  it("keeps a sheet inside the vertical it was written for", () => {
    expect(statusOf([cells({ section: "hardware" })]))
      .toEqual(["refused:admin.catalogSheetErrSection"]);
  });

  it("refuses a mistyped barcode but not a shop's own stock number", () => {
    expect(statusOf([cells({ barcode: "8901058000013" })]))
      .toEqual(["refused:admin.catalogSheetErrBarcode"]);
    expect(statusOf([cells({ barcode: "SKU-99" })])).toEqual(["ready:"]);
  });

  it("refuses a size written as a word instead of left empty", () => {
    const [verdict] = judge([cells({ sizes: "20L · hakuna" })]);
    expect(verdict.reasonKey).toBe("admin.catalogSheetErrFiller");
    expect(verdict.detail).toBe("hakuna");
  });

  it("marks the second copy of a product a repeat pointing at the first line", () => {
    const verdicts = judge([cells(), cells({ name: "maji  viczi  1litre" })]);
    expect(verdicts[1].status).toBe("repeat");
    expect(verdicts[1].reasonKey).toBe("admin.catalogSheetErrSameName");
    expect(verdicts[1].firstLine).toBe(2);
  });

  it("marks the same barcode written two ways as one box listed twice", () => {
    const verdicts = judge([
      cells({ name: "Maji A", barcode: "61891041500213" }),
      cells({ name: "Maji B", barcode: "618-9104-150021-3" }),
    ]);
    expect(verdicts[1].status).toBe("repeat");
    expect(verdicts[1].reasonKey).toBe("admin.catalogSheetErrSameBarcode");
    expect(verdicts[1].firstLine).toBe(2);
  });

  it("still judges the good rows in a sheet full of typos", () => {
    const verdicts = judge([
      cells({ name: "" }),
      cells({ category: "Vitu visivyoopo" }),
      cells({ name: "Maji Kilimanjaro 500ml", category: "Bottled Water" }),
    ]);
    expect(verdicts.filter((row) => row.status === "ready").length).toBe(1);
    expect(verdicts.filter((row) => row.status === "refused").length).toBe(2);
  });
});

describe("parseCatalogFile", () => {
  function csvFile(text: string) {
    return new File([text], "sheet.csv", { type: "text/csv" });
  }

  it("reads the header the desk wrote and keeps every column", async () => {
    const header = CATALOG_COLUMNS.map((column) => column.key).join(",");
    const parsed = await parseCatalogFile(csvFile(`${header}\nMaji Viczi,Bottled Water,Viczi,,,,,,,\n`));
    expect(parsed.rows[0].name).toBe("Maji Viczi");
    expect(parsed.rows[0].category).toBe("Bottled Water");
    expect(parsed.unknownHeaders).toEqual([]);
    expect(parsed.missingHeaders).toEqual([]);
  });

  it("refuses the whole sheet when it carries a column the catalogue has no place for", async () => {
    const parsed = await parseCatalogFile(csvFile("name,category,price\nMaji,Bottled Water,500\n"));
    expect(parsed.unknownHeaders).toEqual(["price"]);
  });

  it("recognises an underscored column however the sheet typed it", async () => {
    const parsed = await parseCatalogFile(csvFile("Name,Category,IMAGE_URL,Requires_IMEI\nMaji,Bottled Water,http://x,1\n"));
    expect(parsed.unknownHeaders).toEqual([]);
    expect(parsed.rows[0].image_url).toBe("http://x");
    expect(parsed.rows[0].requires_imei).toBe("1");
  });

  it("says which required column is absent, so the typist adds it rather than guessing", async () => {
    const parsed = await parseCatalogFile(csvFile("name,brand\nMaji,Viczi\n"));
    expect(parsed.missingHeaders).toEqual(["category"]);
  });

  it("drops a line that is blank in every column", async () => {
    const parsed = await parseCatalogFile(csvFile("name,category\n,\nMaji,Bottled Water\n"));
    expect(parsed.rows.length).toBe(1);
  });

  it("keeps a quoted comma and an escaped quote intact", async () => {
    const parsed = await parseCatalogFile(csvFile('name,category\n"Maji, 1litre ""mkubwa""",Bottled Water\n'));
    expect(parsed.rows[0].name).toBe('Maji, 1litre "mkubwa"');
  });

  it("reports an empty file as missing both required columns", async () => {
    const parsed = await parseCatalogFile(csvFile(""));
    expect(parsed.rows).toEqual([]);
    expect(parsed.missingHeaders).toEqual(["name", "category"]);
  });
});

describe("parseCsvMatrix", () => {
  it("splits on both line endings", () => {
    expect(parseCsvMatrix("a,b\r\nc,d\n")).toEqual([["a", "b"], ["c", "d"]]);
  });
});

describe("problemsCsv", () => {
  it("writes the line number and the desk's own sentence, in the typist's language", () => {
    const words: Record<SheetReason, string> = {
      "admin.catalogSheetErrName": "jina halipo",
      "admin.catalogSheetErrCategoryMissing": "kundi halipo",
      "admin.catalogSheetErrSection": "sehemu si hii",
      "admin.catalogSheetErrCategoryUnknown": "kundi halipo kwenye orodha",
      "admin.catalogSheetErrBarcode": "barcode si halali",
      "admin.catalogSheetErrFiller": "neno badala ya tupu",
      "admin.catalogSheetErrSameName": "mara mbili",
      "admin.catalogSheetErrSameBarcode": "barcode mara mbili",
      "admin.catalogSheetErrInCatalog": "iko kataloguni",
    };
    const csv = problemsCsv(judge([cells({ name: "" }), cells({ category: "Kitu" })]),
      (key) => words[key]);

    expect(csv.split("\n")[0])
      .toBe("name,category,brand,barcode,sizes,colours,warranty,image_url,requires_imei,section,line,kosa");
    expect(csv).toContain(",2,jina halipo");
    expect(csv).toContain(",3,kundi halipo kwenye orodha: Kitu");
  });
});
