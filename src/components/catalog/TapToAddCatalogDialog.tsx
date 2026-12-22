import { useMemo, useState } from "react";
import {
  Check, ChevronDown, ChevronRight, FolderTree, Image as ImageIcon, PackagePlus, Plus, Search, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ProfessionalImage } from "@/components/common/ProfessionalImage";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  useCatalogFacets, useCatalogLaneFacets, useCatalogMyAsks, useMasterCatalog, useTapToAdd,
} from "@/hooks/useMasterCatalog";
import type { MasterCatalogProduct } from "@/types";
import { useI18n } from "@/lib/i18n";
import CatalogStagingSheet from "./CatalogStagingSheet";
import CatalogVariantSheet, { type StagedVariant } from "./CatalogVariantSheet";
import CatalogPickTree, { shelfLabel, shelfOfNode } from "./CatalogPickTree";
import { Pill } from "./Pill";
import { toSerialItems } from "@/lib/serials";

export interface StagedSelection extends StagedVariant {
  /**
   * One catalogue row is no longer one line: a rep stocking 20L and 30L prices them separately,
   * so the list is keyed by the row *and* the variant chosen off it.
   */
  key: string;
  master: MasterCatalogProduct;
  buyingPrice: string;
  sellingPrice: string;
  /** Empty string = count from the scanned devices, per the backend rule. */
  quantity: string;
  /** One group of IMEIs per physical device. */
  devices: string[][];
}

/** The list's identity for one tap: the row, then the size and colour chosen on it. */
export function stageKey(masterId: string, size: string, colour: string): string {
  return `${masterId}|${size}|${colour}`;
}

/** The words under a row's name, kept in the order the shelf will print them. */
export function variantPhrase(size: string, colour: string): string {
  return [size, colour].filter(Boolean).join(" · ");
}

interface Props {
  shopId: string | null;
  branchId?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function TapToAddCatalogDialog({ shopId, branchId, open, onOpenChange }: Props) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 300);
  const [niche, setNiche] = useState("");
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  /** Only a phone ever folds this open; a wide picker has the tree as its own column. */
  const [treeOpen, setTreeOpen] = useState(false);
  const [staged, setStaged] = useState<Record<string, StagedSelection>>({});
  const [stagingOpen, setStagingOpen] = useState(false);
  /** The row whose size/colour chooser is open, or null when no sheet is up. */
  const [choosing, setChoosing] = useState<MasterCatalogProduct | null>(null);

  const filter = useMemo(
    () => ({ shopId, q: debouncedSearch, niche, category, brand }),
    [shopId, debouncedSearch, niche, category, brand]
  );
  const { data, isLoading, isFetchingNextPage, hasNextPage, fetchNextPage } = useMasterCatalog(filter);
  const facets = useCatalogFacets(shopId);
  const lanes = facets.data?.lanes ?? [];
  const laneReads = useCatalogLaneFacets(shopId);
  const tapToAdd = useTapToAdd(shopId);
  const myAsks = useCatalogMyAsks(open && Boolean(shopId));
  // The door answers about every shop this rep belongs to, so the picker keeps only the one it is
  // stocking: a refusal aimed at a rival duka is not news to this shelf.
  const shopAsks = useMemo(
    () => (myAsks.data ?? []).filter((ask) => ask.shopIds.includes(shopId ?? "")),
    [myAsks.data, shopId]
  );

  const catalogRows = useMemo(
    () => (data ? data.pages.flatMap((page) => page.products) : []),
    [data]
  );

  /**
   * The shelves come from the whole lane, not from the rows this dialog has fetched: words that only
   * exist on page four used to be unreachable, and the rail rewrote itself on every scroll. A
   * vertical nobody has filed answers with no shelves at all — the seeded electronics list used to
   * sit here, so a farm shop opening this picker was handed "Simu Janja" pills to filter by.
   */
  const categories = facets.data?.categories ?? [];
  /** Two or more verticals is the only case where the level above a shelf is a real choice. */
  const multiLane = lanes.length > 1;
  const hasTree = categories.length > 0 || lanes.length > 1;
  const shelfFacets = (niche && laneReads.reads[niche]?.categories) || categories;
  const activeShelf = shelfFacets.find((facet) => facet.name === category);
  const activeLane = lanes.find((lane) => lane.key === niche);
  /** The folded phone tree has to say where the merchant is, not just that it exists. */
  const placeLabel = category
    ? (activeShelf ? shelfLabel(activeShelf, t) : category)
    : (activeLane ? (activeLane.nameSw || activeLane.name) : t("catalog.pickHeading"));

  const brands = useMemo(() => {
    const fromApi = (niche && laneReads.reads[niche]?.brands) || facets.data?.brands || [];
    if (fromApi.length) return fromApi.slice(0, 12).map((facet) => facet.name);
    const counts = new Map<string, number>();
    for (const row of catalogRows) if (row.brand) counts.set(row.brand, (counts.get(row.brand) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name]) => name);
  }, [facets.data, laneReads.reads, niche, catalogRows]);

  const stagedCount = Object.keys(staged).length;

  /**
   * Which sizes and colours of each row this rep has put on the list. A card shows its own line
   * of them, because "Ndoo is selected" no longer says what is about to land on the shelf.
   */
  const stagedVariants = useMemo(() => {
    const byRow: Record<string, StagedVariant[]> = {};
    for (const line of Object.values(staged)) {
      (byRow[line.master.id] ??= []).push({ size: line.size, colour: line.colour });
    }
    return byRow;
  }, [staged]);

  /**
   * An empty picker has three different honest answers, and a merchant decides
   * what to do next from whichever one they get: a vertical nobody has filed yet,
   * a shop whose setup picks match no vertical, or a filter that matched nothing.
   * The backend names the lanes and counts the rows inside them so the wording can
   * claim exactly what is true — "Kilimo is not filed yet" only when it is empty.
   */
  const filtersOn = Boolean(debouncedSearch.trim() || niche || category || brand);
  const laneNames = lanes.map((lane) => lane.nameSw || lane.name).filter(Boolean).join(" · ");

  /** Back to the whole shop browse: the tree's root row and the clear chip both mean this. */
  const clearPlace = () => {
    setNiche("");
    setCategory("");
  };

  const clearFilters = () => {
    setSearch("");
    clearPlace();
    setBrand("");
  };

  const emptyState = (() => {
    if (filtersOn) {
      return { title: t("catalog.noResults"), hint: "", offerClear: true };
    }
    if (laneNames && facets.data?.rows === 0) {
      return {
        title: t("catalog.laneEmpty").replace("{lanes}", laneNames),
        hint: t("catalog.laneEmptyHint"),
        offerClear: false,
      };
    }
    if (facets.data && !facets.data.lanes.length) {
      return { title: t("catalog.noLanes"), hint: t("catalog.noLanesHint"), offerClear: false };
    }
    return { title: t("catalog.noResults"), hint: "", offerClear: false };
  })();

  const toggleStaged = (row: MasterCatalogProduct) => {
    // A row nobody gave sizes to still adds whole, exactly as it did before variants existed.
    if (row.sizes.length || row.colours.length) {
      setChoosing(row);
      return;
    }
    stageVariant(row, "", "");
  };

  /** Adds or removes one size/colour line, which is why the sheet's button can read "Ondoa". */
  const stageVariant = (row: MasterCatalogProduct, size: string, colour: string) => {
    const key = stageKey(row.id, size, colour);
    setStaged((current) => {
      const next = { ...current };
      if (next[key]) {
        delete next[key];
        return next;
      }
      return {
        ...next,
        [key]: {
          key,
          master: row,
          size,
          colour,
          buyingPrice: "",
          sellingPrice: "",
          quantity: "",
          devices: [],
        },
      };
    });
  };

  const updateStaged = (id: string, patch: Partial<StagedSelection>) => {
    setStaged((current) => (current[id] ? { ...current, [id]: { ...current[id], ...patch } } : current));
  };

  const closeAll = () => {
    setChoosing(null);
    setStagingOpen(false);
    onOpenChange(false);
    setStaged({});
    setSearch("");
    setNiche("");
    setCategory("");
    setBrand("");
    setTreeOpen(false);
  };

  /** Tapping a shelf narrows the picker and ends the walk; tapping a vertical only steps through it. */
  function selectNode(id: string) {
    const shelf = shelfOfNode(id);
    if (shelf) {
      setNiche(shelf.niche);
      setCategory(shelf.category);
      // A shelf is the destination, so the panel gives its height back to the cards.
      setTreeOpen(false);
    } else if (id.startsWith("lane:")) {
      setNiche(id.slice("lane:".length));
      setCategory("");
    } else {
      clearPlace();
      setTreeOpen(false);
    }
  }

  /** Neither read has answered yet: the tree and the shelf are both still unknown. */
  const waiting = catalogRows.length === 0 && (isLoading || facets.isLoading);

  // One tree, two surfaces: a column on a wide picker, the same tree folded under the search box on
  // a phone — inside this dialog a second sheet would only stack another focus trap on the first.
  const pickTree = hasTree && (
    <CatalogPickTree
      lanes={lanes}
      categories={categories}
      laneFacets={laneReads.reads}
      loadingLanes={laneReads.loading}
      niche={niche}
      category={category}
      totalRows={facets.data?.rows ?? 0}
      hideCounts={Boolean(debouncedSearch.trim())}
      onSelect={selectNode}
      onLoadLane={laneReads.load}
      t={t}
    />
  );

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => { if (!v) closeAll(); }}>
        <DialogContent className="h-[100dvh] max-h-[100dvh] w-[100vw] max-w-[100vw] overflow-hidden rounded-none bg-background/95 p-4 backdrop-blur-sm grid-rows-[auto_minmax(0,1fr)] sm:h-[95vh] sm:max-h-[95vh] sm:w-[96vw] sm:max-w-[96vw] sm:rounded-3xl sm:p-6">
          <DialogHeader className="flex min-w-0 flex-col gap-3 border-b pb-4">
            <div className="flex flex-row items-start justify-between pr-8">
              <div>
                <DialogTitle className="text-xl sm:text-2xl">{t("catalog.title")}</DialogTitle>
                <p className="text-sm text-muted-foreground mt-1">{t("catalog.subtitle")}</p>
              </div>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={t("catalog.searchPlaceholder")}
                placeholder={t("catalog.searchPlaceholder")}
                className="h-11 min-h-11 rounded-xl bg-background pl-9 text-base"
              />
            </div>
            {hasTree && (
              /* A phone gets the same tree one tap away, folded under the search box rather than in a
                 second sheet: this picker is already a full-screen dialog. */
              <div className="lg:hidden">
                <button
                  type="button"
                  onClick={() => setTreeOpen((prev) => !prev)}
                  aria-expanded={treeOpen}
                  className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-border/60 px-3 text-sm font-bold"
                >
                  <FolderTree className="h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate text-left">{placeLabel}</span>
                  <ChevronDown
                    className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", treeOpen && "rotate-180")}
                  />
                </button>
                {treeOpen && (
                  <div className="mt-2 max-h-[42vh] overflow-y-auto rounded-xl border border-border/60 bg-card/60 p-1.5">
                    {pickTree}
                  </div>
                )}
              </div>
            )}
          </DialogHeader>

          <div className="grid min-h-0 gap-3 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-4">
            {hasTree && (
              <aside className="hidden min-h-0 lg:flex lg:flex-col" aria-label={t("catalog.pickAria")}>
                <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-border/60 bg-card/50 p-1.5">
                  <p className="px-1.5 pb-1 pt-0.5 text-[11px] font-black uppercase tracking-wide text-muted-foreground">
                    {t("catalog.pickHeading")}
                  </p>
                  <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">{pickTree}</div>
                </div>
              </aside>
            )}

            <div className="min-h-0 overflow-y-auto pb-28">
            {laneReads.error && (
              <p className="mb-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {laneReads.error}
              </p>
            )}

            {(niche || category) && (
              <div className="mb-2 flex min-w-0 flex-wrap items-center gap-2">
                <span className="flex min-h-11 items-center gap-1 rounded-md bg-primary/10 px-2.5 text-xs font-bold text-primary lg:min-h-9">
                  {activeLane && (
                    <>
                      <span className="max-w-28 truncate">{activeLane.nameSw || activeLane.name}</span>
                      {category && <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    </>
                  )}
                  {category && <span className="truncate">{activeShelf ? shelfLabel(activeShelf, t) : category}</span>}
                  <button
                    type="button"
                    onClick={clearPlace}
                    aria-label={t("catalog.pickClear")}
                    className="-mr-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md hover:bg-primary/15 lg:min-h-9 lg:min-w-9"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </span>
              </div>
            )}

            {brands.length > 1 && (
              /* Wrapped, not scrolled: a merchant chooses a brand by reading the row, not by dragging
                 a hidden rail sideways until the one they want appears. */
              <div className="mb-3 flex flex-wrap items-center gap-1.5">
                <Pill active={!brand} onClick={() => setBrand("")}>{t("catalog.allBrands")}</Pill>
                {brands.map((name) => (
                  <Pill key={name} active={brand === name} onClick={() => setBrand(brand === name ? "" : name)}>
                    {name}
                  </Pill>
                ))}
              </div>
            )}

            {waiting ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {Array.from({ length: 10 }).map((_, i) => (
                  <div key={i} className="h-40 animate-pulse rounded-2xl bg-muted/40" />
                ))}
              </div>
            ) : catalogRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border/50 px-5 py-14 text-center">
                <PackagePlus className="mb-3 h-10 w-10 text-muted-foreground/30" />
                <p className="text-sm font-bold text-foreground">{emptyState.title}</p>
                {emptyState.hint && (
                  <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
                    {emptyState.hint}
                  </p>
                )}
                {emptyState.offerClear && (
                  <Button variant="outline" size="sm" className="mt-4 rounded-xl" onClick={clearFilters}>
                    {t("catalog.clearFilters")}
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {catalogRows.map((row) => (
                  <CatalogCard
                    key={row.id}
                    row={row}
                    variants={stagedVariants[row.id] ?? []}
                    onToggle={() => toggleStaged(row)}
                  />
                ))}
              </div>
            )}

            {hasNextPage && (
              <div className="mt-4 flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-11 rounded-xl lg:h-9"
                  disabled={isFetchingNextPage}
                  onClick={() => fetchNextPage()}
                >
                  {t("catalog.loadMore")}
                </Button>
              </div>
            )}
            </div>
          </div>

          {stagedCount > 0 && (
            <div className="absolute inset-x-4 bottom-4 z-10 sm:inset-x-6 sm:bottom-6">
              <div className="rounded-2xl border border-border/60 bg-background/95 p-2 shadow-xl backdrop-blur-md">
                <Button
                  className="h-12 w-full rounded-xl text-sm font-black tracking-wide"
                  onClick={() => setStagingOpen(true)}
                >
                  <span className="flex w-full items-center justify-between px-2">
                    <span>{t("catalog.review")}</span>
                    <span className="rounded-lg bg-white/20 px-2.5 py-0.5 font-black">
                      {t("catalog.selectedCount").replace("{n}", String(stagedCount))}
                    </span>
                  </span>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <CatalogStagingSheet
        open={stagingOpen}
        lines={Object.values(staged)}
        submitting={tapToAdd.isPending}
        onClose={() => setStagingOpen(false)}
        onUpdate={updateStaged}
        onRemove={(id) => setStaged((current) => {
          const next = { ...current };
          delete next[id];
          return next;
        })}
        onSubmit={async () => {
          const items = Object.values(staged).map((line) => ({
            masterProductId: line.master.id,
            ...(line.size || line.colour ? { variant: { size: line.size, colour: line.colour } } : {}),
            buyingPrice: line.buyingPrice.trim() === "" ? undefined : Number(line.buyingPrice),
            sellingPrice: line.sellingPrice.trim() === "" ? undefined : Number(line.sellingPrice),
            quantity: line.master.requiresImei && line.devices.length > 0
              ? (line.quantity.trim() === "" ? undefined : Number(line.quantity))
              : Math.max(0, Number(line.quantity) || 0),
            serialItems: line.master.requiresImei && line.devices.length > 0
              ? toSerialItems(line.devices)
              : undefined,
          }));
          try {
            const { products, summary } = await tapToAdd.mutateAsync({ items, branchId });
            setStagingOpen(false);
            closeAll();
            // "Added" alone would tell a merchant who restocked four crates that four new
            // products appeared, and would hide the size the catalogue has been asked about.
            toast.success(summary.restocked
              ? `${t("catalog.addedCount").replace("{added}", String(summary.added))}`
                + ` · ${t("catalog.restockedCount").replace("{restocked}", String(summary.restocked))}`
              : t("catalog.added").replace("{n}", String(products.length)));
            if (summary.requested.length) {
              const waiting = summary.requested.filter((ask) => ask.state === "open");
              const decided = summary.requested.filter((ask) => ask.state !== "open");
              if (waiting.length) {
                toast.info(t("catalog.variantReported")
                  .replace("{values}", waiting.map((ask) => ask.value).join(", ")));
              }
              // The answer travels back to the person standing at the shelf, in the lead's own words:
              // a rep told only "no" restocks the same size forever and never learns why.
              decided.forEach((ask) => toast.warning(
                `${t(ask.state === "refused" ? "catalog.variantRefused" : "catalog.variantAnswered")
                  .replace("{value}", ask.value)}${ask.note ? ` · ${ask.note}` : ""}`));
            }
            return { ok: true, count: products.length };
          } catch (error: unknown) {
            return {
              ok: false,
              message: error instanceof Error ? error.message : t("products.failed"),
            };
          }
        }}
      />

      {choosing && (
        <CatalogVariantSheet
          row={choosing}
          staged={stagedVariants[choosing.id] ?? []}
          asks={shopAsks.filter((ask) => ask.rowId === choosing.id)}
          onClose={() => setChoosing(null)}
          onStage={(size, colour) => stageVariant(choosing, size, colour)}
        />
      )}
    </>
  );
}

function CatalogCard({
  row, variants, onToggle,
}: { row: MasterCatalogProduct; variants: StagedVariant[]; onToggle: () => void }) {
  const { t } = useI18n();
  const selected = variants.length > 0;
  /** A row a lead gave sizes to cannot be added whole: the rep has to say which one. */
  const family = row.sizes.length > 0 || row.colours.length > 0;
  /** The rail a rep scans first: a size row lists its sizes, a colour-only row its colours. */
  const offered = (row.sizes.length ? row.sizes : row.colours).map((option) => option.value);
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl border-2 text-left transition-all active:scale-[0.98]",
        selected
          ? "border-primary bg-primary/5 shadow-md shadow-primary/10"
          : "border-border/40 bg-card hover:border-primary/40 hover:shadow-md"
      )}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-muted">
        {row.imageUrl ? (
          <ProfessionalImage src={row.imageUrl} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-foreground/30">
            <ImageIcon className="h-10 w-10" />
          </div>
        )}
        {row.alreadyAdded && (
          <Badge className="absolute left-1.5 top-1.5 rounded-md bg-emerald-600 px-1.5 py-0 text-[9px] font-black uppercase tracking-wide text-white">
            {t("catalog.alreadyInShop")}
          </Badge>
        )}
        {row.requiresImei && (
          <Badge className="absolute right-1.5 top-1.5 rounded-md bg-foreground/80 px-1.5 py-0 text-[9px] font-black tracking-wide text-background">
            {t("catalog.imeiBadge")}
          </Badge>
        )}
        <span
          className={cn(
            "absolute bottom-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full border shadow-sm transition-colors",
            selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground group-hover:border-primary group-hover:text-primary"
          )}
        >
          {selected && variants.length > 1
            ? <span className="text-xs font-black">{variants.length}</span>
            : selected
              ? <Check className="h-4 w-4" />
              : <Plus className="h-4 w-4" />}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-sm font-bold leading-snug">{row.name}</h3>
          <p className="mt-0.5 truncate text-xs font-semibold text-muted-foreground">
            {[row.brand, row.categoryName].filter(Boolean).join(" · ")}
          </p>
        </div>
        {family && !selected && (
          <p className="line-clamp-1 text-[11px] font-bold text-primary">
            {(row.sizes.length ? t("catalog.variantPick") : t("catalog.variantPickColour"))
              + " · " + offered.slice(0, 3).join(" ")}
            {offered.length > 3 ? ` +${offered.length - 3}` : ""}
          </p>
        )}
        {selected && (
          <p className="line-clamp-2 text-[11px] font-bold text-primary">
            {variants
              .map((variant) => variantPhrase(variant.size, variant.colour) || t("catalog.variantWhole"))
              .join(", ")}
          </p>
        )}
        {row.defaultWarranty && (
          <span className="w-fit truncate rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
            {row.defaultWarranty}
          </span>
        )}
      </div>
    </button>
  );
}
