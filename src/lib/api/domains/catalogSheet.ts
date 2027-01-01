/**
 * The desk's half of the spreadsheet intake: ask what a file is worth, then send what the answer allowed.
 *
 * Endpoints, as the Django backend serves them:
 *   POST /api/v1/catalog/sheet/preview/   (curator) — verdicts, ask candidates, budget left. Writes nothing.
 *   POST /api/v1/catalog/sheet/submit/    (curator) — files the passing lines and the ticks it was sent.
 *   GET  /api/v1/catalog/vocabulary/      (curator) — every maker and fit a vertical may name.
 *
 * The grid travels as the file wrote it: the header row in the file's own order and the cells as plain
 * strings. That is the whole contract, because the browser already opened the workbook and the server owns
 * every rule — so a client that reordered columns, dropped the reference tabs or invented its own verdicts
 * would still be answering to the same judgement.
 *
 * **Reasons arrive as a key plus the server's English, and the Swahili is rendered here.** The key is the
 * stable thing: a sentence a lead rewords must not break the desk's colour coding or the export. `SHEET_REASON_SW`
 * is that dictionary and `sheetReasonText` is the one reader of it, falling back to the server's English for a
 * key this file has never seen — which is what a Phase-E ask kind will be the day one is added. The copy lives
 * here rather than in `i18n.tsx` because it belongs to this payload's shape: when the server changes a key,
 * the dictionary and its test change in the same file.
 */
import { getApiClient } from "../index";
import { isRecord, stringOr } from "./catalog";
import { fitsOf } from "./products";
import type { CatalogMaker, CatalogWord } from "./catalogCurator";
import type { CatalogFitment } from "@/types";

const PREVIEW_PATH = "/api/v1/catalog/sheet/preview/";
const SUBMIT_PATH = "/api/v1/catalog/sheet/submit/";
const VOCABULARY_PATH = "/api/v1/catalog/vocabulary/";

/** One refusal or warning, as the server's `REASONS` table produced it. */
export interface SheetReason {
  key: string;
  /** The server's own English, which is also the fallback when this desk has no Swahili for the key. */
  en: string;
  /** The finished English sentence — the server's `detail`, which is `en` rewritten, not a bare value. */
  detail: string;
  /** The values the sentence was built from: `detail`, `detail2`, `detail3`. The Swahili needs these. */
  params: Record<string, string | number>;
}

/** A word this line needs from a lead, named once per line rather than once per sheet. */
export interface SheetAsk {
  kind: string;
  value: string;
  foldedKey: string;
  door: string;
}

/** The rival row a clash points at — the desk links it instead of describing it. */
export interface SheetClash {
  pk: string;
  name: string;
  reviewStatus: string;
}

/** One line of the sheet, in the order the file listed it. `line` is the spreadsheet's own row number. */
export interface SheetLine {
  line: number;
  /** Preview: `ok` | `waiting` | `refused` | `repeat`. Submit adds `filed` | `already-filed`. */
  status: string;
  name: string;
  problems: SheetReason[];
  warnings: SheetReason[];
  asks: SheetAsk[];
  clashWith?: SheetClash;
  advice?: string;
  firstLine?: number;
  pk?: string;
  note?: string;
  filedViaAi?: boolean;
}

/** What this account may still file today. `uncapped` is the superuser's answer, not a number to print. */
export interface SheetBudget {
  cap: number;
  left: number;
  uncapped: boolean;
  resetsInSeconds: number;
}

/** One vocabulary word this sheet needs, with every line that needs it — the desk's one tick box. */
export interface AskCandidate {
  kind: string;
  value: string;
  foldedKey: string;
  lines: number[];
  door: string;
  /** The server's suggestion. The desk starts unticked regardless: nothing goes that nobody chose. */
  tickDefault: boolean;
  alreadyOpen: boolean;
  refusedNote: string;
  sendable: boolean;
}

export interface SheetPreviewCounts { ok: number; waiting: number; refused: number; repeat: number }

/** What the file's columns were read as, returned so the export can reuse the same answer. */
export interface SheetColumns {
  columns: Record<string, number>;
  missing: string[];
  duplicated: string[];
  unknown: string[];
  attrUnsupported: string[];
}

export interface SheetPreview {
  section: string;
  counts: SheetPreviewCounts;
  budget: SheetBudget;
  lines: SheetLine[];
  askCandidates: AskCandidate[];
  columns: SheetColumns;
  fieldKeys: string[];
  /** Lines the judge liked that today's ceiling has no room for — tomorrow's work, not the typist's fault. */
  blockedByBudget: number;
}

export interface SheetSubmitCounts {
  filed: number;
  filedByHand: number;
  filedFromPhoto: number;
  asksWritten: number;
  alreadyFiled: number;
  waitingOnLead: number;
  refused: number;
  duplicateInSheet: number;
}

/** `owed` is zero for a sheet and says so: piecework pays desk typing, not a bulk upload. */
export interface SheetPayout { owed: number; hand: number; photo: number; note: string }

export interface SheetSubmit {
  section: string;
  counts: SheetSubmitCounts;
  budget: SheetBudget;
  lines: SheetLine[];
  /** A tick this sheet no longer needs — reported rather than quietly honoured. */
  ignoredAsks: { kind: string; value: string; why: string }[];
  payout: SheetPayout;
}

/** Every key the server's `REASONS` table can answer with, so the dictionary below has a finish line. */
export const SHEET_REASON_KEYS = [
  "blank_name", "filler_name", "blank_category", "category_unknown", "category_other_vertical",
  "brand_unfiled", "fit_unfiled", "fit_many_ways", "separator_only", "fit_too_many", "model_in_sizes",
  "chip_too_long", "chip_folded", "warranty_shape", "warranty_range", "attr_invented", "attr_unreadable",
  "required_blank", "repeat_in_sheet", "code_repeat_in_sheet", "name_clash", "variant_clash", "code_clash",
  "check_digit", "no_write_grant", "out_of_budget", "too_many_rows", "cell_too_long",
] as const;

export type SheetReasonKey = (typeof SHEET_REASON_KEYS)[number];

/**
 * The desk's Swahili for each reason, with the server's own `{detail}` placeholders kept in step.
 *
 * Terms follow the sheet the typist is holding rather than the database: *kundi* for a shelf word, *chapa*
 * for a maker, *inalingana* for a fit, *safu* for a line. Where the fix is a click, the click is named
 * (Catalogue → Maneno ya Rafu) because that is the sentence that ends the conversation.
 */
export const SHEET_REASON_SW: Record<SheetReasonKey, string> = {
  blank_name: "jina la bidhaa halipo",
  filler_name: "jina linasema tu \"{detail}\"",
  blank_category: "neno la rafu (kundi) halijaandikwa",
  category_unknown: "\"{detail}\" si neno la rafu ambalo sehemu hii inataja. Kiongozi analiongeza kwa "
    + "Catalogue → Maneno ya Rafu, kisha upekee safu hii tena kutoka kwenye faili ulilopakua.",
  category_other_vertical: "\"{detail}\" yeko chini ya \"{detail2}\", si sehemu hii. Pakua tena orodha ya "
    + "sehemu unayoiandika, tarjama za safu hazibadiliki.",
  brand_unfiled: "hakuna chapa iliyohifadhiwa kwa jina \"{detail}\". Uliza kiongozi kwa Catalogue → Chapa.",
  fit_unfiled: "hakuna kinalingana kilichohifadhiwa kwa jina \"{detail}\". Uliza kiongozi kwa "
    + "Catalogue → Inalingana.",
  fit_many_ways: "\"{detail}\" limehifadhiwa kwa njia zaidi ya moja. Andika ni lipi: {detail2}",
  separator_only: "\";\" ndilo hutenganisha {detail} ndani ya kisanduku kimoja. Koma huwa ndani ya majina, "
    + "kwa hivyo \"{detail2}\" hapiswa hapa kama thamani moja.",
  fit_too_many: "zaidi ya vitu {detail} vya kulinganisha kwenye safu moja",
  model_in_sizes: "neno la modeli limeenda kwenye ukubwa — lipengeze kwenye inalingana. \"{detail}\" "
    + "linasema \"{detail2}\", ambalo sehemu hili huhifadhi kama kinalingana na si kama ukubwa.",
  chip_too_long: "ukubwa au rangi ni ndefu kuliko herufi {detail}: \"{detail2}\"",
  chip_folded: "baadhi ya {detail} zimeungana njiani: umeandika {detail2}, limehifadhiwa {detail3}",
  warranty_shape: "\"{detail}\" si idadi ya miezi",
  warranty_range: "warranty_months lazima iwe nambari kamili kati ya 0 na {detail}",
  attr_invented: "\"{detail2}\" si moja ya majibu ambayo \"{detail}\" inatoa (chagua: {detail3})",
  attr_unreadable: "\"{detail2}\" haiwezi kusomwa kama {detail}",
  required_blank: "\"{detail}\" inahitajika kwa neno hili la rafu, kisanduku kilikuwa tupu",
  repeat_in_sheet: "bidhaa ileile kama safu {detail} ya orodha hii",
  code_repeat_in_sheet: "nambari ileile kama safu {detail} ya orodha hii",
  name_clash: "tayari iko kwenye katalogu kama {detail} (\"{detail2}\")",
  variant_clash: "{detail}",
  code_clash: "{detail} \"{detail2}\" iko {detail3}",
  check_digit: "{detail} \"{detail2}\" ina nambari ya uthibitisho isiyo sahihi — kasha litakosa kuisoma",
  no_write_grant: "akaunti hii haiwezi kuhifadhi katika \"{detail}\"",
  out_of_budget: "zimezidi safu {detail} ambazo bajeti ya leo inaruhusu — rejesha safu hii kesho",
  too_many_rows: "orodha moja huhifadhi zaidi ya safu {detail} kwa wakati mmoja",
  cell_too_long: "kisanduku kina zaidi ya herufi {detail}",
};

/** Which refusal a tick box stands for, so an ask reads in the typist's language too. */
const ASK_REASON_KEYS: Record<string, SheetReasonKey> = { brand: "brand_unfiled", fitment: "fit_unfiled" };

function fill(template: string, params: Record<string, unknown>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    const value = params[key];
    return value === undefined || value === null ? "" : String(value);
  });
}

/**
 * One reason in the language the desk is reading.
 *
 * A key with no Swahili here is not a blank line and not the raw key: the server's English is a complete
 * sentence already, so it is what a typist gets. That is the seam a Phase-E key arrives through.
 */
export function sheetReasonText(reason: SheetReason, lang: "sw" | "en"): string {
  if (lang === "en") return reason.en;
  const template = SHEET_REASON_SW[reason.key as SheetReasonKey];
  return template ? fill(template, { detail: reason.detail, ...reason.params }) : reason.en;
}

/** An ask's own sentence, from the kind of word it is — the server sends the door, the desk sends the words. */
export function sheetAskText(ask: SheetAsk, lang: "sw" | "en"): string {
  const key = ASK_REASON_KEYS[ask.kind];
  const template = key ? SHEET_REASON_SW[key] : "";
  if (!template || lang === "en") return ask.door;
  return fill(template, { detail: ask.value });
}

const listOf = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

const numOf = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((entry) => stringOr(entry)) : [];

const reasonsOf = (value: unknown): SheetReason[] => listOf(value).map((entry) => ({
  key: stringOr(entry.key),
  en: stringOr(entry.en, stringOr(entry.detail)),
  detail: stringOr(entry.detail),
  params: isRecord(entry.params)
    ? Object.fromEntries(Object.entries(entry.params).map(([name, held]) => [name, held as string | number]))
    : { detail: stringOr(entry.detail) },
}));

function budgetOf(raw: unknown): SheetBudget {
  const record = isRecord(raw) ? raw : {};
  return {
    cap: numOf(record.cap), left: numOf(record.left),
    uncapped: record.uncapped === true, resetsInSeconds: numOf(record.resetsInSeconds),
  };
}

function lineOf(raw: unknown): SheetLine {
  const record = isRecord(raw) ? raw : {};
  const clash = isRecord(record.clashWith) ? record.clashWith : null;
  const line: SheetLine = {
    line: numOf(record.line),
    status: stringOr(record.status),
    name: stringOr(record.name),
    problems: reasonsOf(record.problems),
    warnings: reasonsOf(record.warnings),
    asks: listOf(record.asks).map((ask) => ({
      kind: stringOr(ask.kind), value: stringOr(ask.value),
      foldedKey: stringOr(ask.foldedKey), door: stringOr(ask.door),
    })),
  };
  if (clash) {
    line.clashWith = { pk: stringOr(clash.pk), name: stringOr(clash.name),
      reviewStatus: stringOr(clash.reviewStatus) };
  }
  if (stringOr(record.advice)) line.advice = stringOr(record.advice);
  if (record.firstLine !== undefined) line.firstLine = numOf(record.firstLine);
  if (stringOr(record.pk)) line.pk = stringOr(record.pk);
  if (stringOr(record.note)) line.note = stringOr(record.note);
  if (record.filedViaAi !== undefined) line.filedViaAi = record.filedViaAi === true;
  return line;
}

function previewOf(body: unknown): SheetPreview {
  const record = isRecord(body) ? body : {};
  const counts = isRecord(record.counts) ? record.counts : {};
  const columns = isRecord(record.columns) ? record.columns : {};
  return {
    section: stringOr(record.section),
    counts: { ok: numOf(counts.ok), waiting: numOf(counts.waiting),
      refused: numOf(counts.refused), repeat: numOf(counts.repeat) },
    budget: budgetOf(record.budget),
    lines: listOf(record.lines).map(lineOf),
    askCandidates: listOf(record.askCandidates).map((entry) => ({
      kind: stringOr(entry.kind), value: stringOr(entry.value),
      foldedKey: stringOr(entry.foldedKey),
      lines: Array.isArray(entry.lines) ? entry.lines.map((line) => numOf(line)) : [],
      door: stringOr(entry.door),
      tickDefault: entry.tickDefault === true,
      alreadyOpen: entry.alreadyOpen === true,
      refusedNote: stringOr(entry.refusedNote),
      sendable: entry.sendable !== false,
    })),
    columns: {
      columns: isRecord(columns.columns)
        ? Object.fromEntries(Object.entries(columns.columns).map(([key, index]) => [key, numOf(index)]))
        : {},
      missing: stringList(columns.missing),
      duplicated: stringList(columns.duplicated),
      unknown: stringList(columns.unknown),
      attrUnsupported: stringList(columns.attrUnsupported),
    },
    fieldKeys: stringList(record.fieldKeys),
    blockedByBudget: numOf(record.blockedByBudget),
  };
}

function submitOf(body: unknown): SheetSubmit {
  const record = isRecord(body) ? body : {};
  const counts = isRecord(record.counts) ? record.counts : {};
  const payout = isRecord(record.payout) ? record.payout : {};
  return {
    section: stringOr(record.section),
    counts: {
      filed: numOf(counts.filed), filedByHand: numOf(counts.filedByHand),
      filedFromPhoto: numOf(counts.filedFromPhoto), asksWritten: numOf(counts.asksWritten),
      alreadyFiled: numOf(counts.alreadyFiled), waitingOnLead: numOf(counts.waitingOnLead),
      refused: numOf(counts.refused), duplicateInSheet: numOf(counts.duplicateInSheet),
    },
    budget: budgetOf(record.budget),
    lines: listOf(record.lines).map(lineOf),
    ignoredAsks: listOf(record.ignoredAsks).map((entry) => ({
      kind: stringOr(entry.kind), value: stringOr(entry.value), why: stringOr(entry.why),
    })),
    payout: {
      owed: numOf(payout.owed), hand: numOf(payout.hand), photo: numOf(payout.photo),
      note: stringOr(payout.note),
    },
  };
}

export interface SheetGridInput {
  /** The vertical the file was written for — never read off a column, which is why it is asked for. */
  section: string;
  headers: string[];
  rows: string[][];
}

/**
 * Ask the server what this file is worth. Nothing is written, so a desk may press it as often as it likes.
 *
 * A whole-file refusal (no `Bidhaa` header, an unknown column, 600 lines) arrives as a 400 with the sentence
 * under `file`, which `fieldErrorsOf` hands back — the same shape every other curator write uses.
 */
export async function previewCatalogSheet(grid: SheetGridInput): Promise<SheetPreview> {
  const body = await getApiClient().post<unknown>(PREVIEW_PATH, {
    section: grid.section, headers: grid.headers, rows: grid.rows,
  });
  return previewOf(body);
}

/**
 * File the sheet: the lines the judge passed, plus the words the desk ticked.
 *
 * `asks` carries only ticks, as `{kind, value}` — never a folded key the browser invented, because the
 * server re-folds and re-judges and a handle that stopped matching would ask a lead about nothing.
 *
 * `fromPhotos` is the typist's declaration that this list was typed off photos the desk read. It is a hint
 * that can only move rows to the cheaper rate, and the platform's own draft record still has to agree.
 */
export async function submitCatalogSheet(input: SheetGridInput & {
  asks?: { kind: string; value: string }[];
  fromPhotos?: boolean;
}): Promise<SheetSubmit> {
  const body = await getApiClient().post<unknown>(SUBMIT_PATH, {
    section: input.section, headers: input.headers, rows: input.rows,
    asks: input.asks?.length ? input.asks : undefined,
    filedViaAi: input.fromPhotos === true ? true : undefined,
  });
  return submitOf(body);
}

/**
 * Every maker and every fit one vertical may name, for the reference tabs of the sheet being downloaded.
 *
 * The autocomplete reads answer a page at a time, which is right for a phone and wrong for a workbook: a
 * typist who types a maker the desk never listed gets a refusal they could not have predicted. This is the
 * same read the v1 sheet dialog makes.
 */
export async function fetchSheetVocabulary(section: string):
  Promise<{ makers: CatalogMaker[]; fits: CatalogFitment[] }> {
  const body = await getApiClient().get<Record<string, unknown>>(VOCABULARY_PATH, { query: { section } });
  const makers = listOf(body?.makers).map((entry) => ({
    id: stringOr(entry.id), name: stringOr(entry.name),
    brandType: stringOr(entry.brand_type ?? entry.brandType), rows: numOf(entry.rows),
  })).filter((maker) => maker.name !== "");
  return { makers, fits: fitsOf(body?.fits) };
}

/** Re-exported so the sheet's own callers need not reach into two domain modules for one download. */
export type { CatalogMaker, CatalogWord };
