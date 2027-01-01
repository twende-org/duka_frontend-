/**
 * The v2 sheet a typist fills in for one vertical, built from the vocabulary the server serves.
 *
 * This is a separate module from `catalogWorkbook.ts` on purpose. That one still hands out the twelve
 * columns the importer has always read, with `image_url`, `requires_imei` and `section` in the header, and
 * it is mid-flight in another slice's working copy; a typist's sheet cannot change shape while a dialog is
 * being built against it. v2 drops those three columns, gives every shelf's own detail its own `attr_*`
 * column, and caps the sheet at the day's filing budget instead of an arbitrary 400 rows.
 *
 * Nothing here decides what a row means. The columns come from `fields_of()` as served per word, so a lead
 * renaming a shelf's detail changes the next download without a deploy, and the file's other tabs are
 * reference only — the upload reads the rows tab and nothing else, which is why a sheet that has been
 * through Google Sheets, an AI tool or a CSV round trip is still the same sheet to the desk.
 */
import { format } from "date-fns";
import type { CatalogFitment, CatalogMaker, CatalogWord } from "@/lib/api/domains/catalogCurator";

/** The columns every vertical's sheet carries, in the order a typist should meet them. */
export const CATALOG_V2_UNIVERSAL = [
  "name", "category", "brand", "barcode", "sizes", "colours", "fits", "warranty", "warranty_months",
] as const;

export type CatalogV2Universal = (typeof CATALOG_V2_UNIVERSAL)[number];

/**
 * How many of a vertical's own details get a column.
 *
 * Thirty-two is not a round number: it is the count the widest vertical actually needs. Electronics has 37
 * detail keys, five of which are concepts the sheet already holds, so its block fits without cutting
 * anything. A vertical that outgrows the cap lists what was cut on the `Maelekezo` tab rather than losing
 * it silently.
 */
export const CATALOG_V2_ATTR_CAP = 32;

/** One ruled row per filing budget: `CURATOR_DAILY_WRITE_CAP` on the server is 150 writes a day. */
export const CATALOG_V2_DATA_ROWS = 150;

export const CATALOG_V2_ROWS_TAB = "Bidhaa";

/**
 * A detail key the sheet already asks for in another column.
 *
 * The fold is by meaning, not by name: `capacity`, `volume` and `pack_size` all describe the quantity a
 * customer holds in their hand, which is the thing a shop stocks as a variant — so they are `sizes` chips
 * and never a second column asking the same question twice.
 */
const GLOBAL_FOLD: Record<string, CatalogV2Universal> = {
  size: "sizes", sizes: "sizes", volume: "sizes", weight: "sizes", capacity: "sizes", pack_size: "sizes",
  colour: "colours", color: "colours",
  fits: "fits", fitment: "fits",
};

/** Where a key means the variant axis in one vertical and a plain spec in another, the vertical decides. */
const SECTION_FOLD: Record<string, Record<string, CatalogV2Universal>> = {
  electronics: { storage: "sizes", screen_size: "sizes", compatibility: "fits" },
};

const foldedInto = (sectionKey: string, key: string): CatalogV2Universal | "" =>
  SECTION_FOLD[sectionKey]?.[key] ?? GLOBAL_FOLD[key] ?? "";

/** What each universal column holds, and the copy the `Maelekezo` tab writes beside it. */
const UNIVERSAL_MEANING: Record<CatalogV2Universal, { en: string; values: string }> = {
  name: {
    en: "The product as a customer reads it. A phone, television, laptop or tablet keeps its model; "
      + "anything else stays generic and does not repeat the brand.",
    values: "free text",
  },
  category: { en: "The shelf word, exactly one, as spelled on the Makundi tab.", values: "Makundi tab" },
  brand: { en: "The maker, as filed on the Chapa tab.", values: "Chapa tab, or blank" },
  barcode: {
    en: "Digits read off the item or its box. Never inferred, never completed, never guessed.",
    values: "EAN-8/12/13 digits, or blank",
  },
  sizes: {
    en: "The variants a shop can stock, one per entry. Free chips: nothing lists sizes, so type what the "
      + "box says. A model that a vehicle has belongs in fits, not here.",
    values: "several in one cell, split by ; (e.g. 5L;20L)",
  },
  colours: { en: "The colours this product comes in, one per entry. Free chips, same as sizes.",
    values: "several in one cell, split by ; (e.g. Blue;Black)" },
  fits: {
    en: "What it fits, as a full path from the root. Leave blank when nothing is fitted — a phone, a "
      + "bottle or a shirt fits nothing.",
    values: "paths split by ; (e.g. Bajaj > Boxer > BM150)",
  },
  warranty: {
    en: "The promise written on the card or box, copied from it. Never a guessed year.",
    values: "free text, or blank",
  },
  warranty_months: {
    en: "The same promise counted in whole months, so a shelf can be read as \u201cat least 12\u201d. "
      + "\u201c1 year\u201d cannot answer that.",
    values: "whole number 0 to 1200, or blank",
  },
};

/**
 * The instructions that ride inside the file, so a typist pastes them to an AI beside the sheet instead of
 * retyping the rules and getting them wrong.
 *
 * Pinned word for word in the tests: this text is the whole contract with an AI that has never seen the
 * desk, and a rule quietly rephrased is a rule a model reads differently.
 */
export const CATALOG_V2_PROMPT_LINES: ReadonlyArray<string> = [
  "Filling one sheet of the Twende Duka master catalogue. The vertical is already chosen and cannot",
  "change. Work in the Bidhaa tab only, from row 2, and do not go past row 151.",
  "",
  "1. Never change the header row: do not add, remove, rename or colour a column. Reordering is allowed",
  "   but pointless, because the desk maps the file by column name.",
  "2. Never write a price, a stock count or a photo link. Never write a new brand, fitment or shelf word:",
  "   those three are the only controlled words on this sheet, and a lead files them.",
  "3. sizes and colours are free chips. Type what the box says, several in one cell separated by ; only,",
  "   never by a comma. Nothing lists them, so a spelling nobody used before is allowed.",
  "4. name = the product as a customer reads it. A phone, a television, a laptop or a tablet keeps its",
  "   model: \u201cGalaxy A15\u201d, \u201cHisense 55A6K\u201d. Anything else stays generic and does not repeat the",
  "   brand: \u201cBrake Shoe Set, Front\u201d, not \u201cBrake shoe Set Bajaj Boxer\u201d.",
  "5. category = exactly one word from the Makundi tab, spelled as it appears there.",
  "6. brand = a maker from the Chapa tab, or blank. Blank costs nothing.",
  "7. fits = a full path from the root, > between levels, one entry per ; item: \u201cBajaj > Boxer > BM150\u201d.",
  "   Never put a model word in sizes; if it is a thing a vehicle has, it belongs in fits.",
  "8. barcode = digits read off the item or its box, never inferred, never completed, never a plausible",
  "   number. If you cannot read it, leave it blank.",
  "9. warranty and warranty_months are copied from the card or the box, or both left blank. Do not invent",
  "   a period because similar products carry one.",
  "10. attr_ columns take one value each and mean what the list at the bottom of this tab says. A column",
  "    that lists allowed values must use one of them exactly, or stay blank.",
  "11. Blank beats a guess. A blank cell costs nothing; an invented one has to be found and deleted, and",
  "    it can file a product that does not exist.",
  "12. Fill at most 150 rows, and do not write a row you are not sure belongs in this vertical.",
  "",
  "WHEN A WORD IS MISSING: finish the row with that cell blank, then list what you needed under this",
  "table, one per line \u2014 \u201cmissing brand: Tupeuke\u201d, \u201cmissing shelf word: Phone Holders\u201d. Read the list",
  "back to the operator, who sends it to a catalogue lead. A catalogue lead files words; an AI never does.",
];

/** Fold a header the way the desk reads one: case, spacing, underscores and dashes are typing habits. */
export function foldCatalogHeader(header: string): string {
  return String(header ?? "").trim().toLowerCase().replace(/[\s_\-]+/g, "");
}

/** Why a header row is not a v2 catalogue sheet. An empty record means it is. */
export type CatalogV2HeaderProblem = {
  /** Universal columns the file does not ask for at all. */
  missing: string[];
  /** Headers naming the same column twice, which is a typist's inserted copy. */
  duplicated: string[];
  /** Headers the sheet has no place for, `image_url` and `section` among them. */
  unknown: string[];
};

/**
 * Judge a header row as a set, never as a sequence.
 *
 * The file is handed to an AI and opened in Google Sheets before it comes back, both of which reorder
 * columns freely, so the only honest question is which columns are present. Order belongs to the sheet the
 * desk writes, not to the one it reads. An `attr_` column is accepted on shape alone: whether the key is
 * one this vertical files is a question the server answers against the vocabulary, and a sheet judged
 * offline would refuse a row the day a lead renames a detail.
 */
export function catalogV2HeaderProblem(headers: string[]): CatalogV2HeaderProblem {
  const universals = new Set<string>(CATALOG_V2_UNIVERSAL.map(foldCatalogHeader));
  const seen = new Map<string, number>();
  const missing: string[] = [];
  const duplicated: string[] = [];
  const unknown: string[] = [];
  for (const raw of headers ?? []) {
    const header = String(raw ?? "").trim();
    if (!header) continue;
    const folded = foldCatalogHeader(header);
    const times = (seen.get(folded) ?? 0) + 1;
    seen.set(folded, times);
    if (times > 1) {
      if (!duplicated.includes(header)) duplicated.push(header);
    } else if (!universals.has(folded) && !folded.startsWith("attr")) {
      unknown.push(header);
    }
  }
  for (const column of CATALOG_V2_UNIVERSAL) {
    if (!seen.has(foldCatalogHeader(column))) missing.push(column);
  }
  return { missing, duplicated, unknown };
}

/** True when a header row is a v2 catalogue sheet, whatever order its columns are in. */
export function isCatalogV2Header(headers: string[]): boolean {
  const problem = catalogV2HeaderProblem(headers);
  return !problem.missing.length && !problem.duplicated.length && !problem.unknown.length;
}

/** One column of the sheet, with everything the `Maelekezo` tab has to say about it. */
export type CatalogV2Column = {
  header: string;
  kind: "universal" | "attr";
  /** The universal column name, or the served detail key behind an `attr_` column. */
  key: string;
  en: string;
  values: string;
  required: boolean;
  /** The words a served `choice` offers, empty for everything else. */
  options: string[];
};

/** A served detail key with no column because the sheet already asks for it elsewhere. */
export type CatalogV2Fold = { key: string; into: CatalogV2Universal };

export type CatalogV2Plan = {
  sectionKey: string;
  columns: CatalogV2Column[];
  /** The `attr_*` headers, in the order the sheet writes them. */
  attrKeys: string[];
  /** Detail keys left out because the cap was reached, ranked worst first. */
  cut: string[];
  folded: CatalogV2Fold[];
  /** Changes whenever the column set changes, so a half-filled sheet's drift is visible. */
  vocabularyHash: string;
};

function hashOf(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(36);
}

function describeValues(field: { type?: string; unit?: string; options?: string[] }): string {
  if (field.options?.length) return field.options.join(" / ");
  switch (field.type) {
    case "number": return "a number";
    case "measure": return `a value with its unit${field.unit ? `, e.g. 5 ${field.unit}` : ""}`;
    case "unit": return "one measure word, spelled as the till lists it";
    case "yesno": return "yes / no";
    case "date": return "a month or a date, e.g. 12/2027";
    default: return "free text";
  }
}

/**
 * The columns one vertical's served vocabulary produces, ranked so the left-hand side of the sheet is the
 * part a typist fills most.
 *
 * Ranking is required, then the vertical's own default list, then how many shelves ask for it, then the
 * key — because a cap should only ever cost the questions one shelf asks. A required detail is never cut:
 * the desk would otherwise be left holding an empty box nobody was asked to fill.
 */
export function catalogV2Plan(sectionKey: string, words: CatalogWord[]): CatalogV2Plan {
  const coverage = new Map<string, number>();
  const requiredKeys = new Set<string>();
  const defaultKeys = new Set<string>();
  const richest = new Map<string, CatalogWord["fields"][number]>();
  const folded: CatalogV2Fold[] = [];

  for (const word of words ?? []) {
    for (const field of word.fields ?? []) {
      const key = String(field.key ?? "").trim();
      if (!key) continue;
      coverage.set(key, (coverage.get(key) ?? 0) + 1);
      if (field.required) requiredKeys.add(key);
      if (!word.ownFields) defaultKeys.add(key);
      const held = richest.get(key);
      if (!held || (field.options?.length ?? 0) > (held.options?.length ?? 0)) richest.set(key, field);
      const into = foldedInto(sectionKey, key);
      if (into && !folded.some((entry) => entry.key === key)) folded.push({ key, into });
    }
  }

  const ranked = [...coverage.keys()]
    .filter((key) => !foldedInto(sectionKey, key))
    .sort((a, b) =>
      (requiredKeys.has(b) ? 1 : 0) - (requiredKeys.has(a) ? 1 : 0)
      || (defaultKeys.has(b) ? 1 : 0) - (defaultKeys.has(a) ? 1 : 0)
      || (coverage.get(b) ?? 0) - (coverage.get(a) ?? 0)
      || a.localeCompare(b));
  const kept = ranked.slice(0, CATALOG_V2_ATTR_CAP);

  const columns: CatalogV2Column[] = CATALOG_V2_UNIVERSAL.map((key) => ({
    header: key,
    kind: "universal" as const,
    key,
    en: UNIVERSAL_MEANING[key].en,
    values: UNIVERSAL_MEANING[key].values,
    required: key === "name" || key === "category",
    options: [],
  }));
  for (const key of kept) {
    const field = richest.get(key);
    columns.push({
      header: `attr_${key}`,
      kind: "attr",
      key,
      en: [field?.en, field?.sw].filter(Boolean).join(" / ") || key,
      values: describeValues(field ?? {}),
      required: requiredKeys.has(key),
      options: field?.options ?? [],
    });
  }

  return {
    sectionKey,
    columns,
    attrKeys: kept.map((key) => `attr_${key}`),
    cut: ranked.slice(CATALOG_V2_ATTR_CAP),
    folded: folded.sort((a, b) => a.key.localeCompare(b.key)),
    vocabularyHash: hashOf(`${sectionKey}|${columns.map((column) => column.header).join("|")}`),
  };
}

/** The header row alone, for a caller that only has to write or check one. */
export function catalogV2Headers(sectionKey: string, words: CatalogWord[]): string[] {
  return catalogV2Plan(sectionKey, words).columns.map((column) => column.header);
}

/** ExcelJS arrives untyped through the browser bundle, so the workbook is addressed by shape. */
type RuledCell = { dataValidation: Record<string, unknown> };
type TemplateSheet = {
  name: string;
  views?: unknown;
  columns: Array<{ width: number }>;
  addRow(values?: unknown[]): unknown;
  getRow(index: number): { font: Record<string, unknown> };
  getCell(address: string): RuledCell;
};
type TemplateWorkbook = { addWorksheet(name: string): TemplateSheet };

/** A cell a caller reads back: what was written into it, and the rule that sits on it. */
export type CatalogTemplateCell = { value?: unknown; text?: string; dataValidation?: Record<string, unknown> };

export type CatalogTemplateSheet = {
  name: string;
  views?: Array<Record<string, unknown>>;
  getRow(index: number): { font: unknown };
  getCell(address: string): CatalogTemplateCell;
};

/** The workbook this module builds, by the parts a caller — or a test — reads. */
export type CatalogTemplateWorkbook = {
  worksheets: CatalogTemplateSheet[];
  xlsx: { writeBuffer(): Promise<ArrayBuffer> };
};

/** 0-based column index to Excel's letters, for addresses written by hand. */
function columnLetter(index: number): string {
  let rest = index + 1;
  let letters = "";
  while (rest > 0) {
    const rem = (rest - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    rest = Math.floor((rest - 1) / 26);
  }
  return letters;
}

/** Rule the template's data rows and no further: past row 151 the typist is past the day's budget. */
function ruleColumn(sheet: TemplateSheet, offsets: Map<string, number>, header: string,
  validation: Record<string, unknown>): void {
  const index = offsets.get(header);
  if (index === undefined) return;
  const letter = columnLetter(index);
  for (let row = 2; row <= CATALOG_V2_DATA_ROWS + 1; row += 1) {
    sheet.getCell(`${letter}${row}`).dataValidation = {
      allowBlank: true, showErrorMessage: false, errorStyle: "warning", ...validation,
    };
  }
}

const offsetsOf = (columns: CatalogV2Column[]): Map<string, number> =>
  new Map(columns.map((column, index) => [column.header, index]));

function buildRowsTab(workbook: TemplateWorkbook, plan: CatalogV2Plan, offsets: Map<string, number>,
  counts: { words: number; makers: number; fits: number }): TemplateSheet {
  const sheet = workbook.addWorksheet(CATALOG_V2_ROWS_TAB);
  sheet.addRow(plan.columns.map((column) => column.header));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  const universalCount = CATALOG_V2_UNIVERSAL.length;
  sheet.columns.forEach((column, index) => { column.width = index < universalCount ? 22 : 18; });

  if (counts.words) ruleColumn(sheet, offsets, "category",
    { type: "list", formulae: [`Makundi!$A$2:$A${counts.words + 1}`] });
  if (counts.makers) ruleColumn(sheet, offsets, "brand",
    { type: "list", formulae: [`Chapa!$A$2:$A${counts.makers + 1}`] });
  if (counts.fits) ruleColumn(sheet, offsets, "fits",
    { type: "list", formulae: [`Inalingana!$C$2:$C${counts.fits + 1}`] });
  ruleColumn(sheet, offsets, "warranty_months",
    { type: "whole", operator: "between", formulae: [0, 1200] });
  return sheet;
}

function buildGuideTab(workbook: TemplateWorkbook, plan: CatalogV2Plan): TemplateSheet {
  const sheet = workbook.addWorksheet("Maelekezo");
  let row = 0;
  const write = (values?: unknown[]) => { row += 1; sheet.addRow(values); };

  write(["Maelekezo \u2014 how this sheet is filled, and what to paste to an AI"]);
  sheet.getRow(1).font = { bold: true };
  for (const line of CATALOG_V2_PROMPT_LINES) write([line]);
  write();
  write(["Kolumni", "What it holds", "Allowed values", "Required?"]);
  sheet.getRow(row).font = { bold: true };
  for (const column of plan.columns) {
    write([column.header, column.en, column.values, column.required ? "yes" : ""]);
  }
  for (const entry of plan.folded) {
    write([`attr_${entry.key}`, `No column: this answer goes in \u201c${entry.into}\u201d.`, "", ""]);
  }
  if (plan.cut.length) {
    write(["not on this sheet", `This vertical asks more details than ${CATALOG_V2_ATTR_CAP} columns, so `
      + `these are filed at the desk instead: ${plan.cut.join(", ")}.`, "", ""]);
  }
  sheet.columns.forEach((column, index) => { column.width = index === 1 ? 72 : 26; });
  return sheet;
}

/**
 * The v2 template: the rows tab, the vocabularies its lines will be read against, and the instructions.
 *
 * No example product is written into the rows tab, because a row nobody deleted files a product that does
 * not exist — the shape is taught on the `Maelekezo` tab instead. The reference tabs are never read back:
 * a sheet's own lists cannot widen or narrow what the catalogue holds, which is why losing them in a
 * round trip costs a typist their dropdowns and nothing else.
 */
export async function buildCatalogTemplateWorkbook(input: {
  sectionKey: string;
  sectionLabel?: string;
  words: CatalogWord[];
  makers?: CatalogMaker[];
  fits?: CatalogFitment[];
  plan?: CatalogV2Plan;
}): Promise<CatalogTemplateWorkbook> {
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const book = new ExcelJS.Workbook();
  const workbook = book as unknown as TemplateWorkbook;
  const plan = input.plan ?? catalogV2Plan(input.sectionKey, input.words);
  const fits = [...(input.fits ?? [])].sort((a, b) => a.fullPath.localeCompare(b.fullPath));

  buildRowsTab(workbook, plan, offsetsOf(plan.columns), {
    words: (input.words ?? []).length,
    makers: (input.makers ?? []).length,
    fits: fits.length,
  });

  const wordsSheet = workbook.addWorksheet("Makundi");
  wordsSheet.addRow(["category", "Jina la kundi (Kiswahili)", "bidhaa zilizopo"]);
  wordsSheet.getRow(1).font = { bold: true };
  for (const word of input.words ?? []) wordsSheet.addRow([word.name, word.nameSw || "", word.rows]);
  wordsSheet.columns.forEach((column) => { column.width = 26; });

  const makerSheet = (input.makers ?? []).length ? workbook.addWorksheet("Chapa") : null;
  if (makerSheet) {
    makerSheet.addRow(["chapa", "bidhaa zilizopo"]);
    makerSheet.getRow(1).font = { bold: true };
    for (const maker of input.makers ?? []) makerSheet.addRow([maker.name, maker.rows]);
    makerSheet.columns.forEach((column) => { column.width = 26; });
  }

  const fitSheet = fits.length ? workbook.addWorksheet("Inalingana") : null;
  if (fitSheet) {
    fitSheet.addRow(["Inalingana na", "aina", "tawi zima"]);
    fitSheet.getRow(1).font = { bold: true };
    for (const fit of fits) fitSheet.addRow([fit.name, fit.targetType, fit.fullPath]);
    fitSheet.columns.forEach((column) => { column.width = 34; });
  }

  buildGuideTab(workbook, plan);

  const info = workbook.addWorksheet("template_info");
  info.addRow(["key", "value"]);
  info.getRow(1).font = { bold: true };
  const hints: Array<[string, string | number]> = [
    ["sheet", "v2"],
    ["section", input.sectionKey],
    ["sectionLabel", input.sectionLabel ?? input.sectionKey],
    ["vocabulary", plan.vocabularyHash],
    ["dataRows", CATALOG_V2_DATA_ROWS],
    ["attrColumns", plan.attrKeys.length],
    ["builtAt", format(new Date(), "yyyy-MM-dd HH:mm")],
    ["note", "A hint only. The desk reads the rows tab and the vocabulary on the server; deleting this "
      + "tab changes nothing about whether the file uploads."],
  ];
  for (const [key, value] of hints) info.addRow([key, value]);
  info.columns.forEach((column, index) => { column.width = index === 1 ? 90 : 20; });

  return book as unknown as CatalogTemplateWorkbook;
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

/** Hand the typist the file. One sheet per vertical, named so two downloads on a day tell them apart. */
export async function downloadCatalogTemplate(input: {
  sectionKey: string;
  sectionLabel?: string;
  words: CatalogWord[];
  makers?: CatalogMaker[];
  fits?: CatalogFitment[];
}): Promise<void> {
  const workbook = await buildCatalogTemplateWorkbook(input);
  const buffer = await workbook.xlsx.writeBuffer();
  saveBlob(
    new Blob([buffer as ArrayBuffer],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `katalogu-v2-${input.sectionKey}-${format(new Date(), "yyyy-MM-dd")}.xlsx`,
  );
}
