/**
 * The Excel round-trip for product stock: export the catalogue to a
 * spreadsheet the merchant can edit offline, then read the edited file back
 * into plain rows for POST /api/v1/products/bulk_import/.
 *
 * exceljs is loaded lazily through its dist UMD bundle (the package main
 * pulls node built-ins that Vite cannot serve to browsers).
 */
import { format } from "date-fns";

export const PRODUCT_COLUMNS = [
  { key: "name", header: "Name" },
  { key: "barcode", header: "Barcode" },
  { key: "sku", header: "SKU" },
  { key: "category", header: "Category" },
  { key: "unit", header: "Unit" },
  { key: "buyingPrice", header: "Buying Price" },
  { key: "sellingPrice", header: "Selling Price" },
  { key: "quantity", header: "Quantity" },
] as const;

export type ProductColumnKey = (typeof PRODUCT_COLUMNS)[number]["key"];

const HEADERS = PRODUCT_COLUMNS.map((c) => c.header);

export type ProductImportRow = Partial<Record<ProductColumnKey, string>>;

export interface ProductExportRow {
  name: string;
  barcode?: string | null;
  sku?: string | null;
  category?: string | null;
  unit?: string | null;
  buyingPrice?: number | null;
  sellingPrice?: number | null;
  quantity?: number | null;
}

/** The example row shown in the import dialog's template preview and written into the download. */
export const TEMPLATE_EXAMPLE_ROW: ProductExportRow = {
  name: "Sukari",
  barcode: "8901058000012",
  sku: "SK-001",
  category: "Chakula",
  unit: "pcs",
  buyingPrice: 1500,
  sellingPrice: 2000,
  quantity: 24,
};

type CellValue = string | number | boolean | Date | null | undefined | { text?: string; result?: unknown };

function cellToString(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (typeof value.text === "string") return value.text;
    if (value.result !== undefined && value.result !== null) return cellToString(value.result as CellValue);
    return "";
  }
  return String(value).trim();
}

function headerToKey(header: string): ProductColumnKey | null {
  const normalized = header.trim().toLowerCase().replace(/[\s_-]/g, "");
  const found = PRODUCT_COLUMNS.find((c) => c.header.toLowerCase().replace(/\s/g, "") === normalized || c.key.toLowerCase() === normalized);
  return found ? found.key : null;
}

/** RFC-4180-ish CSV: quoted fields, escaped quotes, CRLF or LF line breaks. */
export function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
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
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/** Matrix (row 1 = headers) to keyed rows; rows without a name are kept so the backend can report them. */
export function matrixToImportRows(matrix: string[][]): ProductImportRow[] {
  if (matrix.length === 0) return [];
  const keys = matrix[0].map((cell) => headerToKey(cell));
  return matrix.slice(1).map((cells) => {
    const row: ProductImportRow = {};
    keys.forEach((key, index) => {
      if (!key) return;
      const value = (cells[index] ?? "").trim();
      if (value !== "") row[key] = value;
    });
    return row;
  });
}

/**
 * Words no shop would put on its own price list: what a part fits, which vertical it belongs to, the
 * months of warranty as a number, and whether a handset needs its IMEI. Two of these is a catalogue
 * sheet however the file was edited afterwards.
 */
const STRONG_CATALOGUE_HEADERS = ["fits", "section", "warrantymonths", "requiresimei"];

/** Words a catalogue sheet carries that a shop might keep for itself, so they need the price check. */
const WEAK_CATALOGUE_HEADERS = ["brand", "sizes", "colours", "warranty", "imageurl"];

/** Words that say the file carries stock or money, which a catalogue identity sheet never does. */
const STOCK_HEADERS = ["price", "quantity", "qty", "stock", "cost"];

/**
 * A catalogue sheet and a shop's price list are read by the same fold-and-drop rule, so a catalogue
 * file uploaded here still yields its name, barcode and category columns and the import creates those
 * as shop products priced zero, minting categories around them. That is a typist's work file turned
 * into a shelf of free goods.
 *
 * Two tiers, because the words differ in who could own them. Two of the fits-vertical-IMEI-months
 * columns is a catalogue sheet even with a hand-added Quantity column beside it. Brand, sizes,
 * colours and a warranty line belong to both worlds, so those only refuse a file that carries no
 * money or stock at all — which is how a clothing duka's priced list of brands and sizes keeps
 * importing.
 */
export class CatalogueSheetError extends Error {
  constructor() {
    super("This is the staff catalogue sheet, not a shop price list");
    this.name = "CatalogueSheetError";
  }
}

/** The same fold headerToKey uses, so "Warranty Months" and "warranty_months" are one word. */
function foldHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[\s_-]/g, "");
}

export function isCatalogueSheetHeader(headers: string[]): boolean {
  const folded = headers.map(foldHeader);
  const strong = folded.filter((header) => STRONG_CATALOGUE_HEADERS.includes(header)).length;
  if (strong >= 2) return true;
  const weak = folded.filter((header) => WEAK_CATALOGUE_HEADERS.includes(header)).length;
  const stock = folded.some((header) => STOCK_HEADERS.some((word) => header.includes(word)));
  return !stock && strong + weak >= 2;
}

/** Refuses before the rows are mapped, so a rejected sheet can never reach the preview or the API. */
function refuseCatalogueSheet(matrix: string[][]) {
  if (matrix.length > 0 && isCatalogueSheetHeader(matrix[0])) throw new CatalogueSheetError();
}

/** Parses an uploaded .xlsx or .csv file into rows the bulk-import API accepts. */
export async function parseProductsFile(file: File): Promise<ProductImportRow[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || file.type === "text/csv") {
    const matrix = parseCsvText(await file.text());
    refuseCatalogueSheet(matrix);
    return matrixToImportRows(matrix);
  }
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];
  const matrix: string[][] = [];
  sheet.eachRow((row) => {
    matrix.push(
      Array.from({ length: Math.max(row.cellCount, HEADERS.length) }, (_, i) =>
        cellToString(row.getCell(i + 1).value as CellValue)
      )
    );
  });
  refuseCatalogueSheet(matrix);
  return matrixToImportRows(matrix);
}

async function buildWorkbook(rows: ProductExportRow[]): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Products");
  sheet.addRow(HEADERS);
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  for (const row of rows) {
    sheet.addRow([
      row.name || "",
      row.barcode || "",
      row.sku || "",
      row.category || "",
      row.unit || "",
      row.buyingPrice ?? "",
      row.sellingPrice ?? "",
      row.quantity ?? "",
    ]);
  }
  sheet.columns.forEach((column) => {
    column.width = 18;
  });
  const buffer = await workbook.xlsx.writeBuffer();
  return buffer as unknown as ArrayBuffer;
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

export async function downloadProductsWorkbook(rows: ProductExportRow[]): Promise<void> {
  const data = await buildWorkbook(rows);
  saveBlob(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `products-${format(new Date(), "yyyy-MM-dd")}.xlsx`);
}

/** Blank import sheet: headers plus one filled example the merchant can overwrite. */
export async function downloadProductsTemplate(): Promise<void> {
  await downloadProductsWorkbook([
    { name: "Sukari", barcode: "8901058000012", sku: "SK-001", category: "Chakula", unit: "pcs", buyingPrice: 1500, sellingPrice: 2000, quantity: 24 },
  ]);
}
