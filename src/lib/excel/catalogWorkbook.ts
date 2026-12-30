/**
 * The staff desk's spreadsheet round-trip: hand a typist a sheet that can only hold the
 * shelf words a lead approved, then read their filled file back and say, line by line,
 * what will be filed and what will not.
 *
 * Every rule here is a copy of the one the server's `import_catalog` command already
 * applies, because a sheet that reads "clear" on the phone and is refused on the way in is
 * worse than no sheet at all. Two things are deliberately *not* decided here: whether a row
 * already exists in the catalogue (the clash read answers that with the server's own
 * identity rule) and the daily filing cap (only the server knows it).
 */
import { format } from "date-fns";
import type { CatalogWord } from "@/lib/api/domains/catalogCurator";

/** The header row the importer reads, in the order a typist should meet it. */
export const CATALOG_COLUMNS: ReadonlyArray<{ key: CatalogColumnKey; required: boolean }> = [
  { key: "name", required: true },
  { key: "category", required: true },
  { key: "brand", required: false },
  { key: "barcode", required: false },
  { key: "sizes", required: false },
  { key: "colours", required: false },
  { key: "warranty", required: false },
  { key: "image_url", required: false },
  { key: "requires_imei", required: false },
  { key: "section", required: false },
];

export type CatalogColumnKey =
  | "name" | "category" | "brand" | "barcode" | "sizes" | "colours"
  | "warranty" | "image_url" | "requires_imei" | "section";

/** Every sentence this module can blame a line for; the desk holds the wording for each. */
export type SheetReason =
  | "admin.catalogSheetErrName"
  | "admin.catalogSheetErrCategoryMissing"
  | "admin.catalogSheetErrSection"
  | "admin.catalogSheetErrCategoryUnknown"
  | "admin.catalogSheetErrBarcode"
  | "admin.catalogSheetErrFiller"
  | "admin.catalogSheetErrSameName"
  | "admin.catalogSheetErrSameBarcode"
  | "admin.catalogSheetErrInCatalog";
export type CatalogSheetCells = Record<CatalogColumnKey, string>;

export type SheetVerdict = {
  /** Spreadsheet line number, header included, so it matches what the typist sees in Excel. */
  line: number;
  cells: CatalogSheetCells;
  status: "ready" | "refused" | "repeat";
  reasonKey: SheetReason | "";
  /** The typed text the rule tripped on, for a reason that has to name it. */
  detail?: string;
  /** A repeat points at the line that already carries this product. */
  firstLine?: number;
};

export type ParsedSheet = {
  rows: CatalogSheetCells[];
  /** Columns the sheet carries that the catalogue has no place for. */
  unknownHeaders: string[];
  /** Required columns missing from the header row entirely. */
  missingHeaders: string[];
};

const BLANKS: CatalogSheetCells = {
  name: "", category: "", brand: "", barcode: "", sizes: "", colours: "",
  warranty: "", image_url: "", requires_imei: "", section: "",
};

/** A word written with different spacing or case is the same word — but not a different language. */
export function foldText(value: string): string {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** A barcode's separators are the typist's, not the manufacturer's. */
export function foldCode(code: string): string {
  return String(code ?? "").replace(/[\s-]+/g, "").toLowerCase();
}

/**
 * Mirror of `ean_check_digit_ok` on the server: a code that is one digit wrong does not fail
 * loudly, it sells the wrong box at the till. A code that isn't EAN-shaped is a shop's own
 * stock number and is left alone.
 */
export function eanCheckDigitOk(code: string): boolean {
  const digits = String(code ?? "").replace(/[\s-]/g, "");
  if (!/^\d+$/.test(digits) || ![8, 12, 13].includes(digits.length)) return true;
  let total = 0;
  const body = digits.slice(0, -1);
  for (let index = 0; index < body.length; index += 1) {
    const fromRight = body.length - index;
    total += Number(body[index]) * (fromRight % 2 === 1 ? 3 : 1);
  }
  return (10 - (total % 10)) % 10 === Number(digits.slice(-1));
}

/** A word standing in for "there isn't one" — which becomes a real shelf value if filed. */
const FILLER = new Set(["hakuna", "none", "null", "nil", "n/a", "na", "no", "-", "?", "0", "tupu"]);

export function fillerIn(list: string): string {
  return list
    .split(/[,;\n|·]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry && FILLER.has(foldText(entry)))
    .join(", ");
}

function headerToKey(header: string): CatalogColumnKey | null {
  const folded = foldText(header).replace(/[\s_-]/g, "");
  const found = CATALOG_COLUMNS.find((column) => column.key.replace(/[_-]/g, "") === folded);
  return found ? found.key : null;
}

function cellsFrom(header: string[], values: string[]): { cells: CatalogSheetCells; unknown: string[] } {
  const cells: CatalogSheetCells = { ...BLANKS };
  const unknown: string[] = [];
  header.forEach((title, index) => {
    if (!title.trim()) return;
    const key = headerToKey(title);
    if (!key) {
      unknown.push(title.trim());
      return;
    }
    const value = String(values[index] ?? "").trim();
    if (value) cells[key] = value;
  });
  return { cells, unknown };
}

/** RFC-4180-ish CSV, shared with the merchant workbook so both read the same file the same way. */
export function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

type CellValue = string | number | boolean | Date | null | undefined | { text?: string; result?: unknown };

function cellToString(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    if (typeof value.text === "string") return value.text;
    if (value.result !== undefined && value.result !== null) return cellToString(value.result as CellValue);
    return "";
  }
  return String(value).trim();
}

async function readXlsx(file: File): Promise<string[][]> {
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];
  const matrix: string[][] = [];
  sheet.eachRow((sheetRow) => {
    matrix.push(Array.from(
      { length: sheetRow.cellCount },
      (_, index) => cellToString(sheetRow.getCell(index + 1).value as CellValue),
    ));
  });
  return matrix;
}

/** Reads a picked file as text, for the WebViews where `File` carries neither text() nor arrayBuffer(). */
async function readText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** Reads an uploaded .csv or .xlsx into catalogue cells, keeping the sheet's own line numbers. */
export async function parseCatalogFile(file: File): Promise<ParsedSheet> {
  const isCsv = file.name.toLowerCase().endsWith(".csv") || file.type === "text/csv";
  const matrix = isCsv ? parseCsvMatrix(await readText(file)) : await readXlsx(file);
  const header = (matrix[0] ?? []).map((cell) => cell.trim());
  if (!header.length) {
    return {
      rows: [],
      unknownHeaders: [],
      missingHeaders: CATALOG_COLUMNS.filter((column) => column.required).map((column) => column.key),
    };
  }

  const rows: CatalogSheetCells[] = [];
  const unknown = new Set<string>();
  for (const values of matrix.slice(1)) {
    const { cells, unknown: perRow } = cellsFrom(header, values);
    perRow.forEach((title) => unknown.add(title));
    if (Object.values(cells).some((value) => value !== "")) rows.push(cells);
  }

  const present = new Set(header.map(foldText).filter(Boolean));
  const missingHeaders = CATALOG_COLUMNS
    .filter((column) => column.required && !present.has(column.key))
    .map((column) => column.key);

  return { rows, unknownHeaders: [...unknown], missingHeaders };
}

/**
 * Judge a whole sheet against the vertical it was written for.
 *
 * The order is the server's: a row with no name is refused before its barcode is looked at,
 * so the typist fixes the biggest thing first. `sectionKey` wins over the sheet's own column —
 * the desk already knows which vertical is open, and a stray column must not file a food
 * product into hardware.
 */
export function judgeRows(rows: CatalogSheetCells[], input: {
  sectionKey: string;
  words: CatalogWord[];
}): SheetVerdict[] {
  const allowed = new Map(input.words.map((word) => [foldText(word.name), word.name]));
  const seenNames = new Map<string, number>();
  const seenCodes = new Map<string, number>();
  const verdicts: SheetVerdict[] = [];

  rows.forEach((cells, index) => {
    // Header is line 1, so the number matches the row the typist is looking at in Excel.
    const line = index + 2;
    const name = cells.name.trim().replace(/\s+/g, " ");
    const typedSection = foldText(cells.section);

    if (!name) {
      verdicts.push({ line, cells, status: "refused", reasonKey: "admin.catalogSheetErrName" });
      return;
    }
    if (!cells.category.trim()) {
      verdicts.push({ line, cells, status: "refused", reasonKey: "admin.catalogSheetErrCategoryMissing" });
      return;
    }
    if (typedSection && typedSection !== foldText(input.sectionKey)) {
      verdicts.push({
        line, cells, status: "refused", reasonKey: "admin.catalogSheetErrSection", detail: cells.section.trim(),
      });
      return;
    }
    const approved = allowed.get(foldText(cells.category));
    if (!approved) {
      verdicts.push({
        line, cells, status: "refused", reasonKey: "admin.catalogSheetErrCategoryUnknown", detail: cells.category.trim(),
      });
      return;
    }
    if (cells.barcode && !eanCheckDigitOk(cells.barcode)) {
      verdicts.push({
        line, cells, status: "refused", reasonKey: "admin.catalogSheetErrBarcode", detail: cells.barcode.trim(),
      });
      return;
    }
    const filler = fillerIn(`${cells.sizes} ${cells.colours}`);
    if (filler) {
      verdicts.push({
        line, cells, status: "refused", reasonKey: "admin.catalogSheetErrFiller", detail: filler,
      });
      return;
    }

    const identity = [foldText(cells.brand), foldText(name)].filter(Boolean).join(" ").split(" ").sort().join(" ");
    const namedOn = seenNames.get(identity);
    if (namedOn) {
      verdicts.push({
        line, cells, status: "repeat", reasonKey: "admin.catalogSheetErrSameName", firstLine: namedOn,
      });
      return;
    }
    const code = foldCode(cells.barcode);
    const codedOn = code ? seenCodes.get(code) : undefined;
    if (codedOn) {
      verdicts.push({
        line, cells, status: "repeat", reasonKey: "admin.catalogSheetErrSameBarcode", firstLine: codedOn,
      });
      return;
    }

    seenNames.set(identity, line);
    if (code) seenCodes.set(code, line);
    verdicts.push({ line, cells, status: "ready", reasonKey: "" });
  });

  return verdicts;
}

function quote(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The refused and repeated lines, written back out so a typist can fix them in the same file. */
export function problemsCsv(verdicts: SheetVerdict[], t: (key: SheetReason) => string): string {
  const troubled = verdicts.filter((verdict) => verdict.status !== "ready");
  const head = [...CATALOG_COLUMNS.map((column) => column.key), "line", "kosa"];
  const lines = [head.join(",")];
  for (const verdict of troubled) {
    const reason = (verdict.reasonKey ? t(verdict.reasonKey) : "")
      + (verdict.detail ? `: ${verdict.detail}` : "")
      + (verdict.firstLine ? ` (${verdict.firstLine})` : "");
    lines.push([...CATALOG_COLUMNS.map((column) => quote(verdict.cells[column.key] ?? "")),
      String(verdict.line), quote(reason)].join(","));
  }
  return lines.join("\n");
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function downloadProblemsCsv(verdicts: SheetVerdict[], sectionKey: string,
  t: (key: SheetReason) => string): void {
  saveBlob(new Blob([problemsCsv(verdicts, t)], { type: "text/csv;charset=utf-8" }),
    `katalogu-makosa-${sectionKey}-${format(new Date(), "yyyy-MM-dd")}.csv`);
}

/**
 * The sheet a typist fills in: one tab carrying only the header row, one tab listing the shelf
 * words this vertical actually accepts. No example product is written into the rows tab, because
 * a row nobody deleted files a product that does not exist — the shape is taught on screen.
 */
export async function downloadCatalogSheet(input: {
  sectionKey: string;
  sectionLabel: string;
  words: CatalogWord[];
}): Promise<void> {
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const workbook = new ExcelJS.Workbook();

  const sheet = workbook.addWorksheet("Bidhaa");
  sheet.addRow([...CATALOG_COLUMNS.map((column) => column.key)]);
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.columns.forEach((column) => { column.width = 20; });

  const wordsSheet = workbook.addWorksheet("Makundi");
  wordsSheet.addRow(["category", "Jina la kundi (Kiswahili)", "bidhaa zilizopo"]);
  wordsSheet.getRow(1).font = { bold: true };
  for (const word of input.words) {
    wordsSheet.addRow([word.name, word.nameSw || "", word.rows]);
  }
  wordsSheet.columns.forEach((column) => { column.width = 26; });

  const buffer = await workbook.xlsx.writeBuffer();
  saveBlob(
    new Blob([buffer as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `katalogu-${input.sectionKey}-${format(new Date(), "yyyy-MM-dd")}.xlsx`,
  );
}
