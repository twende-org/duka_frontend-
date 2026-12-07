import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCatalogFacets, searchMasterCatalog, tapToAddProducts,
} from "@/lib/api/domains/catalog";
import type { CatalogFacets, TapToAddLine } from "@/lib/api/domains/catalog";
import { inventoryKeys } from "./useInventory";
import { productsKeys } from "./useProducts";

export const catalogKeys = {
  all: ["master-catalog"] as const,
  lists: () => [...catalogKeys.all, "search"] as const,
  facets: (shopId: string | null) => [...catalogKeys.all, "facets", shopId] as const,
};

export interface CatalogFilter {
  shopId: string | null;
  q: string;
  category: string;
  brand: string;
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
      filter.category,
      filter.brand,
    ],
    queryFn: ({ pageParam, signal }) =>
      searchMasterCatalog({
        shopId: filter.shopId!,
        q: filter.q,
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
