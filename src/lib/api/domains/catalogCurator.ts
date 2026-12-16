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
import { booleanOr, optionalString, stringOr, isRecord } from "./catalog";

const SECTIONS_PATH = "/api/v1/catalog/sections/";
const CATEGORIES_PATH = "/api/v1/catalog/categories/";
const DRAFTS_PATH = "/api/v1/catalog/ai-draft/";
const ROWS_PATH = "/api/v1/catalog/master-products/";
const CLASH_PATH = "/api/v1/catalog/master-products/clash/";
const EDITS_PATH = "/api/v1/catalog/edits/";
const CREDITS_PATH = "/api/v1/catalog/credits/";

/** The backend's own page size for this table; the catalogue passes 200 rows. */
export const CATALOG_TABLE_PAGE_SIZE = 50;

export type CatalogReview = "pending" | "approved" | "rejected";
export type CatalogEditAction = "created" | "edited" | "published" | "rejected" | "retired" | "restored";

export interface CatalogSectionStat {
  key: string;
  name: string;
  nameSw: string;
  live: number;
  pending: number;
  canWrite: boolean;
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
    live: typeof row.live === "number" ? row.live : 0,
    pending: typeof row.pending === "number" ? row.pending : 0,
    canWrite: booleanOr(row.canWrite),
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

/** One size or colour a master row comes in, with the code printed on that variant.
 *
 * The code belongs to the entry rather than the row because a 1L and a 5L carton carry two
 * EANs, and a till that scans one has to sell the other by accident otherwise.
 */
export interface CatalogVariant {
  value: string;
  barcode: string;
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

/**
 * An option list as the server stores it, as rows a chip editor can render.
 *
 * Plain strings are accepted next to `{"value", "barcode"}` entries, and a NULL column — which
 * is what a row filed before variants has — reads as an empty list rather than something every
 * caller has to guard against.
 */
export function variantsOf(raw: unknown): CatalogVariant[] {
  if (!Array.isArray(raw)) return [];
  const out: CatalogVariant[] = [];
  for (const entry of raw) {
    const record = isRecord(entry) ? entry : null;
    const value = String(record ? record.value ?? "" : entry ?? "").trim().slice(0, 40);
    if (!value) continue;
    if (!out.some((item) => item.value.toLowerCase() === value.toLowerCase())) {
      out.push({ value, barcode: String(record ? record.barcode ?? "" : "").trim().slice(0, 100) });
    }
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
  };
}

export async function fetchCatalogSections(): Promise<CatalogSectionStat[]> {
  const body = await getApiClient().get<{ sections?: unknown[] }>(SECTIONS_PATH);
  return (body?.sections ?? []).map(fromApiSection);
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
  nameSw?: string;
  fields?: CatalogField[];
}): Promise<CatalogWord> {
  const body = await getApiClient().post<unknown>(CATEGORIES_PATH, {
    section: input.section,
    name: input.name,
    nameSw: input.nameSw ?? "",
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
    viaAi: true,
  };
}

export interface CatalogRowQuery {
  section?: string;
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
