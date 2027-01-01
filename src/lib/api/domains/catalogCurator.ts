/**
 * Catalogue curation — the typing team's surface, not a merchant's picker.
 *
 * Endpoints, as the Django backend serves them:
 *   GET    /api/v1/catalog/sections/
 *   GET    /api/v1/catalog/categories/?section=food
 *   POST   /api/v1/catalog/categories/                       (lead)
 *   PATCH  /api/v1/catalog/categories/{id}/                  (lead)
 *   POST   /api/v1/catalog/ai-draft/
 *   GET    /api/v1/catalog/master-products/?section&review_status&mine&search&page&page_size
 *   POST   /api/v1/catalog/master-products/
 *   PATCH  /api/v1/catalog/master-products/{id}/
 *   DELETE /api/v1/catalog/master-products/{id}/             (switches the row off)
 *   POST   /api/v1/catalog/master-products/{id}/publish|reject|restore/
 *   GET    /api/v1/catalog/edits/?days&user&row             (lead)
 *   GET    /api/v1/catalog/brands/?q&page                   (the makers a lead settles)
 *   PATCH  /api/v1/catalog/brands/{id}/                     (lead: what kind of maker it is)
 *   GET    /api/v1/catalog/fitment-targets/?section&parent&q (the tree a fit is claimed from)
 *   POST   /api/v1/catalog/fitment-targets/                  (lead: file a make, model or engine)
 *   GET    /api/v1/catalog/asks/?status&row                 (lead)
 *   POST   /api/v1/catalog/asks/resolve/                    (lead, of that vertical)
 *   GET    /api/v1/catalog/fitment-claims/?status&section&row
 *   POST   /api/v1/catalog/fitment-claims/{id}/verify/      (curator, of that vertical)
 *   GET    /api/v1/catalog/credits/?days&user&status        (platform admin)
 *   GET    /api/v1/catalog/credits/mine/                    (the typist themself)
 *   POST   /api/v1/catalog/credits/pay/                     (platform admin)
 *
 * Reads send snake_case query params, writes send camelCase bodies — the split
 * every domain module here uses. The one field a client never sends is a shelf
 * word: `category` is the id of a word a lead listed, because that word becomes a
 * real shelf inside a shop the moment their staff tap a row in.
 *
 * Nothing here says "make it live". `isActive` and `reviewStatus` come back as
 * read-only; publishing is a call of its own so the server can refuse a lead who
 * is approving their own typing, and name whoever did it.
 *
 * `draftCatalogRows` is the camera shortcut, and it files nothing: its answer is
 * drafts that go through the same `createCatalogRow` a typed row uses, so a model's
 * guess stays a typing aid and never a second writer behind the review queue. It does
 * leave the server a note of what it read, which is how those rows are priced later.
 */
import { getApiClient } from "../index";
import { booleanOr, optionalString, stringOr, isRecord, variantsOf } from "./catalog";
import { fitsOf } from "./products";
import type { CatalogFitment, CatalogVariant } from "@/types";

const SECTIONS_PATH = "/api/v1/catalog/sections/";
const CATEGORIES_PATH = "/api/v1/catalog/categories/";
const DRAFTS_PATH = "/api/v1/catalog/ai-draft/";
const ROWS_PATH = "/api/v1/catalog/master-products/";
const CLASH_PATH = "/api/v1/catalog/master-products/clash/";
const BRANDS_PATH = "/api/v1/catalog/master-products/brands/";
const MAKERS_PATH = "/api/v1/catalog/brands/";
const FITMENTS_PATH = "/api/v1/catalog/fitment-targets/";
const VARIANTS_PATH = "/api/v1/catalog/master-products/variants/";
const WARRANTIES_PATH = "/api/v1/catalog/master-products/warranties/";
const EDITS_PATH = "/api/v1/catalog/edits/";
const ASKS_PATH = "/api/v1/catalog/asks/";
const CLAIMS_PATH = "/api/v1/catalog/fitment-claims/";
const CREDITS_PATH = "/api/v1/catalog/credits/";

/** The backend's own page size for this table; the catalogue passes 200 rows. */
export const CATALOG_TABLE_PAGE_SIZE = 50;

export type CatalogReview = "pending" | "approved" | "rejected";
export type CatalogEditAction =
  | "created" | "edited" | "published" | "rejected" | "retired" | "restored"
  /** A shop stocked a size the catalogue never filed: an ask for the lead, not a typist's write. */
  | "requested"
  /** A fit was judged against the part. The row did not change — the claim did. */
  | "verified";

export interface CatalogSectionStat {
  key: string;
  name: string;
  nameSw: string;
  live: number;
  pending: number;
  canWrite: boolean;
  /** The scoreboard: how much of this vertical is filed, and how much of it anybody uses. */
  rows: number;
  /** Rows at least one shop has tapped onto a shelf. */
  tapped: number;
  shops: number;
  /** Rows carrying a code a till can read. */
  coded: number;
  /** Rows that offer sizes or colours at all. */
  sized: number;
  wordsFiled: number;
  wordsUnused: number;
  /** Sizes to file, not shouts: this is the length of the queue behind the vertical. */
  asksOpen: number;
}

/** Rows no filed vertical can hold — the remainder a per-vertical table cannot show. */
export interface CatalogUnfiledRows {
  rows: number;
  live: number;
  /** The lane texts nothing answers to. */
  keys: string[];
}

export interface CatalogCoverage {
  sections: CatalogSectionStat[];
  unfiled: CatalogUnfiledRows;
}

/** The answer shapes the server recognises; anything else reads as plain text. */
export const FIELD_TYPES = [
  "text", "measure", "number", "unit", "choice", "yesno", "date",
] as const;

export type CatalogFieldType = (typeof FIELD_TYPES)[number];

/** One detail a shelf asks a product to carry, e.g. storage / Hifadhi / Storage.
 *
 * The key is what gets stored on the row and copied into every shop's own product, so
 * it never comes from a free-typed label; the two names are what a person reads.
 */
export interface CatalogField {
  key: string;
  sw: string;
  en: string;
  required: boolean;
  /** What kind of answer the shelf wants; absent or unknown reads as plain text. */
  type?: CatalogFieldType;
  /** The unit a `measure` prints beside the box. A `unit` answer needs none of its own:
   * its picker is this whole list, so the key only carries meaning onto `measure`. */
  unit?: string;
  /** The words a choice offers, in the language the desk works in. */
  options?: string[];
  /** A short example, mostly for the answers a photo cannot read off a label. */
  hint?: string;
  /** Only a draft carries this: the value the photo was read to fill it with. */
  value?: string;
}

export interface CatalogWord {
  id: string;
  name: string;
  nameSw: string;
  /** What a typist reads: "Mafuta ya Kupikia (Cooking Oil)". */
  label: string;
  rows: number;
  /** Filed rows a lead has not decided on yet — the desk tree's amber figure. */
  pending: number;
  /** The details this kind of product is expected to say about itself. */
  fields: CatalogField[];
  /** False when the list comes from the vertical's default rather than this word. */
  ownFields: boolean;
  /** True when this shelf's units are each recorded one by one, so the form asks for a serial. */
  tracksSerials: boolean;
}

export interface CatalogRow {
  id: string;
  name: string;
  brand: string;
  /** The listed word this row files under, as an id for the form's picker. */
  categoryId: string;
  categoryName: string;
  categorySw: string;
  sectionKey: string;
  barcode?: string;
  imageUrl?: string;
  defaultWarranty?: string;
  requiresImei: boolean;
  attributes: Record<string, string>;
  /** The sizes this one product comes in; empty on every row filed before variants. */
  sizes: CatalogVariant[];
  colours: CatalogVariant[];
  isVerified: boolean;
  isActive: boolean;
  reviewStatus: CatalogReview;
  submittedByEmail: string;
  /** The filer's account id: "you cannot approve your own typing" is decided on this. */
  submittedBy: string;
  submittedAt?: string;
  publishedByEmail: string;
  publishedAt?: string;
  updatedAt?: string;
}

export interface CatalogRowPage {
  rows: CatalogRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CatalogRowDraft {
  name: string;
  brand?: string;
  category: string;
  barcode?: string;
  imageUrl?: string;
  defaultWarranty?: string;
  requiresImei?: boolean;
  attributes?: Record<string, string>;
  /** Every size this product comes in, filed here rather than as one row each. */
  sizeOptions?: CatalogVariant[];
  colourOptions?: CatalogVariant[];
  /**
   * "This row came off a photo." A hint only: the server prices a row from the drafts it
   * handed this person itself, so the flag can move a row to the cheaper rate and never to
   * the dearer one, and forgetting it costs the typist nothing.
   */
  viaAi?: boolean;
}

/** What the catalogue already holds that a draft would collide with. */
export interface CatalogDraftClash {
  reason: "name" | "barcode";
  rowId: string;
  rowName: string;
  reviewStatus: CatalogReview;
  /**
   * False when the guard matched on folded identity while the typed text differs — the size
   * written another way, not a second product. The desk needs the two apart: one is a spelling
   * the typist can adopt, the other is a row that already exists and must be opened.
   */
  sameSpelling?: boolean;
  /**
   * The sizes/colours the existing row already offers, and the one this draft is trying to
   * file beside them. Both arrive together on a family clash: the row is not the mistake, the
   * second row is, and the desk has to say which value belongs on the list instead.
   */
  stockedIn?: string[];
  offering?: string[];
  /** The guard's own sentence, for a note the UI has no wording for yet. */
  message?: string;
}

/**
 * One product a photo was read into, already placed on a listed shelf word.
 *
 * `fields` carries the word's own details with the values filled in, so the dialog
 * renders one form whether a typist typed the row or photographed it. Anything the
 * model read that the word does not ask for survives in `other` instead of vanishing,
 * and `missing` names the required details the pack could not answer.
 */
export interface CatalogPhotoDraft {
  name: string;
  brand: string;
  barcode: string;
  warranty: string;
  categoryId: string;
  categoryName: string;
  categorySw: string;
  sectionKey: string;
  fields: CatalogField[];
  other: Record<string, string>;
  missing: string[];
  already: CatalogDraftClash | null;
  requiresImei: boolean;
  /** The category text a model returned that matched no listed word. */
  unplacedCategory: string;
}

export interface CatalogPhotoResult {
  drafts: CatalogPhotoDraft[];
  /** The words the photo was matched against, so a typist can place one by hand. */
  words: CatalogWord[];
  readNothing: boolean;
}

export interface CatalogEditEntry {
  id: string;
  action: CatalogEditAction;
  editor: string;
  editorEmail: string;
  createdAt?: string;
  masterProductId: string;
  rowName: string;
  sectionKey: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  /** Only a shop's ask has one: open, answered, refused, or blank for a curator's own edit. */
  status?: string;
  resolvedBy: string;
  resolvedAt?: string;
  resolutionNote: string;
}

function reviewOf(value: unknown): CatalogReview {
  const status = stringOr(value, "pending");
  return status === "approved" || status === "rejected" ? status : "pending";
}

export function fromApiCatalogRow(raw: unknown): CatalogRow {
  const row = isRecord(raw) ? raw : {};
  return {
    id: stringOr(row.id),
    name: stringOr(row.name),
    brand: stringOr(row.brand),
    // The listed word's own id, which is what the form's picker is keyed by.
    categoryId: stringOr(row.categoryId),
    categoryName: stringOr(row.categoryName),
    categorySw: stringOr(row.categorySw),
    sectionKey: stringOr(row.sectionKey, stringOr(row.niche)),
    barcode: optionalString(row.barcode),
    imageUrl: optionalString(row.imageUrl),
    defaultWarranty: optionalString(row.defaultWarranty),
    requiresImei: booleanOr(row.requiresImei),
    attributes: stringMapOf(row.attributes),
    sizes: variantsOf(row.sizeOptions ?? row.size_options),
    colours: variantsOf(row.colourOptions ?? row.colour_options),
    isVerified: booleanOr(row.isVerified, true),
    isActive: booleanOr(row.isActive),
    reviewStatus: reviewOf(row.reviewStatus),
    submittedByEmail: stringOr(row.submittedByEmail),
    submittedBy: stringOr(row.submittedBy),
    submittedAt: optionalString(row.submittedAt),
    publishedByEmail: stringOr(row.publishedByEmail),
    publishedAt: optionalString(row.publishedAt),
    updatedAt: optionalString(row.updatedAt),
  };
}

function fromApiSection(raw: unknown): CatalogSectionStat {
  const row = isRecord(raw) ? raw : {};
  return {
    key: stringOr(row.key),
    name: stringOr(row.name),
    nameSw: stringOr(row.nameSw, stringOr(row.name)),
    live: numOf(row.live),
    pending: numOf(row.pending),
    canWrite: booleanOr(row.canWrite),
    rows: numOf(row.rows),
    tapped: numOf(row.tapped),
    shops: numOf(row.shops),
    coded: numOf(row.coded),
    sized: numOf(row.sized),
    wordsFiled: numOf(row.wordsFiled),
    wordsUnused: numOf(row.wordsUnused),
    asksOpen: numOf(row.asksOpen),
  };
}

function fromApiWord(raw: unknown): CatalogWord {
  const row = isRecord(raw) ? raw : {};
  const name = stringOr(row.name);
  const nameSw = stringOr(row.nameSw);
  return {
    id: stringOr(row.id),
    name,
    nameSw,
    label: stringOr(row.label) || (nameSw ? `${nameSw} (${name})` : name),
    rows: typeof row.rows === "number" ? row.rows : 0,
    // A server that has not shipped the count yet reads as "nothing waiting", which hides the
    // chip rather than inventing one.
    pending: typeof row.pending === "number" ? row.pending : 0,
    fields: (Array.isArray(row.fields) ? row.fields : []).map(fromApiField),
    ownFields: booleanOr(row.ownFields),
    tracksSerials: booleanOr(row.tracksSerials),
  };
}

function fromApiField(raw: unknown): CatalogField {
  const row = isRecord(raw) ? raw : {};
  const key = stringOr(row.key);
  const field: CatalogField = {
    key,
    sw: stringOr(row.sw),
    en: stringOr(row.en, key),
    required: booleanOr(row.required),
    value: optionalString(row.value) ?? "",
  };
  // The shape travels, or the desk types into six identical text boxes no matter what a
  // lead configured — which is the same defect the server had, one layer further away
  // from the person who notices. An unrecognised type is left off so the form's own
  // default (text) applies rather than a string nothing knows how to render.
  const type = stringOr(row.type);
  if ((FIELD_TYPES as readonly string[]).includes(type)) field.type = type as CatalogFieldType;
  const unit = stringOr(row.unit);
  if (unit) field.unit = unit;
  const hint = stringOr(row.hint);
  if (hint) field.hint = hint;
  if (Array.isArray(row.options)) {
    const options = row.options.map((option) => stringOr(option).trim()).filter(Boolean);
    if (options.length) field.options = options;
  }
  return field;
}

/**
 * Details are stored as scalars, but a number is a legitimate answer for a weight.
 */
function stringMapOf(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === null || value === undefined || typeof value === "boolean" || typeof value === "object") continue;
    const text = String(value).trim();
    if (text) out[key] = text;
  }
  return out;
}

function fromApiClash(raw: unknown): CatalogDraftClash | null {
  if (!isRecord(raw)) return null;
  const reason = stringOr(raw.reason) === "barcode" ? "barcode" : "name";
  return {
    reason,
    rowId: stringOr(raw.rowId),
    rowName: stringOr(raw.rowName),
    reviewStatus: reviewOf(raw.reviewStatus),
    sameSpelling: typeof raw.sameSpelling === "boolean" ? raw.sameSpelling : undefined,
    // Only a family clash carries these: the row that exists, and the size that belongs on it.
    stockedIn: Array.isArray(raw.stockedIn) ? raw.stockedIn.map((value) => stringOr(value)) : undefined,
    offering: Array.isArray(raw.offering) ? raw.offering.map((value) => stringOr(value)) : undefined,
    message: optionalString(raw.message),
  };
}

function fromApiDraft(raw: unknown): CatalogPhotoDraft {
  const row = isRecord(raw) ? raw : {};
  return {
    name: stringOr(row.name),
    brand: stringOr(row.brand),
    barcode: stringOr(row.barcode),
    warranty: stringOr(row.warranty),
    categoryId: stringOr(row.categoryId),
    categoryName: stringOr(row.categoryName),
    categorySw: stringOr(row.categorySw),
    sectionKey: stringOr(row.sectionKey),
    fields: (Array.isArray(row.fields) ? row.fields : []).map(fromApiField),
    other: stringMapOf(row.other),
    missing: (Array.isArray(row.missing) ? row.missing : []).map((key) => stringOr(key)),
    already: fromApiClash(row.already),
    requiresImei: booleanOr(row.requiresImei),
    unplacedCategory: stringOr(row.unplacedCategory),
  };
}

function fromApiEdit(raw: unknown): CatalogEditEntry {
  const row = isRecord(raw) ? raw : {};
  return {
    id: stringOr(row.id),
    action: (stringOr(row.action, "edited") as CatalogEditAction),
    editor: stringOr(row.editor),
    editorEmail: stringOr(row.editorEmail),
    createdAt: optionalString(row.createdAt),
    masterProductId: stringOr(row.masterProductId),
    rowName: stringOr(row.rowName),
    sectionKey: stringOr(row.sectionKey),
    before: isRecord(row.before) ? row.before : {},
    after: isRecord(row.after) ? row.after : {},
    // A curator's edit row genuinely has no state, so an absent one stays absent rather than
    // being read as "open" — which would put typing into the queue of questions to answer.
    status: optionalString(row.status),
    resolvedBy: stringOr(row.resolvedBy),
    resolvedAt: optionalString(row.resolvedAt),
    resolutionNote: stringOr(row.resolutionNote),
  };
}

/**
 * The desk's scoreboard: one line per vertical the account can read, plus the rows that fit none.
 *
 * `unfiled` travels with the sections rather than as its own call because the server counts it in the
 * same pass, and a panel that asked twice could render a tree and a remainder that disagree — which is
 * the one thing a curator has no way to notice.
 */
export async function fetchCatalogCoverage(): Promise<CatalogCoverage> {
  const body = await getApiClient().get<{ sections?: unknown[]; unfiled?: unknown }>(SECTIONS_PATH);
  const stray = isRecord(body?.unfiled) ? body.unfiled : {};
  return {
    sections: (body?.sections ?? []).map(fromApiSection),
    unfiled: {
      rows: numOf(stray.rows),
      live: numOf(stray.live),
      keys: (Array.isArray(stray.keys) ? stray.keys : []).map((key) => stringOr(key)).filter(Boolean),
    },
  };
}

export async function fetchCatalogWords(section: string): Promise<CatalogWord[]> {
  const body = await getApiClient().get<{ categories?: unknown[] }>(CATEGORIES_PATH, {
    query: { section },
  });
  return (body?.categories ?? []).map(fromApiWord);
}

/** Lead only: a new word is the one thing that creates a shelf in every shop. */
export async function addCatalogWord(input: {
  section: string;
  name: string;
  // Not optional any more, and no blank default: the label is what a merchant reads on the
  // shelf, and ``name`` is only the key their own shelf is filed under. Sending an empty string
  // was how an English pill ended up inside a Swahili shop.
  nameSw: string;
  fields?: CatalogField[];
}): Promise<CatalogWord> {
  const body = await getApiClient().post<unknown>(CATEGORIES_PATH, {
    section: input.section,
    name: input.name,
    nameSw: input.nameSw,
    ...(input.fields ? { fields: input.fields.map(fieldBody) } : {}),
  });
  return fromApiWord(body);
}

/** What a word's details list is allowed to send: the shape, never the values. */
function fieldBody(field: CatalogField) {
  return {
    key: field.key,
    sw: field.sw,
    en: field.en,
    required: field.required,
    // Sent back with the labels, because a lead editing one spelling of one question must
    // not silently return the whole shelf to text boxes.
    ...(field.type ? { type: field.type } : {}),
    ...(field.unit ? { unit: field.unit } : {}),
    ...(field.options?.length ? { options: field.options } : {}),
    ...(field.hint ? { hint: field.hint } : {}),
  };
}

/**
 * Lead only: retune one shelf's Swahili label and the details it asks for.
 *
 * Sending `fields: []` means "fall back to what the vertical asks", which is how an
 * over-specified list gets undone without deleting the word and its rows.
 */
export async function updateCatalogWord(
  id: string,
  input: { nameSw?: string; fields?: CatalogField[] },
): Promise<CatalogWord> {
  const body: Record<string, unknown> = {};
  if (input.nameSw !== undefined) body.nameSw = input.nameSw;
  if (input.fields !== undefined) body.fields = input.fields.map(fieldBody);
  const result = await getApiClient().patch<unknown>(`${CATEGORIES_PATH}${encodeURIComponent(id)}/`, body);
  return fromApiWord(result);
}

/**
 * Read a photo into drafts — and nothing else.
 *
 * `section` narrows the call to one vertical the typist may file into, which is also
 * what limits the words the model is offered. The server keeps its own ceiling on this
 * (a paid call each time), so a stuck capture button cannot spend a week of budget.
 */
export async function draftCatalogRows(input: { image: string; section?: string }): Promise<CatalogPhotoResult> {
  const body = await getApiClient().post<Record<string, unknown>>(DRAFTS_PATH, {
    image: input.image,
    section: input.section ?? "",
  });
  const drafts = (Array.isArray(body.drafts) ? body.drafts : []).map(fromApiDraft);
  return {
    drafts,
    words: (Array.isArray(body.words) ? body.words : []).map(fromApiWord),
    readNothing: booleanOr(body.readNothing, drafts.length === 0),
  };
}

/**
 * The filing body for a photographed row: the word the server placed it on, plus every
 * detail it filled and anything it read that the word does not ask for.
 *
 * A draft goes through the same POST as a typed row on purpose, so the cap, the audit
 * trail and the author-cannot-approve rule apply to a model's guess exactly as they do
 * to someone's typing. The one thing it sends that a typed row does not is `viaAi`, which
 * is how a photographed row comes to be paid at the camera rate instead of the typing one.
 */
export function photoDraftToRowInput(draft: CatalogPhotoDraft, overrides: Partial<CatalogRowDraft> = {}): CatalogRowDraft {
  // The word's details first, then anything else the photo answered: a value the
  // typist edited in the form arrives through `overrides`, which wins.
  const attributes: Record<string, string> = { ...draft.other };
  for (const field of draft.fields) {
    const value = (field.value ?? "").trim();
    if (value) attributes[field.key] = value;
  }
  return {
    name: overrides.name ?? draft.name,
    brand: overrides.brand ?? draft.brand,
    category: overrides.category ?? draft.categoryId,
    barcode: overrides.barcode ?? draft.barcode,
    imageUrl: overrides.imageUrl ?? "",
    defaultWarranty: overrides.defaultWarranty ?? draft.warranty,
    requiresImei: overrides.requiresImei ?? draft.requiresImei,
    attributes: { ...attributes, ...(overrides.attributes ?? {}) },
    // A photo shows one carton; the run beside it is the typist's to say. Left out when nothing was
    // tapped, so a batch that never touched the chips files no variants rather than emptying them.
    ...(overrides.sizeOptions?.length ? { sizeOptions: overrides.sizeOptions } : {}),
    ...(overrides.colourOptions?.length ? { colourOptions: overrides.colourOptions } : {}),
    viaAi: true,
  };
}

export interface CatalogRowQuery {
  section?: string;
  /** One shelf word's id: the desk tree's second level. Matches rows on the word's name. */
  category?: string;
  /** `pending`, `approved`, `rejected`, a comma list, or empty for every state. */
  review?: string;
  mine?: boolean;
  search?: string;
  page?: number;
  pageSize?: number;
}

export async function fetchCatalogRows(query: CatalogRowQuery = {}): Promise<CatalogRowPage> {
  const pageSize = query.pageSize ?? CATALOG_TABLE_PAGE_SIZE;
  const page = query.page ?? 1;
  const body = await getApiClient().get<Record<string, unknown>>(ROWS_PATH, {
    query: {
      section: query.section,
      category: query.category || undefined,
      review_status: query.review,
      mine: query.mine ? "1" : undefined,
      search: query.search,
      page,
      page_size: pageSize,
    },
  });
  const results = Array.isArray(body.results) ? body.results : [];
  return {
    rows: results.map(fromApiCatalogRow),
    total: typeof body.count === "number" ? body.count : results.length,
    page,
    pageSize,
  };
}

/** What a half-filled form would collide with, on each of the two grounds. */
export interface CatalogClashAnswer {
  name: CatalogDraftClash | null;
  barcode: CatalogDraftClash | null;
}

/**
 * Ask the duplicate guard itself, while the typist is still typing.
 *
 * Read-only, and it answers from the same rule a filing is refused by. A client-side
 * comparison of brand and name would be a second identity — the kind that says "clear" in the
 * form and then refuses the row, which is what the shape round trip taught us about.
 */
export async function fetchCatalogClash(input: {
  name: string;
  brand?: string;
  barcode?: string;
  exclude?: string;
}): Promise<CatalogClashAnswer> {
  const body = await getApiClient().get<Record<string, unknown>>(CLASH_PATH, {
    query: {
      name: input.name,
      brand: input.brand || undefined,
      barcode: input.barcode || undefined,
      exclude: input.exclude || undefined,
    },
  });
  return { name: fromApiClash(body?.name), barcode: fromApiClash(body?.barcode) };
}

/** One brand the catalogue already holds, and how many rows wear it. */
export interface CatalogBrandSuggestion {
  brand: string;
  count: number;
}

/**
 * Ask which brands the catalogue already carries, while the brand box is being typed into.
 *
 * The typist taps a spelling the book already uses instead of adding a fourth one, which is what
 * splits one maker into three filters in a shop. The answer is scoped server-side to the verticals
 * this account files, and it counts rows no lead has published yet — the ones a teammate typed this
 * morning and the next typist is about to type again.
 */
export async function fetchCatalogBrands(input: {
  q?: string;
  section?: string;
}): Promise<CatalogBrandSuggestion[]> {
  const body = await getApiClient().get<Record<string, unknown>>(BRANDS_PATH, {
    query: { q: input.q || undefined, section: input.section || undefined },
  });
  const rows = Array.isArray(body?.brands) ? body.brands : [];
  return rows.slice(0, 8).map((entry) => {
    const row = (entry || {}) as Record<string, unknown>;
    return {
      brand: typeof row.brand === "string" ? row.brand : "",
      count: numOf(row.count),
    };
  }).filter((entry) => entry.brand);
}

/** One size (or colour) the catalogue already files, and how many rows carry it. */
export interface CatalogVariantSuggestion {
  value: string;
  count: number;
}

/**
 * Ask which sizes or colours this vertical already files, while the chip box is being typed into.
 *
 * A bucket written four ways becomes four shelves in every shop that tapped the row in, so the box
 * offers the spellings in use and a tap reuses one. Like brands, the answer counts rows still
 * waiting on a lead — a teammate's `30L` typed this morning is exactly the size being retyped.
 */
export async function fetchCatalogVariants(input: {
  kind: "size" | "colour";
  q?: string;
  section?: string;
}): Promise<CatalogVariantSuggestion[]> {
  const body = await getApiClient().get<Record<string, unknown>>(VARIANTS_PATH, {
    query: {
      kind: input.kind, q: input.q || undefined, section: input.section || undefined,
    },
  });
  const rows = Array.isArray(body?.variants) ? body.variants : [];
  return rows.slice(0, 6).map((entry) => {
    const row = (entry || {}) as Record<string, unknown>;
    return {
      value: typeof row.value === "string" ? row.value : "",
      count: numOf(row.count),
    };
  }).filter((entry) => entry.value);
}

/** One warranty the catalogue already promises, and how many rows carry it. */
export interface CatalogWarrantySuggestion {
  warranty: string;
  count: number;
}

/**
 * Ask which warranties this vertical already promises, while the warranty box is typed into.
 *
 * The book holds one promise written two ways — `12 months warranty` on most rows, `1 year warranty`
 * on a few — so the box offers the wording in use and a tap reuses it. Four at most, and a guarantee
 * nobody has filed is still typeable: the length a merchant promises is theirs to decide.
 */
export async function fetchCatalogWarranties(input: {
  q?: string;
  section?: string;
}): Promise<CatalogWarrantySuggestion[]> {
  const body = await getApiClient().get<Record<string, unknown>>(WARRANTIES_PATH, {
    query: { q: input.q || undefined, section: input.section || undefined },
  });
  const rows = Array.isArray(body?.warranties) ? body.warranties : [];
  return rows.slice(0, 4).map((entry) => {
    const row = (entry || {}) as Record<string, unknown>;
    return {
      warranty: typeof row.warranty === "string" ? row.warranty : "",
      count: numOf(row.count),
    };
  }).filter((entry) => entry.warranty);
}

/**
 * One maker the vocabulary table holds, and how many rows already stand on it.
 *
 * Different from `CatalogBrandSuggestion`, which counts the spellings typed onto rows. This is the list
 * a row can *link* to: choosing a maker here is what lets a shop filter "TVS parts", and a spelling that
 * is not filed is only text on one row.
 */
export interface CatalogMaker {
  id: string;
  name: string;
  brandType: string;
  rows: number;
  /** Who settled the kind, empty when nobody has. A backfilled maker defaults to `genuine` — the
   *  blank is the list a lead works, not a missing value. Optional because a sheet's reference tabs
   *  carry the name and the count only. */
  typeSetBy?: string;
}

/**
 * What a maker can be called, and the only names the desk offers.
 *
 * These five are the backend `Brand.TYPE_CHOICES` written down once so a selector cannot invent a sixth:
 * a kind no filter knows is a value that reads as "unset" everywhere else. Keep this list and that
 * tuple in step — adding a kind is a migration plus these words, not a new option on a dropdown.
 */
export const MAKER_KINDS = ["genuine", "aftermarket", "copy", "universal", "unbranded"] as const;
export type CatalogMakerKind = (typeof MAKER_KINDS)[number];

function makerOf(entry: unknown): CatalogMaker | null {
  const row = (entry || {}) as Record<string, unknown>;
  const name = stringOr(row.name);
  return name ? {
    id: stringOr(row.id), name,
    brandType: stringOr(row.brand_type ?? row.brandType), rows: numOf(row.rows),
    typeSetBy: stringOr(row.typeSetBy ?? row.type_set_by),
  } : null;
}

/**
 * The makers list, a page at a time — the desk a lead works rather than the box a typist types into.
 *
 * A maker autocomplete stops at twelve names on purpose. This one says how many there are, because
 * settling what kind of maker each one is has a finish line: a desk that cannot tell "all 29 judged"
 * from "the first 12 of a hundred" has no way to know it is done.
 */
export async function listCatalogMakers(
  query: { q?: string; page?: number } = {},
): Promise<{ makers: CatalogMaker[]; total: number; page: number }> {
  const page = query.page ?? 1;
  const body = await getApiClient().get<Record<string, unknown>>(MAKERS_PATH, {
    query: { q: query.q || undefined, page },
  });
  const results = listOf(body?.results);
  const makers = results.map(makerOf).filter((maker): maker is CatalogMaker => maker !== null);
  return {
    makers,
    total: typeof body?.count === "number" ? body.count : results.length,
    page,
  };
}

/**
 * Lead only: say what kind of maker this is — genuine, aftermarket, copy, universal, or unbranded.
 *
 * The kind of nothing else. A name is the spelling every row's free-text brand still carries, so
 * renaming a maker is a merge with its own rules and has no door here. The server stamps who settled
 * the answer and when, which is the whole reason a till can be told what the box promised.
 */
export async function settleCatalogMakerKind(id: string, kind: CatalogMakerKind): Promise<CatalogMaker> {
  const body = await getApiClient().patch<Record<string, unknown>>(
    `${MAKERS_PATH}${encodeURIComponent(id)}/`, { brandType: kind },
  );
  const maker = makerOf(body);
  // A reply with no name is a server whose shape changed under us, not a maker the desk can list.
  if (!maker) throw new Error("The maker came back without a name.");
  return maker;
}

/** The five kinds a fitment branch may be, exactly as ``FitmentTarget.TYPE_CHOICES`` spells them. */
export const FITMENT_KINDS = ["make", "model", "engine", "device", "other"] as const;
export type CatalogFitmentKind = (typeof FITMENT_KINDS)[number];

/**
 * Lead only: file one branch of the fits tree — a make, a model under a make, an engine under a model.
 *
 * ``section`` is not optional and is never sent blank. A target with no vertical answers the unfiltered
 * read and no lane's list, so a filing that omits it makes a word every picker walks past; the door
 * refuses it and this adapter refuses to offer it. ``parent`` is the branch opened in the desk, and
 * absent means the top of the tree.
 *
 * Nothing here deletes or renames. A branch retired by hand takes every product's claim with it, and a
 * renamed branch rewrites the answer every shop has already repeated to a customer.
 */
export async function createCatalogFitment(input: {
  name: string;
  kind: CatalogFitmentKind;
  section: string;
  parent?: string | null;
}): Promise<CatalogFitment> {
  const body = await getApiClient().post<Record<string, unknown>>(FITMENTS_PATH, {
    name: input.name,
    target_type: input.kind,
    section: input.section,
    ...(input.parent ? { parent: input.parent } : {}),
  });
  // ``fitsOf`` is the mapper the tree read already uses, so a filed branch arrives in the same shape
  // the desk lists it in rather than needing a second reader of the same payload.
  const [fit] = fitsOf([body]);
  if (!fit) throw new Error("The fit came back without a name.");
  return fit;
}

/**
 * One branch of the fitment tree, as the desk names a claim.
 *
 * The type lives with the app's shared types because the merchant's picker reads the same payload: a fit
 * a lead files here is the words a rep sees on a card, so there is one shape for it, and this module is
 * where the desk's own reads hand it out.
 */
export type { CatalogFitment };

/**
 * Ask which fits are filed, for the picker a curator claims a row against.
 *
 * Send `section` for one vertical's tree, `parent` to walk one level under a branch, or `q` to search
 * names. A lane this account cannot file answers 403 rather than empty, because "nobody filed fits there"
 * and "this is not yours" are different instructions to follow.
 */
export async function fetchCatalogFitments(input: {
  q?: string;
  section?: string;
  parent?: string;
  kind?: string;
} = {}): Promise<CatalogFitment[]> {
  const body = await getApiClient().get<Record<string, unknown>>(FITMENTS_PATH, {
    query: {
      q: input.q || undefined,
      section: input.section || undefined,
      parent: input.parent || undefined,
      target_type: input.kind || undefined,
    },
  });
  return fitsOf(body?.results).slice(0, 40);
}

export async function createCatalogRow(draft: CatalogRowDraft): Promise<CatalogRow> {
  const body = await getApiClient().post<unknown>(ROWS_PATH, draft);
  return fromApiCatalogRow(body);
}

/** The row a duplicate warning points at, read by itself so the desk can open it. */
export async function fetchCatalogRow(id: string): Promise<CatalogRow> {
  const body = await getApiClient().get<unknown>(`${ROWS_PATH}${encodeURIComponent(id)}/`);
  return fromApiCatalogRow(body);
}

export async function updateCatalogRow(id: string, draft: Partial<CatalogRowDraft>): Promise<CatalogRow> {
  const body = await getApiClient().patch<unknown>(`${ROWS_PATH}${encodeURIComponent(id)}/`, draft);
  return fromApiCatalogRow(body);
}

/** Switches the row off and keeps it: this never deletes a catalogue row. */
export async function retireCatalogRow(id: string): Promise<void> {
  await getApiClient().del(`${ROWS_PATH}${encodeURIComponent(id)}/`);
}

export async function publishCatalogRow(id: string): Promise<CatalogRow> {
  const body = await getApiClient().post<unknown>(`${ROWS_PATH}${encodeURIComponent(id)}/publish/`);
  return fromApiCatalogRow(body);
}

export async function rejectCatalogRow(id: string): Promise<CatalogRow> {
  const body = await getApiClient().post<unknown>(`${ROWS_PATH}${encodeURIComponent(id)}/reject/`);
  return fromApiCatalogRow(body);
}

export async function restoreCatalogRow(id: string): Promise<CatalogRow> {
  const body = await getApiClient().post<unknown>(`${ROWS_PATH}${encodeURIComponent(id)}/restore/`);
  return fromApiCatalogRow(body);
}

export async function fetchCatalogEdits(query: { days?: number; user?: string; row?: string } = {}): Promise<CatalogEditEntry[]> {
  const body = await getApiClient().get<{ edits?: unknown[] }>(EDITS_PATH, {
    query: { days: query.days ?? 7, user: query.user, row: query.row },
  });
  return (body?.edits ?? []).map(fromApiEdit);
}

/**
 * A shop's question about a size or colour the catalogue never filed.
 *
 * One line here is one thing to file, not one shout: four shops carrying the same unfiled 20L are
 * 20L added once. `shops`/`shopNames` are how a lead sees four trades wanting it rather than one rep
 * asking twice, and `askIds` is what the resolve call sends back — the desk never picks which of the
 * merged requests to close, because closing one and leaving its twin open would tell half the shops
 * that nothing happened.
 *
 * `value` is the shop's own spelling, kept as typed. It is the evidence the next filing decision is
 * made from, and the reason a line can read "lita 60" while the size gets filed as 60L.
 */
export type CatalogAskStatus = "open" | "answered" | "refused";
export type CatalogAskDecision = Exclude<CatalogAskStatus, "open">;
export type CatalogVariantKind = "size" | "colour";

export interface CatalogAsk {
  rowId: string;
  rowName: string;
  sectionKey: string;
  kind: CatalogVariantKind;
  value: string;
  /** Every spelling the shops typed that folded onto this line, so a chip can be found by its own text. */
  spellings: string[];
  shops: number;
  /** Which shops asked, so the shop's own screen can hide the lines that belong to a rival trade. */
  shopIds: string[];
  shopNames: string[];
  askIds: string[];
  askedAt?: string;
  status: CatalogAskStatus;
  resolvedBy: string;
  resolvedAt?: string;
  note: string;
}

/** What a decision came back as: the asks this call closed, and the ids somebody else got to first. */
export interface CatalogAskResolution {
  decision: CatalogAskDecision | "";
  /** Carries the answer as the server wrote it, so the desk shows the lead's words and not a guess. */
  resolved: {
    kind: CatalogVariantKind;
    value: string;
    state: CatalogAskStatus;
    note: string;
    resolvedBy: string;
    resolvedAt?: string;
  }[];
  skipped: string[];
}

function askStatusOf(value: unknown): CatalogAskStatus {
  const status = stringOr(value, "open");
  return status === "answered" || status === "refused" ? status : "open";
}

function fromApiAsk(raw: unknown): CatalogAsk {
  const row = isRecord(raw) ? raw : {};
  return {
    rowId: stringOr(row.rowId),
    rowName: stringOr(row.rowName),
    sectionKey: stringOr(row.sectionKey),
    kind: stringOr(row.kind) === "colour" ? "colour" : "size",
    value: stringOr(row.value),
    // A served line always carries its spellings; one typed by hand in a test or an older reply falls
    // back to the single value rather than reading as a size nobody spelled.
    spellings: (Array.isArray(row.spellings) ? row.spellings : [row.value])
      .map((spelling) => stringOr(spelling)).filter(Boolean),
    shops: numOf(row.shops, 1),
    shopIds: (Array.isArray(row.shopIds) ? row.shopIds : [])
      .map((id) => stringOr(id)).filter(Boolean),
    shopNames: (Array.isArray(row.shopNames) ? row.shopNames : [])
      .map((name) => stringOr(name)).filter(Boolean),
    askIds: (Array.isArray(row.askIds) ? row.askIds : []).map((id) => stringOr(id)).filter(Boolean),
    askedAt: optionalString(row.askedAt),
    status: askStatusOf(row.status),
    resolvedBy: stringOr(row.resolvedBy),
    resolvedAt: optionalString(row.resolvedAt),
    note: stringOr(row.note),
  };
}

/** Lead only: the queue of things shops are carrying that the catalogue has never offered. */
export async function fetchCatalogAsks(
  query: { status?: CatalogAskStatus | "all" | ""; row?: string } = {},
): Promise<CatalogAsk[]> {
  const body = await getApiClient().get<{ asks?: unknown[] }>(ASKS_PATH, {
    query: { status: query.status || undefined, row: query.row || undefined },
  });
  return (body?.asks ?? []).map(fromApiAsk);
}

/**
 * What this shop asked the catalogue, in every state, read through the same grouping the lead's desk
 * uses. The merchant's own door takes no shop argument — the server answers about the shops whoever is
 * asking belongs to — so a caller holding several filters the lines by `shopIds` itself.
 */
export async function fetchMyCatalogAsks(): Promise<CatalogAsk[]> {
  const body = await getApiClient().get<{ asks?: unknown[] }>(`${ASKS_PATH}mine/`);
  return (body?.asks ?? []).map(fromApiAsk);
}

/**
 * Answer or refuse one desk line.
 *
 * Three refusals live behind this door, and each arrives as a sentence meant for a person: a line
 * marked answered while the catalogue still has no such size, a refusal with no reason, and a lead
 * who does not lead that vertical. None is rewritten here — the server's own words are what explain
 * the rule, and paraphrasing them is how a screen ends up describing a door it does not own.
 */
export async function resolveCatalogAsks(input: {
  askIds: string[];
  decision: CatalogAskDecision;
  note?: string;
}): Promise<CatalogAskResolution> {
  const body = await getApiClient().post<Record<string, unknown>>(`${ASKS_PATH}resolve/`, {
    askIds: input.askIds,
    decision: input.decision,
    note: (input.note ?? "").trim(),
  });
  const resolved = Array.isArray(body?.resolved) ? body.resolved : [];
  return {
    decision: body?.decision === "answered" || body?.decision === "refused" ? body.decision : "",
    resolved: resolved.map((raw) => {
      const reply = isRecord(raw) ? raw : {};
      return {
        kind: stringOr(reply.kind) === "colour" ? "colour" as const : "size" as const,
        value: stringOr(reply.value),
        state: askStatusOf(reply.state),
        note: stringOr(reply.note),
        resolvedBy: stringOr(reply.resolvedBy),
        resolvedAt: optionalString(reply.resolvedAt),
      };
    }),
    skipped: (Array.isArray(body?.skipped) ? body.skipped : []).map((id) => stringOr(id)),
  };
}

/**
 * Which side of the judgement a fit claim sits on. `all` is the desk's own word for "show me both",
 * which is what a curator re-opening a decision needs; the server never serves it as a state.
 */
export type CatalogClaimState = "unverified" | "verified" | "all";

/**
 * One "this part fits that", as the desk has to judge it: the part, its maker, and the whole branch.
 *
 * `fitPath` is served already joined because a bare model name is not an answer — Toyota filed `GL`
 * and Mercedes filed `GL`, and the person checking a brake shoe has to know which one was claimed.
 */
export interface CatalogFitmentClaim {
  id: string;
  rowId: string;
  rowName: string;
  name: string;
  brand: string;
  sectionKey: string;
  categoryName: string;
  targetId: string;
  targetName: string;
  targetType: string;
  fitPath: string;
  note: string;
  verified: boolean;
  claimedAt?: string;
  reviewStatus: string;
  isActive: boolean;
}

function claimOf(raw: unknown): CatalogFitmentClaim {
  const row = isRecord(raw) ? raw : {};
  return {
    id: stringOr(row.id),
    rowId: stringOr(row.rowId),
    rowName: stringOr(row.rowName),
    name: stringOr(row.name),
    brand: stringOr(row.brand),
    sectionKey: stringOr(row.sectionKey),
    categoryName: stringOr(row.categoryName),
    targetId: stringOr(row.targetId),
    targetName: stringOr(row.targetName),
    targetType: stringOr(row.targetType),
    fitPath: stringOr(row.fitPath) || stringOr(row.targetName),
    note: stringOr(row.note),
    verified: booleanOr(row.verified),
    claimedAt: optionalString(row.claimedAt),
    reviewStatus: stringOr(row.reviewStatus),
    isActive: booleanOr(row.isActive, true),
  };
}

/**
 * The fits waiting to be checked, the ones already settled, or one row's claims.
 *
 * The queue is narrowed to the verticals this account reads, server-side; `unverified` comes back with
 * it so the panel's headline number and the list under it are counted by the same rule.
 */
export async function fetchCatalogFitmentClaims(
  query: { status?: CatalogClaimState; section?: string; row?: string } = {},
): Promise<{ claims: CatalogFitmentClaim[]; unverified: number }> {
  const body = await getApiClient().get<{ claims?: unknown[]; unverified?: unknown }>(CLAIMS_PATH, {
    query: {
      status: query.status || undefined,
      section: query.section || undefined,
      row: query.row || undefined,
    },
  });
  return {
    claims: (body?.claims ?? []).map(claimOf),
    unverified: numOf(body?.unverified),
  };
}

/**
 * Confirm a fit, or send it back to the queue — and the sentence that qualifies it if the fit is only
 * true for the front axle. The row itself is not touched: this is a judgement about a pair, not a
 * re-publish, and the server writes who made it and when into the catalogue's own trail.
 */
export async function verifyCatalogFitmentClaim(
  id: string, input: { verified: boolean; note?: string },
): Promise<CatalogFitmentClaim> {
  const payload: Record<string, unknown> = { verified: input.verified };
  // An absent note is not an empty note: the qualifier a typist filed ("front only") survives a
  // curator who only came to confirm the fit, and clearing it stays a deliberate sentence.
  if (typeof input.note === "string") payload.note = input.note.trim();
  const body = await getApiClient().post<Record<string, unknown>>(
    `${CLAIMS_PATH}${id}/verify/`, payload,
  );
  return claimOf(body);
}

/**
 * What the platform owes its typists. 10,000 TZS per 100 products a lead accepted, so a row
 * typed by hand carries 100 — and a row read off a photo carries half, because the platform
 * paid for the model call that produced it. Only the server decides either number, which is
 * why no call below ever sends an amount.
 */
export type PayoutStatus = "open" | "paid" | "void";

export interface PayoutRate {
  bundleRows: number;
  bundleAmount: number;
  rowValue: number;
  aiBundleAmount: number;
  aiRowValue: number;
  currency: string;
}

export interface PayoutPerson {
  earner: string;
  earnerEmail: string;
  filed: number;
  filedAi: number;
  accepted: number;
  waitingReview: number;
  turnedDown: number;
  open: number;
  /** Split by rate, because a bundle of photo rows settles for less than one of typed rows. */
  openAi: number;
  openManual: number;
  paid: number;
  void: number;
  openAmount: number;
  paidAmount: number;
  voidAmount: number;
  bundlesReady: number;
  waitingRows: number;
  nextBundleIn: number;
}

export interface PayoutCredit {
  id: string;
  earner: string;
  earnerEmail: string;
  amount: number;
  currency: string;
  status: PayoutStatus;
  masterProductId: string;
  rowName: string;
  /** True when this row came off a photo, i.e. when it was priced at the camera rate. */
  viaAi: boolean;
  filedAt?: string;
  decidedAt?: string;
  decidedByEmail: string;
  paidAt?: string;
  paymentReference: string;
  voidReason: string;
}

export interface PayoutBoard {
  people: PayoutPerson[];
  credits: PayoutCredit[];
  rate: PayoutRate;
}

/** A whole team, or one person's own `me` line: the board shape is shared on purpose. */
export interface PayoutTally {
  me: PayoutPerson;
  credits: PayoutCredit[];
  rate: PayoutRate;
}

export interface PayoutReceipt {
  rows: number;
  amount: number;
  currency: string;
  reference: string;
  leftWaiting: number;
}

function numOf(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function payoutStatusOf(value: unknown): PayoutStatus {
  const status = stringOr(value, "open");
  return status === "paid" || status === "void" ? status : "open";
}

function fromApiPayoutPerson(raw: unknown): PayoutPerson {
  const row = isRecord(raw) ? raw : {};
  return {
    earner: stringOr(row.earner),
    earnerEmail: stringOr(row.earnerEmail),
    filed: numOf(row.filed),
    filedAi: numOf(row.filedAi),
    accepted: numOf(row.accepted),
    waitingReview: numOf(row.waitingReview),
    turnedDown: numOf(row.turnedDown),
    open: numOf(row.open),
    openAi: numOf(row.openAi),
    openManual: numOf(row.openManual),
    paid: numOf(row.paid),
    void: numOf(row.void),
    openAmount: numOf(row.openAmount),
    paidAmount: numOf(row.paidAmount),
    voidAmount: numOf(row.voidAmount),
    bundlesReady: numOf(row.bundlesReady),
    waitingRows: numOf(row.waitingRows),
    nextBundleIn: numOf(row.nextBundleIn),
  };
}

function fromApiPayoutCredit(raw: unknown): PayoutCredit {
  const row = isRecord(raw) ? raw : {};
  return {
    id: stringOr(row.id),
    earner: stringOr(row.earner),
    earnerEmail: stringOr(row.earnerEmail),
    amount: numOf(row.amount),
    currency: stringOr(row.currency, "TZS"),
    status: payoutStatusOf(row.status),
    masterProductId: stringOr(row.masterProductId),
    rowName: stringOr(row.rowName),
    viaAi: booleanOr(row.viaAi, false),
    filedAt: optionalString(row.filedAt),
    decidedAt: optionalString(row.decidedAt),
    decidedByEmail: stringOr(row.decidedByEmail),
    paidAt: optionalString(row.paidAt),
    paymentReference: stringOr(row.paymentReference),
    voidReason: stringOr(row.voidReason),
  };
}

function fromApiPayoutRate(raw: unknown): PayoutRate {
  const rate = isRecord(raw) ? raw : {};
  return {
    bundleRows: numOf(rate.bundleRows, 100),
    bundleAmount: numOf(rate.bundleAmount, 10000),
    rowValue: numOf(rate.rowValue, 100),
    aiBundleAmount: numOf(rate.aiBundleAmount, 5000),
    aiRowValue: numOf(rate.aiRowValue, 50),
    currency: stringOr(rate.currency, "TZS"),
  };
}

export async function fetchPayoutBoard(
  query: { days?: number; user?: string; status?: string } = {},
): Promise<PayoutBoard> {
  const body = await getApiClient().get<Record<string, unknown>>(CREDITS_PATH, {
    query: { days: query.days, user: query.user, status: query.status },
  });
  const people = Array.isArray(body?.people) ? body.people : [];
  const credits = Array.isArray(body?.credits) ? body.credits : [];
  return {
    people: people.map(fromApiPayoutPerson),
    credits: credits.map(fromApiPayoutCredit),
    rate: fromApiPayoutRate(body?.rate),
  };
}

/**
 * Settle one person's work. `final` is the only way below a bundle goes through, and
 * it exists for the day someone leaves: rows that will never reach 50 should be paid
 * rather than owed forever.
 */
/**
 * The signed-in typist's own tally, for the desk they file from.
 *
 * There is deliberately no person in the arguments: the server answers about whoever
 * holds the token, so a desk cannot be pointed at a colleague's earnings. Same shapes
 * as the payout board, which means the figure a typist reads is the figure the owner
 * pays — one query, not two copies of a rule.
 */
export async function fetchMyPayoutTally(query: { days?: number } = {}): Promise<PayoutTally> {
  const body = await getApiClient().get<Record<string, unknown>>(`${CREDITS_PATH}mine/`, {
    query: { days: query.days },
  });
  const credits = Array.isArray(body?.credits) ? body.credits : [];
  return {
    me: fromApiPayoutPerson(body?.me),
    credits: credits.map(fromApiPayoutCredit),
    rate: fromApiPayoutRate(body?.rate),
  };
}

export async function payCatalogCredits(input: {
  earner: string;
  reference: string;
  rows?: number;
  final?: boolean;
}): Promise<PayoutReceipt> {
  const body = await getApiClient().post<Record<string, unknown>>(`${CREDITS_PATH}pay/`, {
    earner: input.earner,
    reference: input.reference,
    rows: input.rows,
    final: input.final || undefined,
  });
  return {
    rows: numOf(body?.rows),
    amount: numOf(body?.amount),
    currency: stringOr(body?.currency, "TZS"),
    reference: stringOr(body?.reference),
    leftWaiting: numOf(body?.leftWaiting),
  };
}
