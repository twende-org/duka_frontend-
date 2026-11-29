import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getProductSerials } from "@/lib/api/domains/catalog";
import { serialKeys } from "./useSerialItems";
import { serialCodes, serialImeis } from "@/lib/serials";
import type { Product } from "@/types";

/** Shelf reads a scan triggers, in flight at once: past this the counter waits on the network. */
const PROBE_BATCH = 6;

/**
 * A code-shaped token — what a scanner gun or a box label emits. Typing a product
 * name in the POS search must not be read as a scan, so the Enter path checks this first.
 */
export function looksLikeCode(text: string): boolean {
  return /^[0-9A-Za-z][0-9A-Za-z\-_.]{7,}$/.test(text.trim());
}

export type ScannedMatch =
  /** The code is a product's catalogue barcode: sell one unit of it. */
  | { kind: "product"; product: Product }
  /** A device's IMEI/serial matched; all IMEIs still belong to this one unit. */
  | { kind: "imei"; product: Product; imei: string; serialItemId: string; imeiNumbers: string[] }
  /** No barcode and no in-stock unit carries this code. */
  | { kind: "none" }
  /** The shelf could not be read; do not claim the code is sold. */
  | { kind: "unavailable" };

interface Pools {
  /** Every product the POS may sell right now. */
  barcodePool: Product[];
  /** IMEI-tracked products holding stock — the only shelves a device can be on. */
  serialPool: Product[];
}

/**
 * Resolves a scanned code into something the cart can accept, without leaving the POS.
 *
 * Barcodes answer from the product list already in memory, so a retail scan never
 * waits on the network. An IMEI has no shop-wide read endpoint — the backend only
 * lists one product's shelf — so each candidate shelf is fetched through the same
 * query key `useProductSerials` uses. That keeps repeat scans on cache and leaves
 * `ImeiPickerDialog` warm for whichever device the cashier scans next.
 */
export function useScanToSell({ barcodePool, serialPool }: Pools) {
  const queryClient = useQueryClient();
  const [resolving, setResolving] = useState(false);

  const resolve = useCallback(
    async (raw: string): Promise<ScannedMatch> => {
      const code = raw.trim();
      if (!code) return { kind: "none" };
      const lower = code.toLowerCase();

      const byBarcode = barcodePool.find(
        (p) => (p.barcode || "").trim().toLowerCase() === lower
      );
      if (byBarcode) return { kind: "product", product: byBarcode };

      if (serialPool.length === 0) return { kind: "none" };

      setResolving(true);
      let failures = 0;
      try {
        for (let i = 0; i < serialPool.length; i += PROBE_BATCH) {
          const hits = await Promise.all(
            serialPool.slice(i, i + PROBE_BATCH).map(async (product) => {
              try {
                const serials = await queryClient.fetchQuery({
                  queryKey: serialKeys.product(product.id, "in_stock"),
                  queryFn: ({ signal }) =>
                    getProductSerials(product.id, { unitStatus: "in_stock", signal }),
                  staleTime: 15_000,
                });
                const matches = (value: string) => value.trim().toLowerCase() === lower;
                const unit = serials.find((serial) =>
                  serialCodes(serial).some(matches)
                );
                const imeiNumbers = unit ? serialImeis(unit) : [];
                return unit
                  ? {
                      product,
                      imei: unit.imeiNumber || unit.serialNumber || code,
                      serialItemId: unit.id,
                      imeiNumbers: imeiNumbers.length > 0 ? imeiNumbers : [unit.serialNumber || code],
                    }
                  : null;
              } catch {
                failures += 1;
                return null;
              }
            })
          );
          const hit = hits.find((h) => h !== null);
          if (hit) {
            return {
              kind: "imei",
              product: hit.product,
              imei: hit.imei,
              serialItemId: hit.serialItemId,
              imeiNumbers: hit.imeiNumbers,
            };
          }
        }
      } finally {
        setResolving(false);
      }

      return { kind: failures > 0 ? "unavailable" : "none" };
    },
    [barcodePool, queryClient, serialPool]
  );

  return { resolve, resolving };
}
