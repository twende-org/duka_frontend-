/**
 * The merchant's side of the same tree the typing desk walks: Sehemu › Kundi, published rows only.
 *
 * Two things set this apart from the curator's desk. A rep sees what the shop has always seen — the
 * facet read behind this tree is the one that filled the old rails, so the tree changes how a shelf
 * is reached, never which shelves exist. And a number appears here only when `catalog_facets`
 * actually counted it over the whole vertical: brand counts are deliberately absent, because that
 * read cannot count brands inside one shelf, and a rep stocking from a wrong figure is worse off
 * than a rep who sees none.
 */
import { HierarchyTree, type TreeNode } from "@/components/tree/HierarchyTree";
import { cn } from "@/lib/utils";
import type { TranslationKey } from "@/lib/i18n";
import type { CatalogFacet, CatalogFacets, CatalogLane } from "@/lib/api/domains/catalog";

/** Category names live in the backend data; these translate the known ones. */
const CATEGORY_KEYS: Record<string, TranslationKey> = {
  "Smartphones": "catalog.cat.smartphones",
  "Feature Phones": "catalog.cat.featurePhones",
  "Tablets": "catalog.cat.tablets",
  "Laptops": "catalog.cat.laptops",
  "Chargers & Cables": "catalog.cat.chargersCables",
  "Power Banks": "catalog.cat.powerBanks",
  "Audio": "catalog.cat.audio",
  "Smartwatches": "catalog.cat.smartwatches",
  "Memory Cards": "catalog.cat.memoryCards",
  "Flash Drives": "catalog.cat.flashDrives",
  "Screen Protectors": "catalog.cat.screenProtectors",
  "Phone Cases": "catalog.cat.phoneCases",
  "Networking": "catalog.cat.networking",
  "Laptop Accessories": "catalog.cat.laptopAccessories",
};

/** "" is the whole-shop read, which is what a shop placed in one vertical browses anyway. */
export const ALL_NODE_ID = "all";
export const laneNodeId = (key: string) => `lane:${key}`;
export const shelfNodeId = (laneKey: string, name: string) =>
  `shelf:${encodeURIComponent(laneKey)}|${encodeURIComponent(name)}`;

/** Which vertical and which word a tapped node stands for. */
export function shelfOfNode(id: string): { niche: string; category: string } | null {
  if (!id.startsWith("shelf:")) return null;
  const [niche, category] = id.slice("shelf:".length).split("|");
  return { niche: decodeURIComponent(niche), category: decodeURIComponent(category) };
}

/**
 * The Swahili shelf label, spelled exactly the way the old rails spelled it: the word's own
 * `name_sw` first, so a shelf filed from the catalog tab reads right in the picker without an app
 * release. The hardcoded keys only cover the seeded electronics words, which is what shows before
 * the facet read answers.
 */
export function shelfLabel(
  facet: { name: string; nameSw: string },
  t: (key: TranslationKey) => string
): string {
  return facet.nameSw || (CATEGORY_KEYS[facet.name] ? t(CATEGORY_KEYS[facet.name]) : facet.name);
}

interface CatalogPickTreeProps {
  /** The verticals this shop was placed in. One of them collapses the level instead of wasting a tap. */
  lanes: CatalogLane[];
  /** Shelf words across the whole shop browse, counted by the server. */
  categories: CatalogFacet[];
  /** Per-vertical reads, filled as branches open. */
  laneFacets: Record<string, CatalogFacets>;
  loadingLanes: string[];
  niche: string;
  category: string;
  /** Rows in what the shop may browse, so the "everything" node counts something real. */
  totalRows: number;
  /** While a search is running these figures describe the unfiltered vertical, so they are dropped. */
  hideCounts: boolean;
  onSelect: (id: string) => void;
  onLoadLane: (key: string) => void;
  t: (key: TranslationKey) => string;
  className?: string;
}

export function CatalogPickTree({
  lanes, categories, laneFacets, loadingLanes, niche, category, totalRows, hideCounts,
  onSelect, onLoadLane, t, className,
}: CatalogPickTreeProps) {
  const count = (value: number | undefined) => (hideCounts ? undefined : value);
  const shelfNode = (laneKey: string) => (facet: CatalogFacet): TreeNode => ({
    id: shelfNodeId(laneKey, facet.name),
    label: shelfLabel(facet, t),
    // A facet row is a word at least one published product carries, so it is never zero.
    count: count(facet.count),
    // End of the branch: without this the tree reads a shelf as a vertical whose words are still
    // on their way and asks the facet endpoint for words inside a word.
    children: [],
    leaf: true,
  });

  const multiLane = lanes.length > 1;
  const nodes: TreeNode[] = [
    {
      id: ALL_NODE_ID,
      label: t("catalog.pickAll"),
      count: count(totalRows),
      children: [],
      leaf: true,
    },
    ...(multiLane
      ? lanes.map((lane) => {
        const read = laneFacets[lane.key];
        return {
          id: laneNodeId(lane.key),
          label: lane.nameSw || lane.name,
          // Nothing upstream counted this lane yet, so the row shows no figure until it has.
          count: count(read?.rows),
          children: read?.categories.map(shelfNode(lane.key)),
        };
      })
      // One vertical: the level carries no choice, so the tree starts where the choice is.
      : categories.map(shelfNode(""))),
  ];

  const selectedId = category
    ? shelfNodeId(niche, category)
    : (niche ? laneNodeId(niche) : ALL_NODE_ID);

  return (
    <div className={cn("min-w-0", className)}>
      <HierarchyTree
        nodes={nodes}
        selectedId={selectedId}
        onSelect={onSelect}
        onLoadChildren={(id) => {
          if (id.startsWith("lane:")) onLoadLane(id.slice("lane:".length));
        }}
        loadingIds={loadingLanes.map((key) => laneNodeId(key))}
        ariaLabel={t("catalog.pickAria")}
        emptyLabel={t("catalog.pickEmpty")}
        loadingLabel={t("catalog.pickLoading")}
      />
    </div>
  );
}

export default CatalogPickTree;
