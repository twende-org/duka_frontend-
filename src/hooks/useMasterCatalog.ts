import { useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCatalogFacets, searchMasterCatalog, tapToAddProducts,
} from "@/lib/api/domains/catalog";
import { fetchMyCatalogAsks, type CatalogAsk } from "@/lib/api/domains/catalogCurator";
import type { CatalogFacets, TapToAddLine } from "@/lib/api/domains/catalog";
import { inventoryKeys } from "./useInventory";
import { productsKeys } from "./useProducts";

export const catalogKeys = {
  all: ["master-catalog"] as const,
  lists: () => [...catalogKeys.all, "search"] as const,
  facets: (shopId: string | null) => [...catalogKeys.all, "facets", shopId] as const,
  // A function like its siblings: a plain `[...catalogKeys.all, …]` here runs while the object is
  // still being built, which is a reference to itself before it exists — the module never loads.
  myAsks: () => [...catalogKeys.all, "asks"] as const,
};

export interface CatalogFilter {
  shopId: string | null;
  q: string;
  category: string;
  brand: string;
  /**
   * One vertical of the tree the picker walks. It is only ever set to a lane the shop's own facet
   * read returned, and the backend filters the same `is_active` rows either way, so choosing a
   * branch narrows the browse instead of opening up catalogue the shop was never placed in.
   */
  niche?: string;
}

/**
 * One infinite feed of catalog rows for the picker. The whole filter set lives
 * in the key, so a new search or pill swap starts from page one instead of
 * appending to a stale result.
 *
 * Which lanes the shop may see is the backend's decision (it joins the shop's
 * own category picks against CatalogSection), so nothing here maps ids to
 * lanes any more — that mapping used to live in this file and needed an app
 * release for every vertical that got seeded.
 */
export function useMasterCatalog(
  filter: CatalogFilter,
  options: { pageSize?: number } = {}
) {
  return useInfiniteQuery({
    queryKey: [
      ...catalogKeys.lists(),
      filter.shopId,
      filter.q.trim().toLowerCase(),
      filter.niche ?? "",
      filter.category,
      filter.brand,
    ],
    queryFn: ({ pageParam, signal }) =>
      searchMasterCatalog({
        shopId: filter.shopId!,
        q: filter.q,
        niche: filter.niche || undefined,
        category: filter.category || undefined,
        brand: filter.brand || undefined,
        page: pageParam as number,
        pageSize: options.pageSize,
        signal,
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => lastPage.nextPage ?? undefined,
    enabled: !!filter.shopId,
    staleTime: 60_000,
  });
}

/**
 * Category and brand words for the lane the picker is browsing, counted over the
 * whole lane. Building the rails from the rows already fetched made them change
 * shape as the merchant scrolled and hid every word past the first pages.
 */
export function useCatalogFacets(shopId: string | null) {
  return useQuery<CatalogFacets>({
    queryKey: catalogKeys.facets(shopId),
    queryFn: () => getCatalogFacets({ shopId: shopId! }),
    enabled: !!shopId,
    staleTime: 5 * 60_000,
  });
}

/**
 * What this shop asked the catalogue, and what a lead said back.
 *
 * Read once for the whole picker rather than once per row: an answer belongs to a shop, and the
 * variant sheet only needs the lines of the row in front of it. A tap invalidates it along with the
 * rest of the catalogue keys, because a tap is what files a question that was not asked before.
 */
export function useCatalogMyAsks(enabled: boolean) {
  return useQuery<CatalogAsk[]>({
    queryKey: catalogKeys.myAsks(),
    queryFn: fetchMyCatalogAsks,
    enabled,
    staleTime: 60_000,
  });
}

/**
 * One vertical's facet read, fetched the first time its branch opens.
 *
 * The picker's tree needs the shelf words *inside* a vertical, and `catalog_facets` counts the
 * slice it is handed — so the whole-shop read cannot answer that. Asking per lane keeps every
 * figure a real SQL count and costs one request per vertical actually browsed, cached for five
 * minutes like the rails it replaces.
 */
export function useCatalogLaneFacets(shopId: string | null) {
  const queryClient = useQueryClient();
  const [reads, setReads] = useState<Record<string, CatalogFacets>>({});
  const [loading, setLoading] = useState<string[]>([]);
  const [error, setError] = useState("");

  function load(key: string) {
    if (!shopId || !key || reads[key] || loading.includes(key)) return;
    setLoading((prev) => [...prev, key]);
    queryClient.fetchQuery<CatalogFacets>({
      queryKey: [...catalogKeys.all, "facets", shopId, key],
      queryFn: ({ signal }) => getCatalogFacets({ shopId, niche: key, signal }),
      staleTime: 5 * 60_000,
    }).then((facets) => {
      setReads((prev) => ({ ...prev, [key]: facets }));
      setError("");
    })
      // A refused read has to be said out loud: a branch that silently stays empty reads as a
      // vertical nobody has filed, which is a different answer and the wrong one to act on.
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading((prev) => prev.filter((item) => item !== key)));
  }

  return { reads, loading, error, load };
}

/**
 * Adds the staged selection in one request. A tap can create products and move
 * stock, so the product list, the paginated list and every inventory read are
 * all refreshed; the catalog feed too, because `alreadyAdded` just changed.
 */
export function useTapToAdd(shopId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { items: TapToAddLine[]; branchId?: string | null }) =>
      tapToAddProducts({ shopId: shopId!, branchId: input.branchId, items: input.items }),
    onSuccess: () => {
      if (!shopId) return;
      queryClient.invalidateQueries({ queryKey: productsKeys.list(shopId) });
      queryClient.invalidateQueries({ queryKey: productsKeys.infinite(shopId) });
      queryClient.invalidateQueries({ queryKey: inventoryKeys.all });
      queryClient.invalidateQueries({ queryKey: catalogKeys.all });
    },
  });
}
