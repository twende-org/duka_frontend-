/**
 * The scoreboard behind the desk: how much of each vertical is filed, and how much of it anybody uses.
 *
 * These are the same figures `python manage.py audit_catalog_duplicates --coverage` prints, served to
 * the panel rather than to a terminal, so the number on a lane and the report a curator runs cannot
 * disagree. They answer a question the row table cannot: a vertical with 200 rows and no stocked ones
 * is a vocabulary problem, and a vertical with 3 rows and 40 shops is a filing one. Counting them is
 * what tells a lead which team to sit with.
 *
 * Collapsed by default on purpose. The desk's job is filing rows, and a strip of eight columns above
 * the table pushes the work off a phone's screen; the figures are one tap away and never in the way.
 *
 * `unfiled` is the remainder the per-vertical table cannot show: rows whose vertical link is missing
 * and whose lane text names no filed section. They are counted here rather than dropped because a
 * curator who never learns they exist never fixes them — and the lane names are printed so the row can
 * be found by search while the desk has no filter that opens them directly.
 */
import { useState } from "react";
import { ChevronDown, Gauge } from "lucide-react";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { CatalogSectionStat, CatalogUnfiledRows } from "@/lib/api/domains/catalogCurator";

const COLUMNS: { key: TranslationKey; read: (section: CatalogSectionStat) => string | number }[] = [
  { key: "admin.coverageColRows", read: (section) => section.rows },
  { key: "admin.coverageColTapped", read: (section) => section.tapped },
  { key: "admin.coverageColShops", read: (section) => section.shops },
  { key: "admin.coverageColCoded", read: (section) => section.coded },
  { key: "admin.coverageColSized", read: (section) => section.sized },
  // Filed words first; the unused ones only when there is a word nobody has put a row on.
  { key: "admin.coverageColWords", read: (section) => (section.wordsUnused
    ? `${section.wordsFiled} (${section.wordsUnused})` : String(section.wordsFiled)) },
  { key: "admin.coverageColAsks", read: (section) => section.asksOpen },
];

interface CatalogCoveragePanelProps {
  sections: CatalogSectionStat[];
  unfiled: CatalogUnfiledRows;
  /** Standing on a vertical from the scoreboard is the same step the tree's first level takes. */
  onPick: (key: string) => void;
}

export function CatalogCoveragePanel({ sections, unfiled, onPick }: CatalogCoveragePanelProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (!sections.length) return null;

  /** One is a different word than many in both languages, so the count picks its own key. */
  const count = (n: number, one: TranslationKey, many: TranslationKey) =>
    t(n === 1 ? one : many).replace("{n}", String(n));

  const rows = sections.reduce((sum, section) => sum + section.rows, 0);
  const waiting = sections.reduce((sum, section) => sum + section.asksOpen, 0);

  return (
    <section className="stat-card space-y-2">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-left text-sm font-semibold"
      >
        <Gauge className="h-4 w-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1">{t("admin.coverageHeading")}</span>
        <span className="text-[11px] font-medium text-muted-foreground">
          {count(sections.length, "admin.coverageSectionOne", "admin.coverageSectionsTail")}
          {waiting > 0 && ` · ${count(waiting, "admin.coverageAskOne", "admin.coverageAsksTail")}`}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {!open && (
        <p className="text-[11px] text-muted-foreground">{t("admin.coverageDesc")}</p>
      )}

      {open && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full max-w-3xl text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th scope="col" className="pb-2 pr-2 font-medium">{t("admin.coverageColVertical")}</th>
                  {COLUMNS.map((column) => (
                    <th key={column.key} scope="col" className="pb-2 pl-2 text-right font-medium tabular-nums">
                      {t(column.key)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sections.map((section) => (
                  <tr key={section.key} className="border-b last:border-0">
                    <th scope="row" className="py-1.5 pr-2 text-left font-medium">
                      <button
                        type="button"
                        onClick={() => onPick(section.key)}
                        className="max-w-[9rem] truncate text-left hover:text-primary hover:underline sm:max-w-[12rem]"
                      >
                        {section.nameSw || section.name}
                      </button>
                    </th>
                    {COLUMNS.map((column) => (
                      <td key={column.key} className="py-1.5 pl-2 text-right tabular-nums">
                        {column.read(section)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-[11px] text-muted-foreground">
            {t("admin.coverageTotals")
              .replace("{rows}", String(rows))
              .replace("{stocked}", String(sections.reduce((sum, section) => sum + section.tapped, 0)))}
          </p>

          {unfiled.rows > 0 && (
            <p className="rounded-md border border-warning/30 bg-warning/5 px-2.5 py-2 text-[11px] text-warning">
              {t("admin.coverageUnfiled")
                .replace("{rows}", String(unfiled.rows))
                .replace("{live}", String(unfiled.live))
                .replace("{keys}", unfiled.keys.join(", ") || "—")}
            </p>
          )}
        </>
      )}
    </section>
  );
}

export default CatalogCoveragePanel;
