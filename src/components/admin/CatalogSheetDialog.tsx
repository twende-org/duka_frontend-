/**
 * "Excel sheet" for the staff filing desk — a typist takes a list out, fills it at the shop,
 * and brings it back to be judged line by line before anything is written.
 *
 * Nothing here files a row. The verdict screen exists because a sheet of 40 products is where
 * one misspelling becomes four shelves, and a typist who finds that out on the server has to
 * go through whoever holds the terminal. The refused lines come out of this dialog with their
 * spreadsheet row numbers, so the fix happens in the same file.
 *
 * Two answers do not come from the phone: whether the catalogue already holds the product (the
 * clash read is asked for every row that passes locally, because the server owns that rule) and
 * the daily filing cap (only the server knows it).
 */
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle, Check, Download, FileSpreadsheet, Loader2, Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { fetchCatalogClash, type CatalogWord } from "@/lib/api/domains/catalogCurator";
import {
  CATALOG_COLUMNS,
  downloadCatalogSheet,
  downloadProblemsCsv,
  judgeRows,
  parseCatalogFile,
  type SheetVerdict,
} from "@/lib/excel/catalogWorkbook";

interface CatalogSheetDialogProps {
  open: boolean;
  onClose: () => void;
  sectionKey: string;
  sectionLabel: string;
  words: CatalogWord[];
}

const SHOWN_PROBLEMS = 3;

export function CatalogSheetDialog({ open, onClose, sectionKey, sectionLabel, words }: CatalogSheetDialogProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"download" | "upload">("download");
  const [fileName, setFileName] = useState("");
  const [verdicts, setVerdicts] = useState<SheetVerdict[] | null>(null);
  const [sheetErrors, setSheetErrors] = useState<{ unknown: string[]; missing: string[] } | null>(null);
  const [parsing, setParsing] = useState(false);
  const [checked, setChecked] = useState({ done: 0, total: 0 });
  const [sweepFailed, setSweepFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  // A second file chosen while the first is still being swept must not have its answers applied.
  const seq = useRef(0);

  useEffect(() => {
    if (!open) {
      seq.current += 1;
      setVerdicts(null);
      setSheetErrors(null);
      setFileName("");
      setChecked({ done: 0, total: 0 });
      setSweepFailed(false);
      setShowAll(false);
      setDownloadError("");
      setTab("download");
    }
  }, [open]);

  const counts = {
    ready: verdicts?.filter((row) => row.status === "ready").length ?? 0,
    refused: verdicts?.filter((row) => row.status === "refused").length ?? 0,
    repeat: verdicts?.filter((row) => row.status === "repeat").length ?? 0,
  };
  const sweeping = checked.total > 0 && checked.done < checked.total && !sweepFailed;
  // While the catalogue read is still answering, "ready" is a guess. A typist who starts reading
  // three and sees two land has learned not to trust the screen.
  const readyShown = sweeping ? "…" : counts.ready;

  async function sweepIntoCatalogue(rows: SheetVerdict[]) {
    const token = seq.current;
    const working = [...rows];
    const queue = working.filter((row) => row.status === "ready");
    setChecked({ done: 0, total: queue.length });
    if (!queue.length) return;

    let cursor = 0;
    let done = 0;
    let stalled = false;
    const worker = async () => {
      while (cursor < queue.length && !stalled) {
        const verdict = queue[cursor];
        cursor += 1;
        try {
          const clash = await fetchCatalogClash({
            name: verdict.cells.name, brand: verdict.cells.brand, barcode: verdict.cells.barcode,
          });
          const hit = clash.name ?? clash.barcode;
          if (hit) {
            const slot = working.findIndex((row) => row.line === verdict.line);
            working[slot] = {
              ...verdict, status: "repeat",
              reasonKey: "admin.catalogSheetErrInCatalog", detail: hit.rowName,
            };
          }
        } catch {
          // The catalogue read is the one check that can fail offline; a typist must still see
          // the rest of the verdicts, so the sweep stops rather than turning every row red.
          stalled = true;
          break;
        }
        done += 1;
        if (seq.current === token) setChecked({ done, total: queue.length });
      }
    };

    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));
    if (seq.current !== token) return;
    setVerdicts(working);
    setChecked({ done, total: queue.length });
    setSweepFailed(stalled);
  }

  async function handleFile(file: File) {
    seq.current += 1;
    setFileName(file.name);
    setParsing(true);
    setVerdicts(null);
    setSheetErrors(null);
    setSweepFailed(false);
    setShowAll(false);
    setChecked({ done: 0, total: 0 });
    try {
      const parsed = await parseCatalogFile(file);
      if (parsed.unknownHeaders.length || parsed.missingHeaders.length) {
        setSheetErrors({ unknown: parsed.unknownHeaders, missing: parsed.missingHeaders });
        return;
      }
      const judged = judgeRows(parsed.rows, { sectionKey, words });
      setVerdicts(judged);
      void sweepIntoCatalogue(judged);
    } catch {
      setSheetErrors({ unknown: [], missing: [] });
    } finally {
      setParsing(false);
    }
  }

  const problems = verdicts?.filter((row) => row.status !== "ready") ?? [];
  const listed = showAll ? problems : problems.slice(0, SHOWN_PROBLEMS);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] max-w-2xl overflow-y-auto sm:w-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            {t("admin.catalogSheetTitle")}
          </DialogTitle>
          <DialogDescription>{sectionLabel} — {t("admin.catalogSheetDesc")}</DialogDescription>
        </DialogHeader>

        <div className="flex rounded-xl bg-muted p-1">
          {(["download", "upload"] as const).map((key) => (
            <button
              key={key} type="button"
              className={cn("flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition-colors",
                tab === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground")}
              onClick={() => setTab(key)}
            >
              {key === "download" ? t("admin.catalogSheetTabDownload") : t("admin.catalogSheetTabUpload")}
            </button>
          ))}
        </div>

        {tab === "download" && (
          <div className="space-y-3">
            <div className="rounded-xl border bg-card/50 p-3">
              <p className="text-sm font-semibold">{t("admin.catalogSheetColumns")}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {CATALOG_COLUMNS.map((column) => (
                  <span key={column.key} className={cn("rounded-full px-2.5 py-1 text-xs",
                    column.required ? "bg-primary/10 font-semibold text-primary" : "bg-muted text-muted-foreground")}>
                    {column.key}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{t("admin.catalogSheetRequiredNote")}</p>
            </div>

            <div className="flex gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0 text-primary" />
              <span>{t("admin.catalogSheetBlankRule")}</span>
            </div>

            {downloadError && (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {downloadError}
              </p>
            )}

            <Button className="w-full gap-2" disabled={!sectionKey || !words.length}
              onClick={async () => {
                setDownloadError("");
                try {
                  await downloadCatalogSheet({ sectionKey, sectionLabel, words });
                } catch {
                  setDownloadError(t("admin.catalogSheetDownloadFailed"));
                }
              }}>
              <Download className="h-4 w-4" />
              {t("admin.catalogSheetDownload")} {sectionLabel}
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              {words.length} {t("admin.catalogSheetWordsUnit")}
            </p>
            {!words.length && (
              <p className="text-center text-xs text-muted-foreground">{t("admin.catalogSheetNoWords")}</p>
            )}
          </div>
        )}

        {tab === "upload" && (
          <div className="space-y-3">
            <input ref={fileRef} type="file" accept=".csv,.xlsx,text/csv" className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleFile(file);
                event.target.value = "";
              }} />

            {!verdicts && !sheetErrors && (
              <Button variant="outline" className="w-full gap-2" disabled={parsing}
                onClick={() => fileRef.current?.click()}>
                {parsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {t("admin.catalogSheetPick")}
              </Button>
            )}

            {fileName && (
              <button type="button"
                className="flex w-full items-center gap-3 rounded-xl border bg-card/50 p-3 text-left"
                onClick={() => fileRef.current?.click()}>
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary/10 text-primary">
                  <FileSpreadsheet className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{fileName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {verdicts
                      ? `${verdicts.length} ${t("admin.catalogSheetRows")} · ${t("admin.catalogSheetChangeFile")}`
                      : t("admin.catalogSheetChangeFile")}
                  </span>
                </span>
              </button>
            )}

            {sheetErrors && (sheetErrors.unknown.length > 0 || sheetErrors.missing.length > 0) && (
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                {sheetErrors.unknown.length > 0 && (
                  <p>
                    <span className="font-semibold">{t("admin.catalogSheetUnknownCols")}: </span>
                    {sheetErrors.unknown.join(", ")}
                  </p>
                )}
                {sheetErrors.missing.length > 0 && (
                  <p className="mt-1">
                    <span className="font-semibold">{t("admin.catalogSheetMissingCols")}: </span>
                    {sheetErrors.missing.join(", ")}
                  </p>
                )}
              </div>
            )}

            {sheetErrors && sheetErrors.unknown.length === 0 && sheetErrors.missing.length === 0 && (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {t("admin.catalogSheetReadFailed")}
              </p>
            )}

            {verdicts && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { value: readyShown, label: t("admin.catalogSheetReady"), tone: "text-emerald-600" },
                    { value: counts.refused, label: t("admin.catalogSheetRefused"), tone: "text-destructive" },
                    { value: counts.repeat, label: t("admin.catalogSheetRepeat"), tone: "text-amber-600" },
                  ].map((box) => (
                    <div key={box.label} className="rounded-xl border bg-card/50 py-2.5 text-center">
                      <p className={cn("text-2xl font-bold leading-tight tabular-nums", box.tone)}>{box.value}</p>
                      <p className="text-[11px] text-muted-foreground">{box.label}</p>
                    </div>
                  ))}
                </div>

                {sweeping && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t("admin.catalogSheetChecking")} {checked.done}/{checked.total}
                  </p>
                )}

                {sweepFailed && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {t("admin.catalogSheetSweepFailed")}
                  </p>
                )}

                {problems.length > 0 && (
                  <div className="rounded-xl border bg-card/50 p-3">
                    <p className="text-sm font-semibold">{t("admin.catalogSheetWhy")}</p>
                    <ul className="mt-1 divide-y">
                      {listed.map((verdict) => (
                        <li key={verdict.line} className="flex gap-2.5 py-2.5">
                          <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                            verdict.status === "refused" ? "bg-destructive" : "bg-amber-500")} />
                          <div className="min-w-0">
                            <p className="text-sm">
                              <span className="font-semibold">{t("admin.catalogSheetLine")} {verdict.line}</span>
                              {verdict.cells.name && (
                                <span className="text-muted-foreground"> — {verdict.cells.name}</span>
                              )}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {verdict.reasonKey ? t(verdict.reasonKey) : ""}{verdict.detail ? `: ${verdict.detail}` : ""}
                              {verdict.firstLine ? ` (${t("admin.catalogSheetLine")} ${verdict.firstLine})` : ""}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                    {problems.length > SHOWN_PROBLEMS && (
                      <button type="button" className="mt-1 text-xs font-semibold text-primary"
                        onClick={() => setShowAll((prev) => !prev)}>
                        {showAll ? t("admin.catalogSheetHide")
                          : `${t("admin.catalogSheetShowAll")} ${problems.length}`}
                      </button>
                    )}
                  </div>
                )}

                {counts.ready > 0 && problems.length === 0 && (
                  <p className="flex items-center gap-2 rounded-xl border border-emerald-600/30 bg-emerald-600/5 p-3 text-sm">
                    <Check className="h-4 w-4 text-emerald-600" />
                    {t("admin.catalogSheetAllClear")}
                  </p>
                )}

                <p className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
                  {readyShown} {t("admin.catalogSheetPendingNote")}
                </p>

                <Button className="w-full gap-2" disabled>
                  <Upload className="h-4 w-4" />
                  {t("admin.catalogSheetSend")} {readyShown}
                </Button>
                <p className="-mt-1 text-center text-xs text-muted-foreground">
                  {t("admin.catalogSheetSendSoon")}
                </p>

                {problems.length > 0 && (
                  <Button variant="outline" className="w-full gap-2"
                    onClick={() => downloadProblemsCsv(verdicts, sectionKey, t)}>
                    <Download className="h-4 w-4" />
                    {t("admin.catalogSheetProblems")}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
