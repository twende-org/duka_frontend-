/**
 * The typist's own standing, shown on the desk they file from.
 *
 * Piecework the worker cannot count is a promise rather than a wage: the money is
 * minted the moment a lead accepts a row, and until now only the owner could read it.
 * This card closes that gap without opening a door — the server answers about whoever
 * holds the token, so there is no name to type in and nothing here can settle a payment.
 *
 * Two habits of this screen matter more than its looks. It fails silently, because a
 * payout service that is down must never hide the shelf somebody is working on; and the
 * figures are all-time rather than "this week", because a bundle of 50 is counted over
 * every unpaid row the person has, and a weekly money figure beside it would be a number
 * that adds up to nothing.
 */
import { useEffect, useState } from "react";
import { ChevronDown, Wallet } from "lucide-react";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { cn, toSafeDate } from "@/lib/utils";
import { formatTZS } from "@/data/mockData";
import { fetchMyPayoutTally, type PayoutCredit, type PayoutTally } from "@/lib/api/domains/catalogCurator";

/** The desk is for filing; the statement is a glance, not a page. */
const STATEMENT_LINES = 6;

function dayOf(iso?: string): string {
  const date = iso ? toSafeDate(iso) : null;
  return date ? date.toLocaleDateString() : "—";
}

function statusLabel(credit: PayoutCredit, t: (key: TranslationKey) => string): string {
  if (credit.status === "paid") return t("admin.earningsStatusPaid");
  if (credit.status === "void") return t("admin.earningsStatusVoid");
  return t("admin.earningsStatusOpen");
}

export default function CatalogEarningsCard({ version = 0 }: { version?: number }) {
  const { t } = useI18n();
  const [tally, setTally] = useState<PayoutTally | null>(null);
  const [showStatement, setShowStatement] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchMyPayoutTally()
      .then((answer) => { if (!cancelled) setTally(answer); })
      .catch(() => { if (!cancelled) setTally(null); });
    return () => { cancelled = true; };
  }, [version]);

  const me = tally?.me ?? null;
  // Nothing typed and nothing owed is not a story worth a card above the work.
  if (!tally || !me) return null;
  if (me.filed === 0 && me.open === 0 && me.paid === 0 && me.void === 0) return null;

  const { rate, credits } = tally;
  const ready = me.bundlesReady > 0;
  const filled = ready ? rate.bundleRows : me.waitingRows;
  const progress = Math.min(100, Math.round((filled / Math.max(1, rate.bundleRows)) * 100));
  const caption = ready
    ? t("admin.earningsReady").replace("{bundles}", String(me.bundlesReady)).replace("{rows}", String(me.waitingRows))
    : t("admin.payoutShortOfBundle").replace("{n}", String(me.nextBundleIn));

  return (
    <div className="stat-card space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Wallet className="h-4 w-4 text-primary" />
          {t("admin.earningsTitle")}
        </p>
        <div className="text-right text-[11px] text-muted-foreground">
          <p>
            {t("admin.earningsRate")
              .replace("{rows}", String(rate.bundleRows))
              .replace("{amount}", formatTZS(rate.bundleAmount))
              .replace("{each}", formatTZS(rate.rowValue))}
          </p>
          <p>
            {t("admin.earningsRateAi")
              .replace("{rows}", String(rate.bundleRows))
              .replace("{aiAmount}", formatTZS(rate.aiBundleAmount))
              .replace("{aiEach}", formatTZS(rate.aiRowValue))}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="min-w-[120px]">
          <p className="text-2xl font-black leading-none text-foreground">{formatTZS(me.openAmount)}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {t("admin.earningsOwed")} · {me.open} {t("admin.payoutRowsTail")}
          </p>
        </div>
        <div className="space-y-0.5 text-[11px] text-muted-foreground">
          <p>
            {t("admin.earningsFiled")} <span className="font-semibold text-foreground">{me.filed}</span>
            {" · "}
            {t("admin.earningsApproved")} <span className="font-semibold text-foreground">{me.accepted}</span>
            {me.filedAi > 0 && (
              <> {" · "} <span className="font-semibold text-foreground">{me.filedAi}</span> {t("admin.earningsFiledAi")} </>
            )}
          </p>
          <p>
            {me.waitingReview} {t("admin.payoutAwaitingTail")}
            {me.turnedDown > 0 && ` · ${me.turnedDown} ${t("admin.payoutTurnedDownTail")}`}
            {me.void > 0 && ` · ${me.void} ${t("admin.earningsCancelledTail")}`}
          </p>
        </div>
        {me.paid > 0 && (
          <div className="text-right">
            <p className="text-sm font-semibold text-success">{formatTZS(me.paidAmount)}</p>
            <p className="text-[11px] text-muted-foreground">{t("admin.earningsPaidTail")}</p>
          </div>
        )}
      </div>

      <div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn("h-full rounded-full transition-all", ready ? "bg-success" : "bg-primary")}
            style={{ width: `${progress}%` }}
          />
        </div>
        <p className="mt-1.5 text-[11px] text-muted-foreground">{caption}</p>
      </div>

      {credits.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setShowStatement((prev) => !prev)}
            className="flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
          >
            {showStatement ? t("admin.earningsHide") : t("admin.earningsShow")}
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showStatement && "rotate-180")} />
          </button>
          {showStatement && (
            <ul className="space-y-1 border-t pt-2">
              {credits.slice(0, STATEMENT_LINES).map((credit) => (
                <li key={credit.id} className="flex items-baseline justify-between gap-3 text-[11px]">
                  <span className="flex min-w-0 items-center gap-1.5 text-foreground">
                    <span className="min-w-0 truncate">{credit.rowName}</span>
                    {credit.viaAi && (
                      <span className="shrink-0 rounded-full bg-muted px-1.5 py-px text-[10px] text-muted-foreground">
                        {t("admin.payoutCameraTag")}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-muted-foreground">
                    {credit.status === "paid" && credit.paymentReference
                      ? `${credit.paymentReference} · `
                      : `${dayOf(credit.decidedAt)} · `}
                    {statusLabel(credit, t)}
                  </span>
                  <span className="shrink-0 font-semibold text-foreground">
                    {credit.status === "void" ? "—" : formatTZS(credit.amount)}
                  </span>
                </li>
              ))}
              {credits.length > STATEMENT_LINES && (
                <li className="text-[11px] text-muted-foreground">
                  {t("admin.earningsMore").replace("{n}", String(credits.length - STATEMENT_LINES))}
                </li>
              )}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
