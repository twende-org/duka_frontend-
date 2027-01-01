/**
 * Reading a filled v2 sheet back into the grid the server judges.
 *
 * The desk sends `headers` and the cells as plain strings, so this module's whole job is to produce those
 * two honestly: find the rows tab, keep the header row's own spelling, and refuse a file that is not this
 * sheet by naming what is missing rather than by throwing a stack trace at a typist.
 *
 * **It reads the `Bidhaa` tab, not whichever tab happens to be first.** A v1 sheet still in circulation has
 * `image_url` and `section` in its header, and a price list dumped out of an ERP has a title block above its
 * own column names. Reading `worksheets[0]` would hand the server one of those and let it refuse 150 lines
 * for the wrong reason. Selection is by name, then by content: a workbook that left Google Sheets with the
 * rows tab renamed to `Sheet1` is still the same rows tab, because a v2 header *is* the rows tab.
 *
 * The reference tabs are never read — `Makundi`, `Chapa`, `Inalingana`, `Maelekezo` and `template_info` are
 * the file's paperwork. A typist who deletes them, or who pastes values into a blank workbook of their own,
 * brings the same catalogue question back to the same door.
 *
 * Nothing here decides what a line means. Column order, unknown `attr_` keys, a brand nobody filed: the
 * server answers those, from the vocabulary it holds, which is why `MAX_SHEET_ROWS` and the cell ceiling are
 * not repeated here — a client-side copy of a limit is a limit that can be walked past.
 */
import { format } from "date-fns";
import { CATALOG_V2_ROWS_TAB, catalogV2HeaderProblem, foldCatalogHeader, isCatalogV2Header }
  from "./catalogTemplate";
import { parseCsvMatrix } from "./catalogWorkbook";

/** One tab of the workbook, flattened to text before anything is judged. */
export type SheetTab = { name: string; matrix: string[][] };

/** The grid a preview request sends: the file's own header, then its lines in the file's own order. */
export type SheetGrid = { tab: string; headers: string[]; rows: string[][] };

/** Which refusal a file met, so a test can name it and the desk never has to guess a sentence. */
export type SheetReadFailure = "unreadable" | "no-rows-tab" | "no-header" | "bad-header" | "no-lines";

/** A file the desk will not send. Every message names the thing to change in the file itself. */
export class CatalogSheetReadError extends Error {
  readonly kind: SheetReadFailure;

  constructor(kind: SheetReadFailure, message: string) {
    super(message);
    this.name = "CatalogSheetReadError";
    this.kind = kind;
  }
}

/** ExcelJS arrives untyped through the bundle, so a sheet is addressed by the parts this reader touches. */
type ReadCell = { value: unknown };
type ReadRow = { cellCount: number; getCell(index: number): ReadCell };
type ReadSheet = { name: string; eachRow(handler: (row: ReadRow) => void): void };
type ReadWorkbook = { worksheets: ReadSheet[] };

/**
 * One cell as the typist wrote it.
 *
 * A date becomes the day, not a millisecond stamp: Excel stores 12/2027 as a serial number and a grid of
 * numbers would be filed as one. A formula keeps its answer, because `=A2&" Litre"` says what the cell says.
 */
function cellToString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const held = value as { text?: unknown; result?: unknown };
    if (typeof held.text === "string") return held.text.trim();
    if (held.result !== undefined && held.result !== null) return cellToString(held.result);
    return "";
  }
  return String(value).trim();
}

function rowsOfSheet(sheet: ReadSheet): string[][] {
  const matrix: string[][] = [];
  sheet.eachRow((row) => {
    matrix.push(Array.from({ length: row.cellCount },
      (_, index) => cellToString(row.getCell(index + 1).value)));
  });
  return matrix;
}

/** Reads a picked file as text, for the WebViews where `File` carries neither `text()` nor a buffer. */
async function readText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

async function readBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

async function tabsOfXlsx(file: File): Promise<SheetTab[]> {
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  // ExcelJS is untyped through the bundle, so the book is held as `any` while it is loaded and addressed by
  // shape once it is not — the loader lives on `book.xlsx`, which the shape deliberately does not describe.
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await readBuffer(file));
  const workbook = book as unknown as ReadWorkbook;
  return workbook.worksheets.map((sheet) => ({ name: sheet.name, matrix: rowsOfSheet(sheet) }));
}

/**
 * The tab whose lines are the sheet, named or recognised.
 *
 * Content is the fallback rather than the rule because a name is what a typist was given: when *both* fail,
 * the refusal says which tabs the file does hold, which is the difference between "save it again from the
 * download" and an hour hunting for a tab that was never there.
 */
export function pickRowsTab(tabs: SheetTab[], wanted = CATALOG_V2_ROWS_TAB): SheetTab {
  const named = (tabs ?? []).find((tab) => foldCatalogHeader(tab.name) === foldCatalogHeader(wanted));
  if (named) return named;
  const recognised = (tabs ?? []).find((tab) => isCatalogV2Header(tab.matrix[0] ?? []));
  if (recognised) return recognised;
  const held = (tabs ?? []).map((tab) => tab.name).filter(Boolean).join(", ");
  throw new CatalogSheetReadError("no-rows-tab", held
    ? `this file has no "${wanted}" tab and no tab whose header is a catalogue sheet — it has: ${held}`
    : `this file has no "${wanted}" tab and nothing in it to read`);
}

/**
 * One tab's matrix into the grid the server judges: header as written, lines as written.
 *
 * Blank lines are dropped rather than counted, because a ruled sheet always has a hundred of them below the
 * last product — the v2 template itself rules 150 rows. Everything else survives untouched, including a line
 * whose only content is a brand, so the server gets to decide that it is a refusal.
 */
export function gridOfTab(tab: SheetTab): SheetGrid {
  const headers = (tab.matrix[0] ?? []).map((cell) => String(cell ?? "").trim());
  if (!headers.some((header) => header)) {
    throw new CatalogSheetReadError("no-header",
      `the "${tab.name}" tab has no header row — row 1 has to name the columns`);
  }
  const problem = catalogV2HeaderProblem(headers);
  if (problem.missing.length || problem.unknown.length || problem.duplicated.length) {
    const parts = [
      problem.missing.length ? `missing column(s): ${problem.missing.join(", ")}` : "",
      problem.unknown.length ? `column(s) this template has no place for: ${problem.unknown.join(", ")}` : "",
      problem.duplicated.length ? `column(s) written twice: ${problem.duplicated.join(", ")}` : "",
    ].filter(Boolean);
    throw new CatalogSheetReadError("bad-header",
      `"${tab.name}" is not a v2 catalogue sheet — ${parts.join("; ")}. `
      + "Download the sheet again and copy the rows across.");
  }
  const rows = (tab.matrix.slice(1) ?? [])
    .filter((line) => (line ?? []).some((cell) => String(cell ?? "").trim()))
    .map((line) => headers.map((_header, index) => String(line?.[index] ?? "").trim()));
  if (!rows.length) {
    throw new CatalogSheetReadError("no-lines",
      `the "${tab.name}" tab has no products below its header — nothing to send`);
  }
  return { tab: tab.name, headers, rows };
}

/**
 * A picked `.csv` or `.xlsx` as the grid a preview needs.
 *
 * A CSV is the rows tab on its own — a sheet that went through an ERP export or a phone app usually arrives as
 * one, with the reference tabs already gone — so only a workbook has a tab to find. The extension decides the
 * reader, and a file whose bytes ExcelJS cannot parse is reported as unreadable rather than as an empty sheet,
 * because "the file did not open" and "the file has no rows" tell a typist to do two different things.
 */
export async function readCatalogV2File(file: File): Promise<SheetGrid> {
  const isCsv = file.name.toLowerCase().endsWith(".csv") || file.type === "text/csv";
  try {
    if (isCsv) {
      // A CSV has no tabs to choose between: its one sheet is the rows tab, whatever the file is named.
      // Judging it by name instead would blame a typist for the missing `Bidhaa` tab of a file format that
      // never has tabs, and hide the one answer they need — which columns their header row is missing.
      return gridOfTab({ name: file.name, matrix: parseCsvMatrix(await readText(file)) });
    }
    return gridOfTab(pickRowsTab(await tabsOfXlsx(file)));
  } catch (error) {
    if (error instanceof CatalogSheetReadError) throw error;
    throw new CatalogSheetReadError("unreadable",
      `"${file.name}" did not open as a spreadsheet — save it again from Excel or Google Sheets as `
      + ".xlsx, or as .csv from the Bidhaa tab");
  }
}

/** Quote one cell the way the template's own reader expects: commas and newlines only when they must be. */
function quoteCell(value: string): string {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * A file's refused lines back out, under the header the file came in with.
 *
 * No reason column: rule 21's export has to be a sheet the desk accepts again, and an extra header is a
 * column this template has no place for. The reasons stay on the screen that produced them, and the line
 * numbers travel in the order the file had.
 */
export function refusedLinesCsv(grid: SheetGrid, lines: number[]): string {
  const wanted = new Set(lines);
  const body = grid.rows
    .map((row, index) => ({ row, line: index + 2 }))
    .filter((entry) => wanted.has(entry.line))
    .map((entry) => entry.row.map(quoteCell).join(","));
  return [grid.headers.map(quoteCell).join(","), ...body].join("\n") + "\n";
}

/** Excel writes a file the way it saved one; the desk writes one the way it reads them back. */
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

/**
 * Hand the refused lines back as a sheet the desk can re-check on its own.
 *
 * Named after the file it came out of rather than the vertical, because a typist who fixes four lines wants
 * the four they were holding — not the whole 150-row download again.
 */
export function downloadRefusedCsv(grid: SheetGrid, lines: number[], sectionKey: string): void {
  const csv = refusedLinesCsv(grid, lines);
  saveBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }),
    `katalogu-kataliwa-${sectionKey}-${format(new Date(), "yyyy-MM-dd")}.csv`);
}
