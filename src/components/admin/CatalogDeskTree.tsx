/**
 * The curator's place in the catalogue: Sehemu › Kundi, one column, one tap each.
 *
 * This replaces two sideways-scrolling strips that made a typist hunt for a shelf instead of
 * walking down to it. Every figure shown here is one the server counted — a section's live and
 * pending rows, and the same pair per shelf word — because a curator triages from these numbers
 * and a guessed one sends them to the wrong shelf.
 */
import { HierarchyTree, type TreeNode } from "@/components/tree/HierarchyTree";
import { cn } from "@/lib/utils";
import type { TranslationKey } from "@/lib/i18n";
import type { CatalogSectionStat, CatalogWord } from "@/lib/api/domains/catalogCurator";

/** Nodes carry a type prefix because a section key and a word id are different kinds of answer. */
export const sectionNodeId = (key: string) => `section:${key}`;
export const wordNodeId = (id: string) => `word:${id}`;

/** The spelling a person reads in the language they work in; the other one stays on the row. */
export function wordNameOf(word: CatalogWord, lang: string): string {
  return (lang === "sw" ? word.nameSw || word.name : word.name) || word.label;
}

interface CatalogDeskTreeProps {
  sections: CatalogSectionStat[];
  /** Loaded on demand: a section with no entry here has not been opened yet. */
  wordsBySection: Record<string, CatalogWord[]>;
  loadingSections: string[];
  selectedId: string;
  lang: string;
  onSelect: (id: string) => void;
  onLoadWords: (key: string) => void;
  t: (key: TranslationKey) => string;
  className?: string;
}

export function CatalogDeskTree({
  sections, wordsBySection, loadingSections, selectedId, lang, onSelect, onLoadWords, t, className,
}: CatalogDeskTreeProps) {
  const nodes: TreeNode[] = sections.map((section) => {
    const words = wordsBySection[section.key];
    return {
      id: sectionNodeId(section.key),
      // English on purpose: this tree is the curator's work list, and the vertical names are the
      // ones written for someone deciding where a product belongs. Shelf words stay in the
      // reader's language, and the merchant's pills keep their Swahili.
      label: section.name || section.nameSw,
      // A vertical a typist may read but not file has to say so before they type into it.
      hint: section.canWrite ? undefined : t("admin.catalogReadOnly"),
      count: section.live,
      pending: section.pending,
      children: words?.map((word) => ({
        id: wordNodeId(word.id),
        label: wordNameOf(word, lang),
        // `rows` counts live shelves; pending is what a lead still owes this one.
        count: word.rows,
        pending: word.pending,
        // A shelf is the end of this branch: left undefined the tree would read it as a vertical
        // whose shelves are not fetched yet and ask the API for words inside a word.
        children: [],
        leaf: true,
      })),
    };
  });

  return (
    <div className={cn("min-w-0", className)}>
      <HierarchyTree
        nodes={nodes}
        selectedId={selectedId}
        onSelect={onSelect}
        onLoadChildren={(id) => {
          if (id.startsWith("section:")) onLoadWords(id.slice("section:".length));
        }}
        loadingIds={loadingSections.map(sectionNodeId)}
        ariaLabel={t("admin.catalogTreeAria")}
        pendingLabel={t("admin.catalogPendingCount")}
        emptyLabel={t("admin.catalogTreeEmpty")}
        loadingLabel={t("admin.catalogTreeLoading")}
      />
    </div>
  );
}

export default CatalogDeskTree;
