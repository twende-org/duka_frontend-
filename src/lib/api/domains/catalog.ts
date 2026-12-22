/**
 * Shared master catalog (tap-to-add) and per-unit IMEI tracking.
 *
 * Endpoints, as the Django backend actually serves them:
 *   GET  /api/v1/master-products/?shop_id&q&category&brand&niche&page&page_size
 *   POST /api/v1/products/tap-to-add/
 *   GET  /api/v1/products/{productId}/serials/?unitStatus&page&page_size
 *   POST /api/v1/products/{productId}/serials/
 *
 * Reads filter by `shop_id` (snake_case), writes carry `shopId` in the body —
 * the same split every other domain module uses. The catalog itself belongs to
 * no shop: `shopId` only annotates each row with `alreadyAdded`.
 */
import type {
  CatalogVariant, MasterCatalogProduct, Product, ProductSerial, ProductSerialStatus,
} from "@/types";
import { getApiClient } from "../index";
import { unwrapList } from "../client";
import { fromApiProduct } from "./products";
import type { SerialDeviceInput } from "../../serials";

const MASTER_PRODUCTS_PATH = "/api/v1/master-products/";
const TAP_TO_ADD_PATH = "/api/v1/products/tap-to-add/";
const PRODUCTS_PATH = "/api/v1/products/";

/** Picker page: the backend's own catalog page size, overridable by callers. */
const CATALOG_PAGE_SIZE = 24;
/** Serial lists are read whole: a phone shop needs every device on the shelf. */
const SERIALS_PAGE_SIZE = 200;
/** Safety net for a misbehaving `next` link. */
const MAX_PAGES = 50;

interface DrfPage<T> {
  count?: number;
  next?: string | null;
  results?: T[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function stringOr(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

export function booleanOr(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/**
 * An option list as the server stores it, as rows a chip can render.
 *
 * Plain strings are accepted next to `{"value", "barcode"}` entries, and a NULL column — which is
 * what a row filed before variants has — reads as an empty list rather than something every caller
 * has to guard against. Lives here because both doors read it: the typing desk that publishes a
 * list and the picker that taps one cannot afford two parsers that drift.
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

/** A list of plain words, emptied rather than thrown on when the server sent something else. */
function wordsOf(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map((value) => stringOr(value).trim()).filter(Boolean) : [];
}

/** legacyId first: it is the id every existing document and backlink uses. */
function appVisibleId(row: Record<string, unknown>): string {
  return stringOr(row.legacyId) || stringOr(row.id);
}

/** A foreign-key id, whether the serializer inlined it or sent the app-visible id. */
function refId(value: unknown): string {
  if (isRecord(value)) return stringOr(value.legacyId) || stringOr(value.id);
  return stringOr(value);
}

const SERIAL_STATUSES: ProductSerialStatus[] = [
  "in_stock",
  "sold",
  "reserved",
  "returned",
  "damaged",
];

/** DRF's `next` is absolute; the client only accepts relative paths. */
function relativePath(target: string): string {
  if (target.startsWith("/")) return target;
  try {
    const url = new URL(target, "http://localhost");
    return `${url.pathname}${url.search}`;
  } catch {
    return target;
  }
}

export function fromApiMasterProduct(raw: unknown): MasterCatalogProduct {
  const row = isRecord(raw) ? raw : {};
  return {
    id: appVisibleId(row),
    name: stringOr(row.name),
    brand: stringOr(row.brand),
    categoryName: stringOr(row.categoryName),
    niche: stringOr(row.niche, "electronics"),
    barcode: optionalString(row.barcode),
    imageUrl: optionalString(row.imageUrl),
    defaultWarranty: optionalString(row.defaultWarranty),
    requiresImei: booleanOr(row.requiresImei),
    attributes: isRecord(row.attributes) ? (row.attributes as Record<string, string>) : undefined,
    isVerified: booleanOr(row.isVerified, true),
    isActive: booleanOr(row.isActive, true),
    alreadyAdded: booleanOr(row.alreadyAdded),
    // Both spellings arrive depending on which door served the row; the picker reads one shape.
    sizes: variantsOf(row.sizeOptions ?? row.size_options),
    colours: variantsOf(row.colourOptions ?? row.colour_options),
    addedSizes: wordsOf(row.addedSizes),
    addedColours: wordsOf(row.addedColours),
    createdAt: row.createdAt as MasterCatalogProduct["createdAt"],
    updatedAt: row.updatedAt as MasterCatalogProduct["updatedAt"],
  };
}

export function fromApiSerial(raw: unknown): ProductSerial {
  const row = isRecord(raw) ? raw : {};
  const status = stringOr(row.status, "in_stock");
  return {
    id: appVisibleId(row),
    shopId: refId(row.shopId),
    productId: refId(row.productId),
    branchId: optionalString(refId(row.branchId)),
    imeiNumber: stringOr(row.imeiNumber),
    additionalImeiNumbers: Array.isArray(row.additionalImeiNumbers)
      ? row.additionalImeiNumbers.filter((value): value is string => typeof value === "string")
      : [],
    serialNumber: stringOr(row.serialNumber),
    status: SERIAL_STATUSES.includes(status as ProductSerialStatus)
      ? (status as ProductSerialStatus)
      : "in_stock",
    saleItemId: optionalString(row.saleItemId),
    notes: optionalString(row.notes),
    createdAt: row.createdAt as ProductSerial["createdAt"],
    updatedAt: row.updatedAt as ProductSerial["updatedAt"],
  };
}

export interface MasterCatalogSearchParams {
  shopId: string;
  q?: string;
  category?: string;
  brand?: string;
  /** One lane, exactly as the backend's single-value filter has always worked. */
  niche?: string;
  page?: number;
  pageSize?: number;
  signal?: AbortSignal;
}

export interface MasterCatalogPage {
  products: MasterCatalogProduct[];
  count: number;
  /** Page number for the next call, or null once the catalog is exhausted. */
  nextPage: number | null;
}

/**
 * One picker page. `shopId` does not filter rows — it annotates them with
 * `alreadyAdded`, so the merchant never taps a device twice.
 */
export async function searchMasterCatalog(
  params: MasterCatalogSearchParams
): Promise<MasterCatalogPage> {
  const page = Math.max(1, Math.floor(params.page || 1));
  const body = await getApiClient().get<DrfPage<unknown>>(MASTER_PRODUCTS_PATH, {
    query: {
      shop_id: params.shopId,
      q: params.q?.trim() || undefined,
      category: params.category || undefined,
      brand: params.brand || undefined,
      niche: params.niche || undefined,
      page,
      page_size: params.pageSize ?? CATALOG_PAGE_SIZE,
    },
    signal: params.signal,
  });
  const results = unwrapList<unknown>(body).map(fromApiMasterProduct);
  return {
    products: results,
    count: typeof body?.count === "number" ? body.count : results.length,
    nextPage: body?.next ? page + 1 : null,
  };
}

export interface CatalogFacet {
  name: string;
  /** Swahili shelf label from `CatalogCategory.name_sw`; "" when unlisted. */
  nameSw: string;
  count: number;
}

/** One catalogue vertical the shop was placed in, from `CatalogSection`. */
export interface CatalogLane {
  key: string;
  name: string;
  nameSw: string;
}

export interface CatalogFacets {
  categories: CatalogFacet[];
  brands: CatalogFacet[];
  /** Empty when the shop's setup picks match no vertical — that is browse-everything. */
  lanes: CatalogLane[];
  /** Rows filed in those lanes, so an empty picker can say why it is empty. */
  rows: number;
}

/**
 * The picker's filter rails, counted over the whole lane the shop browses.
 * Counts ignore the selected category/brand so the rail stays complete while a
 * pill is on.
 */
export async function getCatalogFacets(params: {
  shopId: string;
  niche?: string;
  signal?: AbortSignal;
}): Promise<CatalogFacets> {
  const body = await getApiClient().get<Record<string, unknown>>(`${MASTER_PRODUCTS_PATH}facets/`, {
    query: { shop_id: params.shopId, niche: params.niche || undefined },
    signal: params.signal,
  });
  const facetRow = (raw: unknown): CatalogFacet | null => {
    if (!isRecord(raw)) return null;
    const name = stringOr(raw.name);
    if (!name) return null;
    return {
      name,
      nameSw: stringOr(raw.nameSw),
      count: typeof raw.count === "number" ? raw.count : 0,
    };
  };
  const rows = (key: "categories" | "brands"): CatalogFacet[] =>
    (Array.isArray(body?.[key]) ? (body[key] as unknown[]) : [])
      .map(facetRow)
      .filter((row): row is CatalogFacet => row !== null);

  const lanes = (Array.isArray(body?.lanes) ? (body.lanes as unknown[]) : [])
    .filter(isRecord)
    .map((lane) => ({ key: stringOr(lane.key), name: stringOr(lane.name), nameSw: stringOr(lane.nameSw) }))
    .filter((lane) => lane.key);

  return {
    categories: rows("categories"),
    brands: rows("brands"),
    lanes,
    rows: typeof body?.rows === "number" ? body.rows : 0,
  };
}

export interface TapToAddLine {
  masterProductId: string;
  /**
   * The chip the rep chose. Omitted for a row that offers no sizes, and for a shop that wants the
   * product whole; a value the row never listed is the escape hatch, which the server reports to
   * the lead rather than refusing.
   */
  variant?: { size?: string; colour?: string };
  buyingPrice?: number;
  sellingPrice?: number;
  wholesalePrice?: number;
  /** Omit when `serialItems` carry the count: one device is one unit. */
  quantity?: number;
  publishToDirectory?: boolean;
  /** One entry per physical device, each with its primary and extra IMEIs. */
  serialItems?: SerialDeviceInput[];
  /** Legacy flat intake: every entry is a separate single-IMEI device. */
  imeiNumbers?: string[];
}

/** What the server says a tap did, so the picker can report it back in one line. */
export interface TapToAddSummary {
  added: number;
  restocked: number;
  /**
   * Sizes this shop stocks that the catalogue has never filed. `state` is what the rep is owed:
   * "open" means a lead has been told and nobody has decided, and a decided one carries the lead's
   * own `note` — the reason the platform will not file that size. A tap that stays silent reads as
   * "nobody has got to it yet", which is how the same shop asks again next month.
   */
  requested: {
    product: string;
    kind: string;
    value: string;
    state: "open" | "answered" | "refused";
    note: string;
    resolvedBy: string;
  }[];
}

/** Keys are dropped when untouched, so a restock tap never zeroes a margin. */
function toTapToAddItem(line: TapToAddLine): Record<string, unknown> {
  const item: Record<string, unknown> = { masterProductId: line.masterProductId };
  const size = stringOr(line.variant?.size).trim();
  const colour = stringOr(line.variant?.colour).trim();
  if (size || colour) item.variant = { size, colour };
  if (line.buyingPrice !== undefined) item.buyingPrice = line.buyingPrice;
  if (line.sellingPrice !== undefined) item.sellingPrice = line.sellingPrice;
  if (line.wholesalePrice !== undefined) item.wholesalePrice = line.wholesalePrice;
  if (line.quantity !== undefined) item.quantity = line.quantity;
  if (line.publishToDirectory !== undefined) item.publishToDirectory = line.publishToDirectory;
  if (line.serialItems?.length) item.serialItems = line.serialItems;
  else if (line.imeiNumbers?.length) item.imeiNumbers = line.imeiNumbers;
  return item;
}

/**
 * Adds the whole selection in one call. The backend wraps the batch in a
 * transaction, so a rejected line leaves the shop exactly as it was and the
 * merchant gets one clean error instead of a half-built shelf.
 */
export async function tapToAddProducts(input: {
  shopId: string;
  branchId?: string | null;
  items: TapToAddLine[];
}): Promise<{ products: Product[]; summary: TapToAddSummary }> {
  const body = await getApiClient().post<{ products?: unknown; summary?: unknown }>(
    TAP_TO_ADD_PATH,
    {
      shopId: input.shopId,
      branchId: input.branchId || undefined,
      items: input.items.map(toTapToAddItem),
    }
  );
  const rows = Array.isArray(body?.products) ? body.products : [];
  const summary = isRecord(body?.summary) ? body.summary : {};
  const asked = Array.isArray(summary.requested) ? summary.requested : [];
  return {
    products: rows.map(fromApiProduct),
    summary: {
      added: typeof summary.added === "number" ? summary.added : rows.length,
      restocked: typeof summary.restocked === "number" ? summary.restocked : 0,
      requested: asked.map((entry) => {
        const ask = isRecord(entry) ? entry : {};
        return {
          product: stringOr(ask.product),
          kind: stringOr(ask.kind, "size"),
          value: stringOr(ask.value),
          // Anything that is not a decision the lead recorded reads as the question still waiting.
          state: ask.state === "answered" || ask.state === "refused" ? ask.state : "open",
          note: stringOr(ask.note),
          resolvedBy: stringOr(ask.resolvedBy),
        };
      }),
    },
  };
}

/** Every in-stock unit of one product, walking DRF's page links. */
export async function getProductSerials(
  productId: string,
  options: { unitStatus?: ProductSerialStatus; signal?: AbortSignal } = {}
): Promise<ProductSerial[]> {
  const client = getApiClient();
  const collected: ProductSerial[] = [];
  let nextPath: string | null = `${PRODUCTS_PATH}${encodeURIComponent(productId)}/serials/`;
  let nextQuery: Record<string, string | number> | undefined = {
    page_size: SERIALS_PAGE_SIZE,
    ...(options.unitStatus ? { unitStatus: options.unitStatus } : {}),
  };
  for (let page = 0; nextPath && page < MAX_PAGES; page += 1) {
    const body = await client.get<DrfPage<unknown>>(nextPath, {
      query: nextQuery,
      signal: options.signal,
    });
    collected.push(...unwrapList<unknown>(body).map(fromApiSerial));
    nextPath = body?.next ? relativePath(body.next) : null;
    nextQuery = undefined;
  }
  return collected;
}

/**
 * Registers scanned units against an existing product — a wholesaler delivery,
 * a trade-in. `addToStock` raises `Inventory` by the same count unless turned
 * off, which is why the default is true.
 */
export async function addProductSerials(
  productId: string,
  input: { serialItems: SerialDeviceInput[]; branchId?: string | null; addToStock?: boolean }
): Promise<ProductSerial[]> {
  const body = await getApiClient().post<unknown>(
    `${PRODUCTS_PATH}${encodeURIComponent(productId)}/serials/`,
    {
      items: input.serialItems,
      branchId: input.branchId || undefined,
      addToStock: input.addToStock ?? true,
    }
  );
  return unwrapList<unknown>(body).map(fromApiSerial);
}

/**
 * Strips separators, collapses repeats, keeps input order — the same rules
 * `clean_imeis` applies server-side, so what the merchant sees counted is what
 * the backend counts.
 */
export function parseImeiInput(raw: string): string[] {
  const seen: string[] = [];
  for (const token of raw.split(/[\s,;]+/)) {
    const imei = token.trim();
    if (imei && !seen.includes(imei)) seen.push(imei);
  }
  return seen;
}
