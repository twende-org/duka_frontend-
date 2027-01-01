/**
 * The fits nobody has checked: a typist's "this goes on that", judged against the part.
 *
 * A fit claim is not a note on a row — it is the answer a merchant gives a customer standing at the
 * counter with a chassis number. `?fits=Hiace` reads the pair the moment a shop stocks the row, with no
 * review gate, deliberately, so a lead's backlog cannot empty a shelf. That makes this queue the one
 * place a wrong claim gets caught, and until now it had no surface: a fit was typed at the filing form
 * and never looked at again.
 *
 * Three rules this screen keeps:
 *
 * * The whole branch, never a bare word. `GL` is a Toyota model and somebody else's, so a line reads
 *   "Toyota > Hiace" — the sentence a rep will repeat, not a fragment to guess at.
 * * Confirming is not editing. The row keeps its reviewer state, its owner and its live flag: a second
 *   pair of eyes on a fit must not quietly republish somebody's typing, and the desk never sends an
 *   `is_active` or a `review_status` here.
 * * A decision is attributable. The server writes who flipped it and when into the catalogue's own
 *   trail, so the panel shows the person's name it got back rather than a green tick that means nothing.
 *
 * A qualifying sentence travels with the confirm ("front only"), because a fit that is true for one
 * axle is not a refusal — the customer asking about the other one still needs to be told. Leaving the
 * box empty keeps whatever the typist already wrote instead of wiping it with an absent note.
 */
import { useEffect, useState } from "react";
import { ArrowUpRight, Check, ShieldCheck, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Pill } from "@/components/catalog/Pill";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { cn, toSafeDate } from "@/lib/utils";
import { isAuthError } from "@/lib/api/errors";
import { generalErrorOf } from "@/lib/api/fieldErrors";
import { toast } from "sonner";
import {
  fetchCatalogFitmentClaims,
  verifyCatalogFitmentClaim,
  type CatalogClaimState,
  type CatalogFitmentClaim,
} from "@/lib/api/domains/catalogCurator";

const FILTERS: CatalogClaimState[] = ["unverified", "verified"];

const filterKeys: Record<CatalogClaimState, TranslationKey> = {
  unverified: "admin.fitsFilterWaiting",
  verified: "admin.fitsFilterChecked",
  all: "admin.fitsFilterWaiting",
};

/** What kind of thing a fit was filed as, in the desk's own words. */
const typeKeys: Record<string, TranslationKey> = {
  make: "admin.fitsKindMake",
  model: "admin.fitsKindModel",
  engine: "admin.fitsKindEngine",
  device: "admin.fitsKindDevice",
  other: "admin.fitsKindOther",
};

interface CatalogFitCheckDeskProps {
  /** Vertical names, so a lead reading three lanes at once knows which one a claim sits in. */
  sectionNames?: Record<string, string>;
  /** Opens the row the fit was typed on, where the fits box lives. */
  onOpenRow: (rowId: string, trigger: HTMLElement | null) => void;
  /** Checking a fit is a decision the scoreboard's owner may want re-read. */
  onDecided?: () => void;
}

export function CatalogFitCheckDesk({
  sectionNames = {}, onOpenRow, onDecided,
}: CatalogFitCheckDeskProps) {
  const { t } = useI18n();
  const [status, setStatus] = useState<CatalogClaimState>("unverified");
  /** Both states from one read, so the waiting count and the checked history cannot disagree. */
  const [all, setAll] = useState<CatalogFitmentClaim[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [busy, setBusy] = useState("");
  const [annotating, setAnnotating] = useState("");
  const [note, setNote] = useState("");
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    // One read of both states: the door counts what is waiting wherever the filter is set, so the
    // headline number and the history underneath it come from the same call and cannot disagree.
    fetchCatalogFitmentClaims({ status: "all" })
      .then((ledger) => {
        if (cancelled) return;
        setAll(ledger.claims);
        setWaiting(ledger.unverified);
        setError("");
      })
      // A curator whose grant lapsed mid-session reads 403 on this door. The queue is their own lane's
      // work, so a panel that cannot be opened removes itself rather than lecture them about access.
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isAuthError(err)) setHidden(true);
        else setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, [reloadToken]);

  if (hidden) return null;

  const claims = all.filter((claim) => (status === "verified" ? claim.verified : !claim.verified));
  const counts: Record<CatalogClaimState, number> = {
    unverified: waiting,
    verified: all.filter((claim) => claim.verified).length,
    all: all.length,
  };

  async function decide(claim: CatalogFitmentClaim, verified: boolean) {
    setBusy(claim.id);
    setLineErrors((prev) => ({ ...prev, [claim.id]: "" }));
    const written = note.trim();
    try {
      const saved = await verifyCatalogFitmentClaim(claim.id, {
        verified,
        // Only a sentence the curator actually typed is sent: an empty box means "keep what the
        // typist filed", not "erase the qualifier on a fit nobody asked about".
        ...(verified && written ? { note: written } : {}),
      });
      onDecided?.();
      setAll((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
      setWaiting((prev) => Math.max(0, prev + (verified ? -1 : 1)));
      setAnnotating("");
      setNote("");
      // The line stays under their eyes and moves to the other tab, so a desk working ten claims can
      // see what it has done without the card vanishing mid-list.
      setStatus(verified ? "verified" : "unverified");
      toast.success(verified
        ? t("admin.fitsConfirmedToast").replace("{fit}", saved.fitPath)
        : t("admin.fitsReopenedToast").replace("{fit}", saved.fitPath));
    } catch (err: unknown) {
      const text = generalErrorOf(err) || (err instanceof Error ? err.message : String(err));
      setLineErrors((prev) => ({ ...prev, [claim.id]: text }));
      // "No fit claim with that id" means somebody deleted the fit or the row, not that the curator
      // typed wrong — so the list is the thing that is stale.
      if (/with that id/i.test(text)) setReloadToken((prev) => prev + 1);
    } finally {
      setBusy("");
    }
  }

  // A lane that has never claimed a fit is not worth pushing the filing table down the page.
  if (!all.length && !error) return null;

  return (
    <section className="stat-card space-y-3" aria-labelledby="catalog-fits-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="catalog-fits-heading" className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck className="h-4 w-4 text-primary" />
          {t("admin.fitsHeading")}
        </h2>
        <div className="ml-auto flex gap-1.5">
          {FILTERS.map((value) => (
            <Pill key={value} active={status === value} onClick={() => setStatus(value)}>
              {t(filterKeys[value])}{counts[value] ? ` (${counts[value]})` : ""}
            </Pill>
          ))}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">{t("admin.fitsDesc")}</p>

      {error && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" className="h-9" onClick={() => setReloadToken((p) => p + 1)}>
            {t("admin.fitsRetry")}
          </Button>
        </div>
      )}

      {ready && !claims.length && !error && (
        <p className="text-xs text-muted-foreground">
          {status === "unverified" ? t("admin.fitsEmptyWaiting") : t("admin.fitsEmptyChecked")}
        </p>
      )}

      {claims.length > 0 && (
        <ul className="space-y-2">
          {claims.map((claim) => {
            const open = annotating === claim.id;
            const lane = sectionNames[claim.sectionKey] || claim.sectionKey;
            return (
              <li key={claim.id}
                className={cn("rounded-lg border bg-card/50 p-3",
                  claim.verified ? "border-border/60" : "border-warning/30")}>
                <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm font-semibold">
                      <span className="min-w-0 break-words">{claim.rowName || claim.name}</span>
                      <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-bold text-primary">
                        {claim.fitPath}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {lane}
                      {claim.categoryName ? ` · ${claim.categoryName}` : ""}
                      {typeKeys[claim.targetType] ? ` · ${t(typeKeys[claim.targetType])}` : ""}
                      {" · "}
                      {claim.verified
                        ? t("admin.fitsCheckedTag")
                        : t("admin.fitsClaimedTag")}
                      {claim.claimedAt ? ` ${dayOf(claim.claimedAt)}` : ""}
                      {!claim.isActive ? ` · ${t("admin.fitsRowOff")}` : ""}
                    </p>
                    {claim.note && (
                      <p className="mt-1 text-xs text-foreground">{claim.note}</p>
                    )}
                  </div>

                  <div className="flex w-full flex-wrap items-center gap-1.5 lg:w-auto lg:flex-nowrap">
                    <Button variant="outline" size="sm" className="h-11 gap-1.5 px-2.5 lg:h-9"
                      onClick={(event) => onOpenRow(claim.rowId, event.currentTarget)}>
                      <ArrowUpRight className="h-4 w-4" />
                      {t("admin.fitsOpenRow")}
                    </Button>
                    {claim.verified ? (
                      <Button variant="outline" size="sm" className="h-11 gap-1.5 px-2.5 lg:h-9"
                        disabled={busy === claim.id}
                        onClick={() => decide(claim, false)}>
                        <Undo2 className="h-4 w-4" />
                        {t("admin.fitsSendBack")}
                      </Button>
                    ) : (
                      <>
                        <Button variant="outline" size="sm" className="h-11 gap-1.5 px-2.5 lg:h-9"
                          onClick={() => {
                            setAnnotating(open ? "" : claim.id);
                            setNote(open ? "" : claim.note);
                          }}>
                          {t("admin.fitsQualify")}
                        </Button>
                        <Button size="sm" className="h-11 gap-1.5 px-3 lg:h-9"
                          disabled={busy === claim.id}
                          onClick={() => decide(claim, true)}>
                          <Check className="h-4 w-4" />
                          {t("admin.fitsConfirm")}
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {open && !claim.verified && (
                  <div className="mt-2 space-y-2 border-t pt-2">
                    <Textarea
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder={t("admin.fitsQualifyPlaceholder")}
                      rows={2}
                      className="min-h-20 bg-background text-sm"
                      aria-label={t("admin.fitsQualifyLabel")}
                    />
                    <p className="text-[11px] text-muted-foreground">{t("admin.fitsQualifyHint")}</p>
                  </div>
                )}

                {lineErrors[claim.id] && (
                  <p role="alert" className="mt-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
                    {lineErrors[claim.id]}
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

function dayOf(iso?: string): string {
  const date = iso ? toSafeDate(iso) : null;
  return date ? date.toLocaleDateString() : "";
}

export default CatalogFitCheckDesk;
