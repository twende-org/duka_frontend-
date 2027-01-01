/**
 * The makers list, and what kind of maker each one is settled to be.
 *
 * Every row in the catalogue defaults to ``genuine`` because a backfill knows how a company is spelled
 * and not whether the box carries that company's own name. That default is a promise at the till — parts
 * filed genuine are sold as the maker's own, with the warranty claim that travels with them — and until
 * this panel there was no way to correct it: the makers door could be read and opened at the top, never
 * edited. Twenty-nine makers were filed on an assumption.
 *
 * Three rules this screen keeps:
 *
 * * The five kinds are the backend's own. A sixth option here would save as a value no filter knows, so
 *   the dropdown reads from ``MAKER_KINDS`` and nothing invents a wording.
 * * Naming the kind is a lead's tap. A typist sees what each maker is called and who said so, because
 *   their work is the row in front of them; whether Sundown is a copy of a Bosch is a claim about the
 *   whole catalogue.
 * * The name is not editable here. Renaming a maker is a merge — the folded key, the rows standing on
 *   it, the text every shop already carries — so the list offers a kind and not a spelling.
 *
 * The decider's name is on every line for the same reason the fits queue shows one: a value that was
 * judged and a value nobody has looked at are different things to hand to a new curator.
 */
import { useEffect, useState } from "react";
import { Building2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { isAuthError } from "@/lib/api/errors";
import { fieldErrorsOf, generalErrorOf } from "@/lib/api/fieldErrors";
import { toast } from "sonner";
import {
  MAKER_KINDS,
  listCatalogMakers,
  settleCatalogMakerKind,
  type CatalogMaker,
  type CatalogMakerKind,
} from "@/lib/api/domains/catalogCurator";

const kindKeys: Record<CatalogMakerKind, TranslationKey> = {
  genuine: "admin.makerKindGenuine",
  aftermarket: "admin.makerKindAftermarket",
  copy: "admin.makerKindCopy",
  universal: "admin.makerKindUniversal",
  unbranded: "admin.makerKindUnbranded",
};

interface CatalogMakerDeskProps {
  /** Settling a kind is lead work; a typist reads the answer without a control to change it. */
  isLead: boolean;
}

export function CatalogMakerDesk({ isLead }: CatalogMakerDeskProps) {
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [makers, setMakers] = useState<CatalogMaker[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [busy, setBusy] = useState("");
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});

  /**
   * One read per pause in the typing, not per letter.
   *
   * The door answers a search of the whole vocabulary table, so a desk hunting for "Vici" on a phone
   * would otherwise page the makers list twenty times to type four characters.
   */
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    listCatalogMakers({ q: query, page: 1 })
      .then((answer) => {
        if (cancelled) return;
        setMakers(answer.makers);
        setTotal(answer.total);
        setPage(1);
        setError("");
      })
      // A curator whose grant lapsed mid-session reads 403 here. The list is a reference, not a task,
      // so it removes itself rather than sitting above the work explaining access.
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isAuthError(err)) setHidden(true);
        else setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, [query, reloadToken]);

  if (hidden) return null;

  // A kind off the five is the server's word rather than a label invented here, so the raw value shows.
  const kindLabel = (kind: string) => {
    const key = kindKeys[kind as CatalogMakerKind];
    return key ? t(key) : kind;
  };

  async function loadMore() {
    setReady(false);
    try {
      const answer = await listCatalogMakers({ q: query, page: page + 1 });
      // The table grows while a lead works it, so page two can repeat a name from page one; keying the
      // append on the id keeps one line per maker rather than the same dropdown twice.
      setMakers((prev) => {
        const seen = new Map(prev.map((maker) => [maker.id, maker]));
        for (const maker of answer.makers) seen.set(maker.id, maker);
        return [...seen.values()];
      });
      setPage(answer.page);
      setTotal(answer.total);
    } catch (err: unknown) {
      setError(generalErrorOf(err) || (err instanceof Error ? err.message : String(err)));
    } finally {
      setReady(true);
    }
  }

  async function settle(maker: CatalogMaker, kind: CatalogMakerKind) {
    if (kind === maker.brandType) return;
    setBusy(maker.id);
    setLineErrors((prev) => ({ ...prev, [maker.id]: "" }));
    try {
      const saved = await settleCatalogMakerKind(maker.id, kind);
      setMakers((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
      toast.success(t("admin.makersKindSetToast")
        .replace("{maker}", saved.name)
        .replace("{kind}", kindLabel(saved.brandType)));
    } catch (err: unknown) {
      // The sentence that explains the rule comes from the server: "this door settles the kind only"
      // and "no maker with that id" are different news, and only one of them is about the tap.
      const fields = fieldErrorsOf(err);
      const text = generalErrorOf(err) || fields.brand_type || fields.brandType
        || (err instanceof Error ? err.message : String(err));
      setLineErrors((prev) => ({ ...prev, [maker.id]: text }));
      if (/with that id/i.test(text)) {
        // Somebody merged or retired this maker while the list was open, so every line on screen is
        // the previous page rather than the vocabulary. Re-read it instead of leaving a stale name.
        setReloadToken((prev) => prev + 1);
      }
    } finally {
      setBusy("");
    }
  }

  // Nothing filed at all is not worth pushing the work down the page; a search that answers nothing is
  // news about the search, so that one still says so.
  if (ready && !makers.length && !query && !error) return null;

  return (
    <section className="stat-card space-y-3" aria-labelledby="catalog-makers-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="catalog-makers-heading" className="flex items-center gap-2 text-sm font-semibold">
          <Building2 className="h-4 w-4 text-primary" />
          {t("admin.makersHeading")}
        </h2>
        {total > 0 && (
          <span className="text-[11px] font-medium text-muted-foreground">
            {t("admin.makersCount").replace("{n}", String(total))}
          </span>
        )}
        <div className="relative ml-auto w-full sm:w-56">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={t("admin.makersSearch")}
            className="pl-9"
            aria-label={t("admin.makersSearch")}
          />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">{t("admin.makersDesc")}</p>

      {error && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" className="h-9"
            onClick={() => { setError(""); setReloadToken((prev) => prev + 1); }}>
            {t("admin.makersRetry")}
          </Button>
        </div>
      )}

      {ready && !!query && !makers.length && !error && (
        <p className="text-xs text-muted-foreground">{t("admin.makersEmptySearch")}</p>
      )}

      {makers.length > 0 && (
        <ul className="space-y-2">
          {makers.map((maker) => (
            <li key={maker.id} className="rounded-lg border border-border/60 bg-card/50 p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm font-semibold">
                    <span className="min-w-0 break-words">{maker.name}</span>
                    <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                      {t("admin.makersRows").replace("{n}", String(maker.rows))}
                    </span>
                  </p>
                  <p className={cn("mt-0.5 text-[11px]",
                    maker.typeSetBy ? "text-muted-foreground" : "font-medium text-warning")}>
                    {maker.typeSetBy
                      ? `${t("admin.makersSettledBy")} ${maker.typeSetBy}`
                      : t("admin.makersUndecided")}
                  </p>
                </div>

                {isLead ? (
                  <label className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {t("admin.makersKindLabel")}
                    </span>
                    <select
                      value={maker.brandType}
                      disabled={busy === maker.id}
                      aria-label={`${maker.name} — ${t("admin.makersKindLabel")}`}
                      onChange={(event) => settle(maker, event.target.value as CatalogMakerKind)}
                      className="h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:h-9 sm:w-auto"
                    >
                      {MAKER_KINDS.map((kind) => (
                        <option key={kind} value={kind}>{kindLabel(kind)}</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <span className="rounded-md bg-primary/10 px-2 py-1 text-[11px] font-bold text-primary">
                    {kindLabel(maker.brandType)}
                  </span>
                )}
              </div>

              {!isLead && (
                <p className="mt-1 text-[11px] text-muted-foreground">{t("admin.makersKindLeadOnly")}</p>
              )}

              {lineErrors[maker.id] && (
                <p role="alert"
                  className="mt-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
                  {lineErrors[maker.id]}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {makers.length < total && (
        <Button variant="outline" size="sm" className="h-11 w-full lg:h-9 lg:w-auto"
          disabled={!ready} onClick={() => loadMore()}>
          {t("admin.makersLoadMore")}
        </Button>
      )}
    </section>
  );
}

export default CatalogMakerDesk;
