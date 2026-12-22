import { useState } from "react";
import { Ban, Check, Clock, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import type { CatalogAsk } from "@/lib/api/domains/catalogCurator";
import { cn } from "@/lib/utils";
import type { CatalogVariant, MasterCatalogProduct } from "@/types";

/** A variant value is bounded the way the catalogue bounds one, so a chip stays readable. */
const VALUE_MAX = 40;

export interface StagedVariant {
  size: string;
  colour: string;
}

interface Props {
  row: MasterCatalogProduct;
  /** Lines this rep already put on the list for this row, so the same tap can undo them. */
  staged: StagedVariant[];
  /**
   * What this shop asked the catalogue about this row, in every state. A chip carrying a refusal is
   * marked where it stands, because the rep who asked weeks ago is the one person a toast cannot
   * reach: they have already left the sheet, and will be back next week to tap the same size again.
   */
  asks?: CatalogAsk[];
  onClose: () => void;
  onStage: (size: string, colour: string) => void;
}

/**
 * Which size and colour of one family row a shop is stocking.
 *
 * The catalogue row stays generic — "Ndoo" with its sizes on it — and this sheet is where a
 * merchant says what *their* shelf holds. One tap per chosen value, a preview of the name the
 * shelf will carry, and `[ + ]` for a size the catalogue has never heard of, which reaches the
 * shop's own shelf straight away and reaches a lead as an ask.
 */
export default function CatalogVariantSheet({ row, staged, asks = [], onClose, onStage }: Props) {
  const { t } = useI18n();
  const [size, setSize] = useState("");
  const [colour, setColour] = useState("");
  // A size this shop added through `[ + ]` is on its shelf but not in the catalogue, so the sheet
  // seeds it from what the shop carries — otherwise the rep could never tap it again to restock.
  const shopOnly = (offered: CatalogVariant[], carried: string[]) =>
    carried.filter((value) => !offered.some((option) => option.value.toLowerCase() === value.toLowerCase()));
  const [extraSizes, setExtraSizes] = useState<string[]>(() => shopOnly(row.sizes, row.addedSizes));
  const [extraColours, setExtraColours] = useState<string[]>(() => shopOnly(row.colours, row.addedColours));
  const [adding, setAdding] = useState<"" | "size" | "colour">("");
  const [draft, setDraft] = useState("");

  const carries = (list: string[], value: string) =>
    list.some((held) => held.toLowerCase() === value.toLowerCase());

  /**
   * The ask behind one chip, matched on every spelling the rep typed for it. An answered line is not
   * marked: the size is filed now, so the chip is a normal one and its own tap restocks it.
   */
  const askFor = (kind: "size" | "colour", value: string) => (value
    ? asks.find((ask) => ask.kind === kind && ask.status !== "answered"
      && [ask.value, ...ask.spellings].some((held) => held.toLowerCase() === value.toLowerCase()))
    : undefined);

  const askWords = (ask: CatalogAsk, value: string) =>
    `${t(ask.status === "refused" ? "catalog.askRefused" : "catalog.askWaiting")
      .replace("{value}", value)}${ask.note ? ` · ${ask.note}` : ""}`;

  const groups = [
    row.sizes.length > 0 && {
      kind: "size" as const,
      label: t("catalog.variantSizes"),
      options: row.sizes,
      chosen: size,
      setChosen: setSize,
      extra: extraSizes,
      setExtra: setExtraSizes,
      carried: row.addedSizes,
      addLabel: t("catalog.variantAddSize"),
      placeholder: t("catalog.variantSizeExample"),
    },
    row.colours.length > 0 && {
      kind: "colour" as const,
      label: t("catalog.variantColours"),
      options: row.colours,
      chosen: colour,
      setChosen: setColour,
      extra: extraColours,
      setExtra: setExtraColours,
      carried: row.addedColours,
      addLabel: t("catalog.variantAddColour"),
      placeholder: t("catalog.variantColourExample"),
    },
  ].filter(Boolean) as {
    kind: "size" | "colour";
    label: string;
    options: CatalogVariant[];
    chosen: string;
    setChosen: (next: string) => void;
    extra: string[];
    setExtra: (next: string[]) => void;
    carried: string[];
    addLabel: string;
    placeholder: string;
  }[];

  /** Chips already on the staging list: tapping one of them again would be an undo, not a pick. */
  const isPicked = (kind: "size" | "colour", value: string) =>
    staged.some((line) => (kind === "size" ? line.size : line.colour) === value);

  const shelfName = [row.name, size, colour].filter(Boolean).join(" ");
  const unlisted = [
    row.sizes.length > 0 && size && !row.sizes.some((option) => option.value === size),
    row.colours.length > 0 && colour && !row.colours.some((option) => option.value === colour),
  ].some(Boolean);
  const restocks = Boolean((size && carries(row.addedSizes, size))
    || (colour && carries(row.addedColours, colour)));
  const isStaged = staged.some((line) => line.size === size && line.colour === colour);

  // One sentence at a time: a rep holding both a declined size and an unanswered colour needs to know
  // which of the two the words are about, and the size is what a refusal is normally filed against.
  const sizeAsk = askFor("size", size);
  const colourAsk = askFor("colour", colour);
  const chosenAsk = sizeAsk ?? colourAsk;
  const chosenAskValue = sizeAsk ? size : colour;

  const commitDraft = (group: (typeof groups)[number]) => {
    const value = draft.trim().slice(0, VALUE_MAX);
    if (!value) return;
    if (!group.extra.includes(value) && !group.options.some((option) => option.value === value)) {
      group.setExtra([...group.extra, value]);
    }
    group.setChosen(value);
    setDraft("");
    setAdding("");
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="h-[100dvh] max-h-[100dvh] w-[100vw] max-w-[100vw] overflow-hidden rounded-none bg-background/95 p-4 backdrop-blur-sm grid-rows-[auto_minmax(0,1fr)_auto] sm:h-auto sm:max-h-[90vh] sm:w-[560px] sm:max-w-[95vw] sm:rounded-3xl sm:p-6">
        <DialogHeader className="border-b pb-4">
          <DialogTitle className="text-xl sm:text-2xl">{t("catalog.variantTitle")}</DialogTitle>
          <p className="mt-1 truncate text-sm text-muted-foreground">
            {[row.name, row.brand].filter(Boolean).join(" · ")}
          </p>
        </DialogHeader>

        <div className="min-h-0 space-y-5 overflow-y-auto py-1">
          {groups.map((group) => (
            <section key={group.kind}>
              <h3 className="text-xs font-black uppercase tracking-wide text-muted-foreground">
                {group.label}
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {[...group.options.map((option) => option.value), ...group.extra].map((value) => {
                  const active = group.chosen === value;
                  const held = carries(group.carried, value);
                  const picked = isPicked(group.kind, value);
                  const ask = askFor(group.kind, value);
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      aria-label={ask ? `${value} · ${askWords(ask, value)}` : undefined}
                      onClick={() => group.setChosen(active ? "" : value)}
                      className={cn(
                        "flex h-11 items-center gap-1.5 rounded-xl border-2 px-3 text-sm font-bold transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : picked
                            ? "border-primary/70 bg-primary/10 text-foreground"
                            : "border-border/60 bg-card text-foreground hover:border-primary/50",
                      )}
                    >
                      {ask?.status === "refused" && (
                        <Ban className={cn("h-3.5 w-3.5 shrink-0",
                          !active && "text-rose-600 dark:text-rose-400")} aria-hidden />
                      )}
                      {ask?.status === "open" && (
                        <Clock className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />
                      )}
                      {picked && !active && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                      )}
                      {held && <Check className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />}
                      <span className="break-all">{value}</span>
                    </button>
                  );
                })}
                {adding !== group.kind && (
                  <button
                    type="button"
                    onClick={() => { setAdding(group.kind); setDraft(""); }}
                    className="flex h-11 items-center gap-1 rounded-xl border-2 border-dashed border-border/70 px-3 text-sm font-bold text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
                  >
                    <Plus className="h-4 w-4" />
                    {group.addLabel}
                  </button>
                )}
              </div>
              {adding === group.kind && (
                <div className="mt-2 flex items-center gap-2">
                  <Input
                    autoFocus
                    value={draft}
                    maxLength={VALUE_MAX}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter") commitDraft(group); }}
                    placeholder={group.placeholder}
                    className="h-11 rounded-xl bg-background text-sm"
                  />
                  <Button type="button" size="sm" className="h-11 shrink-0 rounded-xl"
                    disabled={!draft.trim()} onClick={() => commitDraft(group)}>
                    {t("catalog.variantAdd")}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="h-11 shrink-0 rounded-xl"
                    onClick={() => setAdding("")}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </section>
          ))}

          <div className="rounded-2xl border border-border/60 bg-muted/30 p-3">
            <p className="text-xs font-bold text-muted-foreground">{t("catalog.variantPreview")}</p>
            <p className="mt-0.5 text-base font-black leading-snug">{shelfName}</p>
            {!size && !colour && (
              <p className="mt-1 text-xs font-medium text-muted-foreground">
                {t("catalog.variantNone")}
              </p>
            )}
            {restocks && (
              <p className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {t("catalog.variantRestock")}
              </p>
            )}
            {!restocks && size && colour && (
              <p className="mt-1 text-xs font-medium text-muted-foreground">
                {t("catalog.variantNew")}
              </p>
            )}
            {unlisted && (
              <p className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                {t("catalog.variantShopOnly")}
              </p>
            )}
            {chosenAsk && (
              <p className={cn("mt-1 text-xs font-semibold",
                chosenAsk.status === "refused"
                  ? "text-rose-600 dark:text-rose-400" : "text-amber-700 dark:text-amber-400")}>
                {askWords(chosenAsk, chosenAskValue)}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2 border-t border-border/40 pt-4">
          {staged.length > 0 && (
            <p className="text-xs font-bold text-muted-foreground">
              {t("catalog.selectedCount").replace("{n}", String(staged.length))}
            </p>
          )}
          <Button
            className="h-12 w-full rounded-xl text-sm font-black tracking-wide"
            disabled={!size && !colour}
            onClick={() => {
              onStage(size, colour);
              // The rep works down the list size by size, so the sheet empties after each tap.
              setSize("");
              setColour("");
            }}
          >
            {isStaged ? t("catalog.variantRemove") : t("catalog.variantStage")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
