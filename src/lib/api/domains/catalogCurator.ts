/**
 * Catalogue curation — the typing team's surface, not a merchant's picker.
 *
 * Endpoints, as the Django backend serves them:
 *   GET    /api/v1/catalog/sections/
 *   GET    /api/v1/catalog/categories/?section=food
 *   POST   /api/v1/catalog/categories/                       (lead)
 *   GET    /api/v1/catalog/master-products/?section&review_status&mine&search&page&page_size
 *   POST   /api/v1/catalog/master-products/
 *   PATCH  /api/v1/catalog/master-products/{id}/
 *   DELETE /api/v1/catalog/master-products/{id}/             (switches the row off)
 *   POST   /api/v1/catalog/master-products/{id}/publish|reject|restore/
 *   GET    /api/v1/catalog/edits/?days&user&row             (lead)
 *
 * Reads send snake_case query params, writes send camelCase bodies — the split
 * every domain module here uses. The one field a client never sends is a shelf
 * word: `category` is the id of a word a lead listed, because that word becomes a
 * real shelf inside a shop the moment their staff tap a row in.
 *
 * Nothing here says "make it live". `isActive` and `reviewStatus` come back as
 * read-only; publishing is a call of its own so the server can refuse a lead who
 * is approving their own typing, and name whoever did it.
 */
import { getApiClient } from "../index";
import { booleanOr, optionalString, stringOr, isRecord } from "./catalog";

const SECTIONS_PATH = "/api/v1/catalog/sections/";
const CATEGORIES_PATH = "/api/v1/catalog/categories/";
const ROWS_PATH = "/api/v1/catalog/master-products/";
const EDITS_PATH = "/api/v1/catalog/edits/";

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

export interface CatalogWord {
  id: string;
  name: string;
  nameSw: string;
  /** What a typist reads: "Mafuta ya Kupikia (Cooking Oil)". */
  label: string;
  rows: number;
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
    attributes: isRecord(row.attributes) ? (row.attributes as Record<string, string>) : {},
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
export async function addCatalogWord(input: { section: string; name: string; nameSw?: string }): Promise<CatalogWord> {
  const body = await getApiClient().post<unknown>(CATEGORIES_PATH, {
    section: input.section,
    name: input.name,
    nameSw: input.nameSw ?? "",
  });
  return fromApiWord(body);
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

export async function createCatalogRow(draft: CatalogRowDraft): Promise<CatalogRow> {
  const body = await getApiClient().post<unknown>(ROWS_PATH, draft);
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
