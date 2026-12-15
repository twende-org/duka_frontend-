import { useCallback, useEffect, useState } from "react";
import { Banknote, CheckCircle2, ChevronDown, Clock, Wallet, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader } from "@/components/common/Loader";
import { formatTZS } from "@/data/mockData";
import { useI18n } from "@/lib/i18n";
import {
  fetchPayoutBoard, payCatalogCredits,
  type PayoutBoard, type PayoutCredit, type PayoutPerson,
} from "@/lib/api/domains/catalogCurator";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/** The windows the desk thinks in. "All" is 0 so the server skips the date filter. */
const WINDOWS = [
  { key: 7, label: "admin.payoutWeek" },
  { key: 30, label: "admin.payoutMonth" },
  { key: 0, label: "admin.payoutAll" },
] as const;

const METHODS = ["M-Pesa", "Tigo Pesa", "Airtel Money", "Halopesa"];

/** A statement opens with this many rows: enough to check a figure, short enough to
 *  read on a phone without scrolling past the pay button twice. */
const STATEMENT_PREVIEW = 25;

function dayOf(iso?: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString();
}

function initialsOf(email: string): string {
  const handle = email.split("@")[0] || "?";
  return handle.slice(0, 2).toUpperCase();
}

function AdminPayouts() {
  const { t } = useI18n();
  const [board, setBoard] = useState<PayoutBoard | null>(null);
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [showAllLines, setShowAllLines] = useState(false);
  const [paying, setPaying] = useState<PayoutPerson | null>(null);
  const [rows, setRows] = useState("");
  const [reference, setReference] = useState("");
  const [final, setFinal] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setBoard(await fetchPayoutBoard({ days: days || undefined }));
    } catch (err: any) {
      toast.error(err?.message || t("admin.payoutLoadFailed"));
    } finally {
      setLoading(false);
    }
  }, [days, t]);

  useEffect(() => { load(); }, [load]);

  const rate = board?.rate ?? {
    bundleRows: 50, bundleAmount: 10000, rowValue: 200,
    aiBundleAmount: 5000, aiRowValue: 100, currency: "TZS",
  };
  const people = board?.people ?? [];
  const totalUnpaid = people.reduce((sum, person) => sum + person.openAmount, 0);

  const openSheet = (person: PayoutPerson) => {
    setPaying(person);
    setRows(String(Math.max(person.bundlesReady, 1) * rate.bundleRows));
    setReference("");
    setFinal(false);
  };

  const requestedRows = Math.max(0, Number(rows) || 0);
  const payable = paying
    ? Math.min(requestedRows || 0, paying.open)
    : 0;
  // What settling `payable` rows actually costs. The server pays the oldest unpaid rows and
  // sums the value stamped on each, so once a person has both kinds of row a single rate
  // cannot reproduce the receipt — the screen has to add up the same rows instead.
  const unpaidOldest = paying
    ? (board?.credits ?? [])
        .filter((credit) => credit.earner === paying.earner && credit.status === "open")
        .slice()
        .reverse()
    : [];
  const payableAmount = unpaidOldest.slice(0, payable).reduce((sum, credit) => sum + credit.amount, 0);
  const shortOfBundle = paying ? payable < rate.bundleRows && !final : false;
  const canConfirm = Boolean(paying) && payable > 0 && reference.trim().length > 0 && !shortOfBundle && !busy;

  const handlePay = async () => {
    if (!paying || !canConfirm) return;
    setBusy(true);
    try {
      const receipt = await payCatalogCredits({
        earner: paying.earner,
        reference: reference.trim(),
        rows: payable,
        final,
      });
      toast.success(`${paying.earnerEmail} — ${formatTZS(receipt.amount)} (${receipt.reference})`);
      if (receipt.leftWaiting > 0) {
        toast.info(t("admin.payoutLeftWaiting").replace("{n}", String(receipt.leftWaiting)));
      }
      setPaying(null);
      load();
    } catch (err: any) {
      toast.error(err?.message || t("admin.payoutRefused"));
    } finally {
      setBusy(false);
    }
  };

  const creditsFor = (earner: string): PayoutCredit[] =>
    (board?.credits ?? []).filter((credit) => credit.earner === earner);

  return (
    <div>
      <div className="page-header flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="page-title">{t("admin.payoutTitle")}</h1>
          <p className="page-description">
            {t("admin.payoutRateLine")
              .replace("{amount}", formatTZS(rate.bundleAmount))
              .replace("{rows}", String(rate.bundleRows))
              .replace("{each}", formatTZS(rate.rowValue))}
          </p>
          <p className="text-sm text-muted-foreground mt-1">
            {t("admin.payoutRateLineAi")
              .replace("{aiAmount}", formatTZS(rate.aiBundleAmount))
              .replace("{rows}", String(rate.bundleRows))
              .replace("{aiEach}", formatTZS(rate.aiRowValue))}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {WINDOWS.map((win) => (
            <button
              key={win.key}
              onClick={() => setDays(win.key)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                days === win.key
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:bg-muted",
              )}
            >
              {t(win.label)}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="stat-card flex items-center gap-3">
          <Wallet className="h-5 w-5 text-primary" />
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide">{t("admin.payoutTotalUnpaid")}</p>
            <p className="text-lg font-bold text-foreground">{formatTZS(totalUnpaid)}</p>
          </div>
        </div>
        <div className="stat-card flex items-center gap-3">
          <Banknote className="h-5 w-5 text-success" />
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide">{t("admin.payoutBundlesReady")}</p>
            <p className="text-lg font-bold text-foreground">
              {people.reduce((sum, person) => sum + person.bundlesReady, 0)}
            </p>
          </div>
        </div>
        <div className="stat-card flex items-center gap-3">
          <Clock className="h-5 w-5 text-warning" />
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide">{t("admin.payoutWaitingReview")}</p>
            <p className="text-lg font-bold text-foreground">
              {people.reduce((sum, person) => sum + person.waitingReview, 0)}
            </p>
          </div>
        </div>
      </div>

      {loading && !board ? (
        <div className="flex justify-center py-12"><Loader size={24} /></div>
      ) : people.length === 0 ? (
        <div className="stat-card text-center py-12">
          <Banknote className="mx-auto h-12 w-12 text-muted-foreground mb-3" />
          <p className="font-medium text-foreground">{t("admin.payoutEmpty")}</p>
          <p className="text-sm text-muted-foreground mt-1">{t("admin.payoutEmptyHint")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {people.map((person) => {
            const expanded = openFor === person.earner;
            const lines = creditsFor(person.earner);
            // One lead approving everything is a fact about the desk, not about each
            // row, so it belongs once in the heading rather than on all 53 lines. It
            // earns its place back the moment two leads have signed the same person's work.
            const approvers = new Set(lines.map((credit) => credit.decidedByEmail).filter(Boolean));
            const showApprover = approvers.size > 1;
            const shown = showAllLines ? lines : lines.slice(0, STATEMENT_PREVIEW);
            return (
              <div key={person.earner} className="stat-card">
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-black text-primary">
                    {initialsOf(person.earnerEmail)}
                  </div>
                  <div className="flex-1 min-w-[140px]">
                    <button
                      onClick={() => {
                        setShowAllLines(false);
                        setOpenFor(expanded ? null : person.earner);
                      }}
                      className="flex items-center gap-1.5 text-left font-medium text-foreground hover:text-primary"
                    >
                      {person.earnerEmail || person.earner}
                      <ChevronDown className={cn("h-4 w-4 transition-transform", expanded && "rotate-180")} />
                    </button>
                    <p className="text-xs text-muted-foreground">
                      {t("admin.payoutShortBy")
                        .replace("{filed}", String(person.filed))
                        .replace("{approved}", String(person.accepted))}
                      {person.waitingReview > 0 && ` · ${person.waitingReview} ${t("admin.payoutAwaitingTail")}`}
                      {person.turnedDown > 0 && ` · ${person.turnedDown} ${t("admin.payoutTurnedDownTail")}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-foreground">{formatTZS(person.openAmount)}</p>
                    <p className="text-xs text-muted-foreground">
                      {person.open} {t("admin.payoutRowsTail")}
                      {person.openAi > 0 && ` · ${person.openAi} ${t("admin.payoutCameraTail")}`}
                      {person.bundlesReady === 0 && person.open > 0
                        ? ` · ${t("admin.payoutShortOfBundle").replace("{n}", String(person.nextBundleIn))}`
                        : ""}
                    </p>
                  </div>
                  <div className="text-right hidden sm:block">
                    <p className="font-semibold text-success">{formatTZS(person.paidAmount)}</p>
                    <p className="text-xs text-muted-foreground">{t("admin.payoutPaidTail")}</p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => openSheet(person)}
                    disabled={person.open === 0}
                    className="bg-success hover:bg-success/90 text-success-foreground"
                  >
                    <Wallet className="h-4 w-4 mr-1" />{t("admin.payoutPay")}
                  </Button>
                </div>

                {expanded && (
                  <div className="mt-3 border-t pt-3 space-y-1.5">
                    {lines.length === 0 ? (
                      <p className="text-sm text-muted-foreground">{t("admin.payoutNoRows")}</p>
                    ) : shown.map((credit) => (
                      <div key={credit.id} className="flex items-center gap-3 text-sm">
                        {credit.status === "paid" ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                        ) : credit.status === "void" ? (
                          <XCircle className="h-4 w-4 shrink-0 text-destructive" />
                        ) : (
                          <Clock className="h-4 w-4 shrink-0 text-warning" />
                        )}
                        <span className="flex flex-1 min-w-0 items-center gap-1.5 text-foreground">
                          <span className="min-w-0 truncate">{credit.rowName}</span>
                          {credit.viaAi && (
                            <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {t("admin.payoutCameraTag")}
                            </span>
                          )}
                        </span>
                        <span className="text-xs text-muted-foreground whitespace-nowrap">
                          {showApprover && `${credit.decidedByEmail || "—"} · `}{dayOf(credit.decidedAt)}
                        </span>
                        <span className="text-xs font-semibold text-foreground whitespace-nowrap">
                          {formatTZS(credit.amount)}
                        </span>
                        {credit.status === "void" && credit.voidReason && (
                          <span className="text-xs text-destructive whitespace-nowrap hidden md:inline">{credit.voidReason}</span>
                        )}
                        {credit.status === "paid" && credit.paymentReference && (
                          <span className="text-xs text-muted-foreground whitespace-nowrap">{credit.paymentReference}</span>
                        )}
                      </div>
                    ))}
                    {lines.length > STATEMENT_PREVIEW && !showAllLines && (
                      <button
                        onClick={() => setShowAllLines(true)}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        {t("admin.payoutShowAll").replace("{n}", String(lines.length))}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(paying)} onOpenChange={(next) => { if (!next) setPaying(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("admin.payoutSheetTitle").replace("{name}", paying?.earnerEmail || "")}
            </DialogTitle>
          </DialogHeader>
          {paying && (
            <div className="space-y-4 mt-2">
              <div className="rounded-lg bg-muted/50 p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("admin.payoutUnpaidRows")}</span>
                  <span className="font-medium">
                    {paying.open}
                    {paying.openAi > 0 && ` · ${paying.openAi} ${t("admin.payoutCameraTail")}`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("admin.payoutBundlesReady")}</span>
                  <span className="font-medium">{paying.bundlesReady}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("admin.payoutValueEach")}</span>
                  <span className="font-medium">
                    {formatTZS(rate.rowValue)} · {formatTZS(rate.aiRowValue)} {t("admin.payoutCameraTag")}
                  </span>
                </div>
              </div>

              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">{t("admin.payoutRows")}</label>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={1}
                    max={paying.open}
                    value={rows}
                    onChange={(event) => setRows(event.target.value)}
                    className="w-28"
                  />
                  {[1, 2, 3].map((count) => (
                    <Button
                      key={count}
                      variant="outline"
                      size="sm"
                      onClick={() => { setRows(String(count * rate.bundleRows)); setFinal(false); }}
                      disabled={count * rate.bundleRows > paying.open}
                    >
                      {count * rate.bundleRows}
                    </Button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">{t("admin.payoutMethod")}</label>
                <div className="flex flex-wrap gap-2">
                  {METHODS.map((method) => (
                    <button
                      key={method}
                      onClick={() => setReference(reference.startsWith(method) ? reference : method)}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                        reference.startsWith(method)
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border text-muted-foreground hover:bg-muted",
                      )}
                    >
                      {method}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">{t("admin.payoutReference")}</label>
                <Input
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder={t("admin.payoutReferenceHint")}
                />
              </div>

              <div className="rounded-lg bg-muted/50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">{t("admin.payoutAmount")}</span>
                  <span className="text-lg font-black text-foreground">{formatTZS(payableAmount)}</span>
                </div>
                {payable > 0 && payable < paying.open && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("admin.payoutAmountNote").replace("{rows}", String(payable))}
                  </p>
                )}
              </div>

              {payable < rate.bundleRows && (
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={final}
                    onChange={(event) => setFinal(event.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-primary"
                  />
                  <span>
                    {t("admin.payoutFinal")}
                    <span className="block text-xs text-muted-foreground">{t("admin.payoutFinalHint")}</span>
                  </span>
                </label>
              )}

              {shortOfBundle && (
                <p className="text-sm text-warning">
                  {t("admin.payoutShortWarn")
                    .replace("{n}", String(paying.open))
                    .replace("{rows}", String(rate.bundleRows))}
                </p>
              )}

              <Button onClick={handlePay} className="w-full" disabled={!canConfirm}>
                {busy ? <Loader size={16} /> : <Wallet className="h-4 w-4 mr-2" />}
                {t("admin.payoutConfirm")} · {formatTZS(payableAmount)}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default AdminPayouts;
