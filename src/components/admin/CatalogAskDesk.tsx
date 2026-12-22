/**
 * The answer desk: what shops are selling that the catalogue has never filed.
 *
 * A rep who stocks a 60L bucket the catalogue only offers in 20L gets their shelf anyway, and the
 * system writes a question on a lead's desk on their way past. Until this panel existed the only way
 * to read those questions was the edit feed, which lists them among typing and never expects an
 * answer — so a shop could ask every month for a year and the ask would sit in a ledger nobody opens.
 *
 * Three rules this screen inherits rather than invents:
 *
 * * A line is one thing to file, not one shout. Four shops carrying the same unfiled 20L is one line,
 *   because the work is adding 20L once; the count and the names say how many trades want it.
 * * The shop's own spelling survives the answer. "lita 60" stays "lita 60" on the card even after the
 *   size is filed as 60L, because how merchants named a thing is the evidence the next filing is made
 *   from.
 * * Marking a line answered is refused while the catalogue still has no such size, and a refusal
 *   without a reason is refused too. Both messages come from the server, and neither is paraphrased
 *   here: the sentence that explains the rule is the one a lead has to read before they can follow it.
 *
 * It renders nothing for a typist (the door answers 403 for them, and a locked box above the work is
 * worse than no box), and nothing when the ledger is empty in every state — an ask panel with no
 * history in it is not worth pushing the filing table down the page. The three pills split one read
 * of that ledger rather than each opening the door again, because a lead who has answered everything
 * still has to be able to reach the answers they gave.
 */
import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Inbox, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Pill } from "@/components/catalog/Pill";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { cn, toSafeDate } from "@/lib/utils";
import { isAuthError } from "@/lib/api/errors";
import { fieldErrorsOf, generalErrorOf } from "@/lib/api/fieldErrors";
import { toast } from "sonner";
import {
  fetchCatalogAsks,
  resolveCatalogAsks,
  type CatalogAsk,
  type CatalogAskDecision,
  type CatalogAskStatus,
} from "@/lib/api/domains/catalogCurator";

const FILTERS: CatalogAskStatus[] = ["open", "answered", "refused"];

const filterKeys: Record<CatalogAskStatus, TranslationKey> = {
  open: "admin.asksFilterOpen",
  answered: "admin.asksFilterAnswered",
  refused: "admin.asksFilterRefused",
};

/** One line is addressed by the row, the kind, the value and the state it was served in. */
const askKey = (ask: CatalogAsk) => `${ask.rowId}:${ask.kind}:${ask.value}:${ask.status}`;

function dayOf(iso?: string): string {
  const date = iso ? toSafeDate(iso) : null;
  return date ? date.toLocaleDateString() : "—";
}

function shopLine(ask: CatalogAsk, more: string): string {
  const named = ask.shopNames.slice(0, 2).join(", ");
  const rest = ask.shopNames.length - 2;
  return named ? (rest > 0 ? `${named} ${more.replace("{n}", String(rest))}` : named) : "—";
}

interface CatalogAskDeskProps {
  /** The queue is a lead's door; a typist's call to it is refused. */
  isLead: boolean;
  /** Opens the row the ask belongs to, so the size is filed where sizes are filed. */
  onOpenRow: (rowId: string, trigger: HTMLElement | null) => void;
  /** Answering changes a vertical's `asksOpen` figure, which the scoreboard reads. */
  onDecided: () => void;
}

export function CatalogAskDesk({ isLead, onOpenRow, onDecided }: CatalogAskDeskProps) {
  const { t } = useI18n();
  const [status, setStatus] = useState<CatalogAskStatus>("open");
  /** Every line the door knows about, read once: the pills filter it here rather than re-querying. */
  const [all, setAll] = useState<CatalogAsk[]>([]);
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [busy, setBusy] = useState("");
  const [refusing, setRefusing] = useState("");
  const [note, setNote] = useState("");
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isLead) return undefined;
    let cancelled = false;
    setReady(false);
    fetchCatalogAsks({ status: "all" })
      .then((list) => {
        if (cancelled) return;
        setAll(list);
        setError("");
      })
      // A lead who lost the grant mid-session gets a 403 on every desk open. Saying so would be a
      // panel of its own; the queue is not their job, so it removes itself.
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isAuthError(err)) setHidden(true);
        else setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, [isLead, reloadToken]);

  if (!isLead || hidden) return null;

  const asks = all.filter((item) => item.status === status);
  const counts = FILTERS.reduce((acc, value) => ({
    ...acc, [value]: all.filter((item) => item.status === value).length,
  }), {} as Record<CatalogAskStatus, number>);

  /** One is a different word than many in both languages, so the count picks its own key. */
  const count = (n: number, one: TranslationKey, many: TranslationKey) =>
    t(n === 1 ? one : many).replace("{n}", String(n));

  async function decide(ask: CatalogAsk, decision: CatalogAskDecision) {
    const key = askKey(ask);
    setBusy(key);
    setLineErrors((prev) => ({ ...prev, [key]: "" }));
    try {
      const answer = await resolveCatalogAsks({ askIds: ask.askIds, decision, note });
      setRefusing("");
      setNote("");
      onDecided();
      const what = decision === "answered"
        ? t("admin.asksAnsweredToast").replace("{value}", ask.value || ask.rowName)
        : t("admin.asksRefusedToast").replace("{value}", ask.value || ask.rowName);
      if (answer.skipped.length) {
        // Part of the line was answered by another lead first, so the truth about it is on the
        // server and not in this list: re-read rather than show an answer nobody gave.
        toast.warning(`${what} · ${t("admin.asksSkipped").replace("{n}", String(answer.skipped.length))}`);
        setReloadToken((prev) => prev + 1);
      } else {
        // The line leaves the queue in front of them and lands under the tab it now belongs to, with
        // the lead's own words on it — the same words the asking shops are about to be shown.
        const reply = answer.resolved[0];
        setAll((prev) => prev.map((item) => (askKey(item) === key ? {
          ...item, status: decision, note: reply?.note ?? note.trim(),
          resolvedBy: reply?.resolvedBy ?? "", resolvedAt: reply?.resolvedAt,
        } : item)));
        setStatus(decision);
        toast.success(what);
      }
    } catch (err: unknown) {
      // The two guards that fire here name a size and a row, so the sentence goes on the line it is
      // about rather than in a toast the lead has already scrolled past.
      const fields = fieldErrorsOf(err);
      const text = generalErrorOf(err) || fields.decision || fields.note || fields.askIds
        || (err instanceof Error ? err.message : String(err));
      setLineErrors((prev) => ({ ...prev, [key]: text }));
      // "Somebody answered them first" means this list is stale, not that the lead typed wrong.
      if (fields.askIds) setReloadToken((prev) => prev + 1);
    } finally {
      setBusy("");
    }
  }

  // Nothing asked and nothing answered is not a story worth pushing the filing table down the page.
  if (!all.length && !error) return null;

  return (
    <section className="stat-card space-y-3" aria-labelledby="catalog-asks-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="catalog-asks-heading" className="flex items-center gap-2 text-sm font-semibold">
          <Inbox className="h-4 w-4 text-primary" />
          {t("admin.asksHeading")}
        </h2>
        <div className="ml-auto flex gap-1.5">
          {FILTERS.map((value) => (
            <Pill key={value} active={status === value} onClick={() => setStatus(value)}>
              {t(filterKeys[value])}{counts[value] ? ` (${counts[value]})` : ""}
            </Pill>
          ))}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">{t("admin.asksDesc")}</p>

      {error && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" className="h-9" onClick={() => setReloadToken((p) => p + 1)}>
            {t("admin.asksRetry")}
          </Button>
        </div>
      )}

      {ready && !asks.length && !error && (
        <p className="text-xs text-muted-foreground">
          {status === "open" ? t("admin.asksEmptyOpen") : t("admin.asksEmptyDecided")}
        </p>
      )}

      {asks.length > 0 && (
        <ul className="space-y-2">
          {asks.map((ask) => {
            const key = askKey(ask);
            const waiting = ask.status === "open";
            const open = refusing === key;
            return (
              <li key={key}
                className={cn("rounded-lg border bg-card/50 p-3",
                  waiting ? "border-warning/30" : "border-border/60")}>
                <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm font-semibold">
                      <span className="min-w-0 break-words">{ask.rowName}</span>
                      <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-bold text-primary">
                        {ask.value
                          || (ask.kind === "colour" ? t("admin.asksUnnamedColour") : t("admin.asksUnnamedSize"))}
                      </span>
                      <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                        {ask.kind === "colour" ? t("catalog.variantColours") : t("catalog.variantSizes")}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {count(ask.shops, "admin.asksShopOne", "admin.asksShops")}
                      {" · "}{shopLine(ask, t("admin.asksShopsMore"))}
                      {" · "}
                      {waiting
                        ? `${t("admin.asksAskedOn")} ${dayOf(ask.askedAt)}`
                        : `${ask.status === "answered" ? t("admin.asksAnsweredTag") : t("admin.asksRefusedTag")}`
                          + ` ${dayOf(ask.resolvedAt)}${ask.resolvedBy ? ` · ${ask.resolvedBy}` : ""}`}
                    </p>
                    {!waiting && ask.note && (
                      <p className="mt-1 text-xs text-foreground">{ask.note}</p>
                    )}
                  </div>

                  {waiting && (
                    <div className="flex w-full flex-wrap items-center gap-1.5 lg:w-auto lg:flex-nowrap">
                      <Button variant="outline" size="sm" className="h-11 gap-1.5 px-2.5 lg:h-9"
                        onClick={(event) => onOpenRow(ask.rowId, event.currentTarget)}>
                        <ArrowUpRight className="h-4 w-4" />
                        {t("admin.asksOpenRow")}
                      </Button>
                      <Button variant="outline" size="sm" className="h-11 gap-1.5 px-2.5 text-destructive lg:h-9"
                        onClick={() => setRefusing(open ? "" : key)}>
                        <X className="h-4 w-4" />
                        {t("admin.asksRefuse")}
                      </Button>
                      <Button size="sm" className="h-11 gap-1.5 px-3 lg:h-9"
                        disabled={busy === key}
                        onClick={() => decide(ask, "answered")}>
                        <Check className="h-4 w-4" />
                        {t("admin.asksAnswer")}
                      </Button>
                    </div>
                  )}
                </div>

                {open && (
                  <div className="mt-2 space-y-2 border-t pt-2">
                    <Textarea
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder={t("admin.asksRefusePlaceholder")}
                      rows={2}
                      className="min-h-20 bg-background text-sm"
                      aria-label={t("admin.asksRefuseWhy")}
                    />
                    <div className="flex items-center gap-2">
                      <Button size="sm" className="h-11 lg:h-9"
                        disabled={!note.trim() || busy === key}
                        onClick={() => decide(ask, "refused")}>
                        {t("admin.asksRefuseSend")}
                      </Button>
                      <Button variant="ghost" size="sm" className="h-11 lg:h-9"
                        onClick={() => { setRefusing(""); setNote(""); }}>
                        {t("admin.catalogCancel")}
                      </Button>
                      <span className="text-[11px] text-muted-foreground">{t("admin.asksRefuseWhy")}</span>
                    </div>
                  </div>
                )}

                {lineErrors[key] && (
                  <p role="alert" className="mt-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
                    {lineErrors[key]}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default CatalogAskDesk;
