/**
 * The v2 sheet intake: download a vertical's sheet, fill it anywhere, file the lines the server passes.
 *
 * The typing desk's slowest job is a paper price list: forty products, one typist, and a phone is the worst
 * place to enter them. This dialog is the other half of that — the sheet goes out as a workbook with the
 * vertical's own shelf words, makers and fits on its reference tabs, comes back filled, and every line is
 * judged by the same rules a hand-typed row passes. Nothing here decides what a line means. The reader finds
 * the `Bidhaa` tab and the server decides the rest, because a client-side copy of a rule is a rule that
 * changes twice.
 *
 * Three things are deliberate:
 *
 * - **Nothing is filed until the desk presses the last button.** A preview spends no writes and costs nothing
 *   against the daily cap, so a desk may check a file three times before it sends anything.
 * - **Every ask starts unticked.** A typist who met an unknown brand needs a lead's answer, and asking is a
 *   message to a human. The server sends its suggestion as `tickDefault`; this screen ignores it.
 * - **The refused lines come back out as a sheet.** A line number the typist cannot find in the file they are
 *   holding is a line nobody fixes, so the export keeps the header the file arrived with.
 *
 * The copy lives in `COPY` rather than in `i18n.tsx` for the same reason the Swahili reasons do: it belongs to
 * this payload's shape. A sentence that only ever appears beside a `filedViaAi` field has no business being
 * looked up by a key in a file every other screen in the app edits.
 */
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle, Check, Download, FileSpreadsheet, Loader2, Send, Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n, type Language } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { fieldErrorsOf, generalErrorOf } from "@/lib/api/fieldErrors";
import {
  fetchSheetVocabulary, previewCatalogSheet, sheetAskText, sheetReasonText, submitCatalogSheet,
  type AskCandidate, type SheetLine, type SheetPreview, type SheetSubmit,
} from "@/lib/api/domains/catalogSheet";
import { fetchCatalogCoverage, fetchCatalogWords, type CatalogSectionStat } from "@/lib/api/domains/catalogCurator";
import { downloadCatalogTemplate } from "@/lib/excel/catalogTemplate";
import { downloadRefusedCsv, readCatalogV2File, type SheetGrid } from "@/lib/excel/catalogV2Read";

/** Which wait the screen is naming, so one button cannot be pressed twice for the same reason. */
type Busy = "" | "sections" | "download" | "reading" | "preview" | "submit";

const COPY = {
  cta: { en: "Sheet Upload", sw: "Pakia Faili" },
  title: { en: "Upload a filled sheet", sw: "Pakia orodha uliyoyaza" },
  desc: { en: "The sheet is judged line by line. Nothing is filed until you press File.",
    sw: "Kila safu hukaguliwa. Hakuna kinachohifadhiwa usiogonga Hifadhi." },
  vertical: { en: "Vertical", sw: "Sehemu" },
  verticalHint: { en: "The vertical is chosen here, never read off the file.",
    sw: "Sehemu huchagwa hapa, hai somwi kutoka kwenye faili." },
  download: { en: "Download the sheet", sw: "Pakua orodha" },
  downloadHint: { en: "Its reference tabs carry the shelf words, makers and fits this vertical files today.",
    sw: "Magugenzi yake yana maneno ya rafu, chapa na vinalingana ambavyo sehemu hii huhifadhi sasa." },
  loadingVocab: { en: "Reading the vertical's words…", sw: "inasoma maneno ya sehemu hii…" },
  downloadFailed: { en: "The sheet would not build. Pick the vertical again, or file the rows one by one.",
    sw: "Orodha hajakusolewa. Chagua sehemu tena, au weka safu moja baada ya nyingine." },
  pick: { en: "Upload a filled sheet", sw: "Pakia orodha uliyoyaza" },
  changeFile: { en: "choose another file", sw: "chagua faili nyingine" },
  checking: { en: "Judging the lines…", sw: "inakagua safu…" },
  budget: { en: "{left} of {cap} rows you may still file today",
    sw: "umbado {left} kati ya {cap} unazoweza kuhifadhi leo" },
  uncapped: { en: "No daily ceiling on this account", sw: "hakuna kikomo cha siku kwa akaunti hii" },
  ok: { en: "Passes", sw: "zinapita" },
  waiting: { en: "Needs a lead", sw: "zinahitaji kiongozi" },
  refused: { en: "Refused", sw: "zimekataliwa" },
  repeat: { en: "Repeated", sw: "zinarudiwa" },
  blocked: { en: "{count} of these pass but today's ceiling has no room for them. Bring the file back tomorrow.",
    sw: "{count} wao wanapita lakini bajeti ya leo hawatoshi. Rejesha faili kesho." },
  why: { en: "What the sheet needs", sw: "kinachohitajika kwenye faili" },
  allClear: { en: "Every line passes. File it.", sw: "Kila safu inapita. Ihifadhi." },
  passesTitle: { en: "The lines that pass", sw: "Safu zinazopita" },
  showPassing: { en: "Show the {count} that pass", sw: "Onyesha {count} zinazopita" },
  hidePassing: { en: "Hide the {count} that pass", sw: "Ficha {count} zinazopita" },
  showLines: { en: "Show all {count}", sw: "Onyesha zote {count}" },
  hideLines: { en: "Show fewer", sw: "Onyesha chache" },
  stOk: { en: "passes", sw: "inapita" },
  stWaiting: { en: "needs a lead", sw: "inahitaji kiongozi" },
  stRefused: { en: "refused", sw: "imekataliwa" },
  stRepeat: { en: "repeated", sw: "inarudiwa" },
  stFiled: { en: "filed", sw: "imehifadhiwa" },
  stAlready: { en: "already filed", sw: "tayari iko kataloguni" },
  askTitle: { en: "Words a lead has to file", sw: "Maneno kiongozi anayohitaji kuweka" },
  askLead: { en: "Tick what you want asked. An unticked row stays waiting and is filed unverified.",
    sw: "Tikilia unachotaka ulizwe. Safu isiyotikiliwa hubaki kusubiri na huhifadhiwa bila uthibitisho." },
  askLines: { en: "{count} line(s)", sw: "safu {count}" },
  askAlready: { en: "a lead is already being asked", sw: "kiongozi anaulizwa tayari" },
  askUnsendable: { en: "cannot be asked from this sheet", sw: "haiwezi kuulizwa kutoka faili hili" },
  declaration: { en: "This list was typed from product photos", sw: "Orodha hii imeandikwa kutoka picha za bidhaa" },
  declarationHint: { en: "Say it so the desk's records can be checked against yours. It changes the rate a row "
      + "is credited at, never whether it files.",
    sw: "Sema ili kumbukumbu za dawati zilinganiswe na zako. Hubadili kiasi cha malipo, siwezi wa kuhifadhiwa." },
  send: { en: "File {count} lines", sw: "Hifadhi safu {count}" },
  sending: { en: "Filing…", sw: "inahifadhi…" },
  nothingToSend: { en: "No line passes yet, so there is nothing to file.",
    sw: "Hakuna safu inayopita bado, kwa hivyo hakuna cha kuhifadhi." },
  failed: { en: "The server sent the whole file back: {message}",
    sw: "Seva imerudisha faili nzima: {message}" },
  noGrant: { en: "This account is not granted a vertical to file into.",
    sw: "Akaunti hii haijapewa sehemu ya kuhifadhi." },
  filed: { en: "Filed", sw: "zimehifadhiwa" },
  byHand: { en: "typed by hand", sw: "za kuandikwa" },
  fromPhoto: { en: "read from a photo", sw: "za picha" },
  asksSent: { en: "asks sent", sw: "maswali yametumwa" },
  waitingOnLead: { en: "waiting on a lead", sw: "zakisubiri kiongozi" },
  alreadyFiled: { en: "already filed", sw: "tayari ziko kataloguni" },
  duplicates: { en: "repeats in the sheet", sw: "zinarudiwa kwenye faili" },
  again: { en: "Upload another file", sw: "Pakia faili nyingine" },
  export: { en: "Export the refused lines", sw: "Toa safu zilizokataliwa" },
  exportHint: { en: "Same columns as your file — fix it in the sheet you already have.",
    sw: "Safu wima zilezile za faili yako — ilisahi kwenye orodha ulizonayo." },
  ignoredAsks: { en: "Not asked: {list}", sw: "Haijulizwi: {list}" },
  pendingNote: { en: "Filed rows sit pending until a lead publishes them. No shop sees them before that.",
    sw: "Safu zilizohifadhiwa hubaki pending kiongozi atakayechapisha. Hakuna duka linaanza kuziona." },
} as const;

type CopyKey = keyof typeof COPY;

/** Say one line of this dialog's copy in the language the desk is reading. */
type Say = (key: CopyKey, params?: Record<string, string | number>) => string;

/** A status's colour is the fastest thing on this screen, so the pairing is decided once. */
const STATUS_TONE: Record<string, string> = {
  ok: "text-emerald-600",
  filed: "text-emerald-600",
  waiting: "text-amber-600",
  "already-filed": "text-muted-foreground",
  repeat: "text-muted-foreground",
  refused: "text-destructive",
};

/** The server's status word in the desk's language; one it has never seen is printed as it arrived. */
const STATUS_LABELS: Record<string, CopyKey> = {
  ok: "stOk", waiting: "stWaiting", refused: "stRefused", repeat: "stRepeat",
  filed: "stFiled", "already-filed": "stAlready",
};

const tickKeyOf = (ask: Pick<AskCandidate, "kind" | "foldedKey" | "value">) =>
  `${ask.kind}:${ask.foldedKey || ask.value}`;

/** How many lines of a verdict are painted before the desk is asked to scroll. */
const SHOWN_LINES = 40;

export function CatalogSheetUpload() {
  const { t, lang } = useI18n();
  const say: Say = (key, params = {}) => String(COPY[key][lang as Language] ?? COPY[key].en)
    .replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name] ?? ""));

  const [open, setOpen] = useState(false);
  const [sections, setSections] = useState<CatalogSectionStat[]>([]);
  const [sectionKey, setSectionKey] = useState("");
  const [grid, setGrid] = useState<SheetGrid | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<SheetPreview | null>(null);
  const [result, setResult] = useState<SheetSubmit | null>(null);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [fromPhotos, setFromPhotos] = useState(false);
  const [readError, setReadError] = useState("");
  const [sendError, setSendError] = useState("");
  const [busy, setBusy] = useState<Busy>("");
  const fileRef = useRef<HTMLInputElement>(null);
  // Two clicks before the screen has repainted is the only way a sheet gets filed twice. State cannot catch
  // it on its own — a render is a promise — so the door is a ref and the button's `disabled` is its sign.
  const inFlight = useRef(false);
  // A file picked while an earlier one is still being judged must not have the older verdict applied.
  const seq = useRef(0);

  useEffect(() => {
    if (open || sections.length) return;
    setBusy("sections");
    fetchCatalogCoverage()
      .then((coverage) => {
        const granted = coverage.sections.filter((entry) => entry.canWrite);
        setSections(granted);
        setSectionKey((current) => current || granted[0]?.key || "");
      })
      .catch(() => setSections([]))
      .finally(() => setBusy(""));
  }, [open, sections.length]);

  function startOver() {
    seq.current += 1;
    setGrid(null);
    setFileName("");
    setPreview(null);
    setResult(null);
    setTicks({});
    setReadError("");
    setSendError("");
    setFromPhotos(false);
  }

  const section = sections.find((entry) => entry.key === sectionKey);
  const label = section?.name || section?.nameSw || sectionKey;
  const waitingForSection = busy === "sections" && sections.length === 0;

  async function handleDownload() {
    if (!sectionKey) return;
    setBusy("download");
    setReadError("");
    try {
      const [words, vocabulary] = await Promise.all([
        fetchCatalogWords(sectionKey), fetchSheetVocabulary(sectionKey),
      ]);
      await downloadCatalogTemplate({
        sectionKey, sectionLabel: label, words,
        makers: vocabulary.makers, fits: vocabulary.fits,
      });
    } catch {
      // The reference tabs are a courtesy, not a gate: a vertical whose makers cannot be listed still has a
      // header worth filling, and a typist who cannot download anything files nothing at all.
      try {
        await downloadCatalogTemplate({ sectionKey, sectionLabel: label, words: await fetchCatalogWords(sectionKey) });
      } catch {
        setReadError(say("downloadFailed"));
      }
    } finally {
      setBusy("");
    }
  }

  async function handleFile(file: File) {
    const token = seq.current + 1;
    seq.current = token;
    setBusy("reading");
    setGrid(null);
    setPreview(null);
    setResult(null);
    setReadError("");
    setSendError("");
    setFileName(file.name);
    try {
      const read = await readCatalogV2File(file);
      if (seq.current !== token) return;
      setGrid(read);
      setBusy("preview");
      const verdict = await previewCatalogSheet({
        section: sectionKey, headers: read.headers, rows: read.rows,
      });
      if (seq.current !== token) return;
      setPreview(verdict);
      setTicks({});
    } catch (error) {
      if (seq.current !== token) return;
      setGrid(null);
      setPreview(null);
      // A file the reader refused names what is wrong with the file; a server refusal names what is wrong
      // with the whole sheet. Both reach the desk in its own language, not as a stack trace.
      const fields = fieldErrorsOf(error);
      setReadError(fields.file || generalErrorOf(error)
        || (error instanceof Error ? error.message : String(error)));
    } finally {
      if (seq.current === token) setBusy("");
    }
  }

  async function handleSend() {
    if (!grid || !preview || inFlight.current) return;
    inFlight.current = true;
    setBusy("submit");
    setSendError("");
    const asks = preview.askCandidates
      .filter((candidate) => ticks[tickKeyOf(candidate)])
      .map((candidate) => ({ kind: candidate.kind, value: candidate.value }));
    try {
      const filed = await submitCatalogSheet({
        section: sectionKey, headers: grid.headers, rows: grid.rows, asks, fromPhotos,
      });
      setResult(filed);
    } catch (error) {
      const fields = fieldErrorsOf(error);
      setSendError(say("failed", {
        message: fields.file || fields.rows || fields.section || generalErrorOf(error)
          || (error instanceof Error ? error.message : String(error)),
      }));
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  }

  const refusedOf = (lines: SheetLine[] | undefined): number[] =>
    (lines ?? []).filter((line) => line.status === "refused").map((line) => line.line);
  const sendableCount = preview ? preview.counts.ok + preview.counts.waiting : 0;

  return (
    <>
      <Button variant="outline" className="gap-2" onClick={() => setOpen(true)}>
        <Upload className="h-4 w-4" />
        {say("cta")}
      </Button>

      <Dialog open={open} onOpenChange={(next) => { if (!next) { setOpen(false); startOver(); } }}>
        <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] max-w-2xl overflow-y-auto sm:w-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-primary" />
              {say("title")}
            </DialogTitle>
            <DialogDescription>{say("desc")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <label className="block">
              <span className="text-xs font-semibold text-muted-foreground">{say("vertical")}</span>
              <select
                value={sectionKey}
                disabled={waitingForSection || Boolean(result)}
                onChange={(event) => { setSectionKey(event.target.value); startOver(); }}
                className="mt-1 h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {waitingForSection && <option value="">{t("common.loading")}</option>}
                {sections.map((entry) => (
                  <option key={entry.key} value={entry.key}>{entry.name || entry.nameSw}</option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-muted-foreground">{say("verticalHint")}</span>
            </label>

            {!waitingForSection && sections.length === 0 && (
              <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                {say("noGrant")}
              </p>
            )}

            <div className="flex gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
              <Download className="h-4 w-4 shrink-0 text-primary" />
              <span>
                {say("downloadHint")}
                {busy === "download" && (
                  <span className="mt-1 block font-semibold text-primary">{say("loadingVocab")}</span>
                )}
              </span>
            </div>

            <Button variant="outline" className="w-full gap-2"
              disabled={!sectionKey || busy !== ""} onClick={() => void handleDownload()}>
              <Download className="h-4 w-4" />
              {say("download")}{label ? ` — ${label}` : ""}
            </Button>

            <input ref={fileRef} type="file" accept=".csv,.xlsx,text/csv" className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleFile(file);
                event.target.value = "";
              }} />

            {!grid && !result && (
              <Button className="w-full gap-2" disabled={!sectionKey || busy !== ""}
                onClick={() => fileRef.current?.click()}>
                {busy === "reading" || busy === "preview"
                  ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {busy === "reading" || busy === "preview" ? say("checking") : say("pick")}
              </Button>
            )}

            {grid && !result && (
              <button type="button"
                className="flex w-full items-center gap-3 rounded-xl border bg-card/50 p-3 text-left"
                onClick={() => fileRef.current?.click()}>
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary/10 text-primary">
                  <FileSpreadsheet className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{fileName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {grid.rows.length} {t("admin.catalogSheetRows")} · {say("changeFile")}
                  </span>
                </span>
              </button>
            )}

            {readError && (
              <p className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{readError}</span>
              </p>
            )}

            {preview && !result && (
              <Verdict
                preview={preview} lang={lang} say={say}
                ticks={ticks}
                onTick={(ask, next) => setTicks((prev) => ({ ...prev, [tickKeyOf(ask)]: next }))}
                fromPhotos={fromPhotos} onDeclare={setFromPhotos}
                busy={busy} sendError={sendError} sendableCount={sendableCount}
                onSend={() => void handleSend()}
                onExport={() => grid && downloadRefusedCsv(grid, refusedOf(preview.lines), sectionKey)}
              />
            )}

            {result && (
              <Receipt
                result={result} lang={lang} say={say}
                onExport={() => grid && downloadRefusedCsv(grid, refusedOf(result.lines), sectionKey)}
                onAgain={() => { startOver(); fileRef.current?.click(); }}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function CountBoxes({ boxes }: {
  boxes: { key: string; value: number | string; label: string; tone?: string }[];
}) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {boxes.map((box) => (
        <div key={box.key} className="rounded-xl border bg-card/50 py-2.5 text-center">
          <p className={cn("text-2xl font-bold leading-tight tabular-nums", box.tone)}>{box.value}</p>
          <p className="text-[11px] leading-tight text-muted-foreground">{box.label}</p>
        </div>
      ))}
    </div>
  );
}

/**
 * One line's answer, in the order the desk acts on it: what it is, why it is refused, what would fix it.
 *
 * A clash is named rather than linked because the curation desk has no address for a row — the typist who
 * needs to see the rival asks the lead who filed it, and the row's name is what that conversation needs.
 */
function LineRow({ line, lang, say }: { line: SheetLine; lang: Language; say: Say }) {
  const labelKey = STATUS_LABELS[line.status];
  return (
    <li className="flex gap-2.5 py-2.5">
      <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
        line.status === "refused" ? "bg-destructive"
          : line.status === "waiting" ? "bg-amber-500"
            : line.status === "ok" || line.status === "filed" ? "bg-emerald-500"
              : "bg-muted-foreground/40")} />
      <div className="min-w-0">
        <p className="text-sm">
          <span className="font-semibold tabular-nums">#{line.line}</span>
          {line.name && <span className="ml-1">{line.name}</span>}
          <span className={cn("ml-2 text-xs font-semibold", STATUS_TONE[line.status] ?? "text-muted-foreground")}>
            {labelKey ? say(labelKey) : line.status}
          </span>
        </p>
        {line.problems.map((problem, index) => (
          <p key={`${problem.key}-${index}`} className="mt-0.5 text-xs text-muted-foreground">
            {sheetReasonText(problem, lang)}
          </p>
        ))}
        {line.warnings.map((warning, index) => (
          <p key={`${warning.key}-${index}`} className="mt-0.5 text-xs text-amber-700">
            {sheetReasonText(warning, lang)}
          </p>
        ))}
        {line.asks.map((ask) => (
          <p key={`${ask.kind}-${ask.foldedKey}`} className="mt-0.5 text-xs text-muted-foreground">
            {sheetAskText(ask, lang)}
          </p>
        ))}
        {line.clashWith && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {line.clashWith.name} — {line.clashWith.reviewStatus}
          </p>
        )}
        {line.advice && <p className="mt-0.5 text-xs text-primary">{line.advice}</p>}
        {line.note && <p className="mt-0.5 text-xs text-muted-foreground">{line.note}</p>}
      </div>
    </li>
  );
}

/**
 * A named list of verdicts that folds itself.
 *
 * A 150-line sheet is filed by somebody reading it, and the first thing they need is the part that is wrong.
 * So the refused lines open at their first forty and the passing lines start folded: both answers are on the
 * screen and neither of them is a wall.
 */
function LineList(props: { title: string; lines: SheetLine[]; lang: Language; say: Say; folded?: boolean }) {
  const { title, lines, lang, say, folded } = props;
  const [expanded, setExpanded] = useState(false);
  // A folded list shows nothing until it is asked for. An unfolded one is already worth reading, so it shows
  // its first forty and the rest is one tap away.
  const shown = folded ? (expanded ? lines : []) : (expanded ? lines : lines.slice(0, SHOWN_LINES));

  return (
    <div className="rounded-xl border bg-card/50 p-3">
      <p className="text-sm font-semibold">{title}</p>
      {shown.length > 0 && (
        <ul className="mt-1 divide-y">
          {shown.map((line) => <LineRow key={line.line} line={line} lang={lang} say={say} />)}
        </ul>
      )}
      {folded && (
        <button type="button" className="mt-1 text-xs font-semibold text-primary"
          onClick={() => setExpanded((prev) => !prev)}>
          {expanded ? say("hidePassing", { count: lines.length }) : say("showPassing", { count: lines.length })}
        </button>
      )}
      {!folded && lines.length > SHOWN_LINES && (
        <button type="button" className="mt-1 text-xs font-semibold text-primary"
          onClick={() => setExpanded((prev) => !prev)}>
          {expanded ? say("hideLines") : say("showLines", { count: lines.length })}
        </button>
      )}
    </div>
  );
}

function Verdict(props: {
  preview: SheetPreview; lang: Language; say: Say;
  ticks: Record<string, boolean>; onTick: (ask: AskCandidate, next: boolean) => void;
  fromPhotos: boolean; onDeclare: (next: boolean) => void;
  busy: Busy; sendError: string; sendableCount: number;
  onSend: () => void; onExport: () => void;
}) {
  const { preview, lang, say, ticks, onTick, fromPhotos, onDeclare,
    busy, sendError, sendableCount, onSend, onExport } = props;
  const problems = preview.lines.filter((line) => line.status !== "ok");
  const passing = preview.lines.filter((line) => line.status === "ok");

  return (
    <>
      <CountBoxes boxes={[
        { key: "ok", value: preview.counts.ok, label: say("ok"), tone: "text-emerald-600" },
        { key: "waiting", value: preview.counts.waiting, label: say("waiting"), tone: "text-amber-600" },
        { key: "refused", value: preview.counts.refused, label: say("refused"), tone: "text-destructive" },
        { key: "repeat", value: preview.counts.repeat, label: say("repeat"), tone: "text-muted-foreground" },
      ]} />

      <p className="text-xs text-muted-foreground">
        {preview.budget.uncapped ? say("uncapped")
          : say("budget", { left: preview.budget.left, cap: preview.budget.cap })}
      </p>

      {preview.blockedByBudget > 0 && (
        <p className="rounded-xl border border-amber-600/30 bg-amber-600/5 p-3 text-xs text-amber-800">
          {say("blocked", { count: preview.blockedByBudget })}
        </p>
      )}

      {preview.askCandidates.length > 0 && (
        <div className="space-y-2 rounded-xl border bg-card/50 p-3">
          <p className="text-sm font-semibold">{say("askTitle")}</p>
          <p className="text-xs text-muted-foreground">{say("askLead")}</p>
          {preview.askCandidates.map((candidate) => {
            const key = tickKeyOf(candidate);
            const blocked = !candidate.sendable;
            return (
              <label key={key} className={cn("flex items-start gap-2 text-sm", blocked && "opacity-60")}>
                <input type="checkbox"
                  checked={Boolean(ticks[key])}
                  disabled={blocked || busy === "submit"}
                  onChange={(event) => onTick(candidate, event.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-primary" />
                <span>
                  <span className="font-semibold">{candidate.value}</span>
                  <span className="ml-1 text-xs uppercase tracking-wide text-muted-foreground">
                    {candidate.kind} · {say("askLines", { count: candidate.lines.length })}
                  </span>
                  {candidate.alreadyOpen && (
                    <span className="block text-xs text-muted-foreground">{say("askAlready")}</span>
                  )}
                  {blocked && (
                    <span className="block text-xs text-destructive">
                      {candidate.refusedNote || say("askUnsendable")}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
        </div>
      )}

      <label className="flex items-start gap-2 rounded-xl border bg-card/50 p-3 text-sm">
        <input type="checkbox" checked={fromPhotos} disabled={busy === "submit"}
          onChange={(event) => onDeclare(event.target.checked)}
          className="mt-0.5 h-4 w-4 accent-primary" />
        <span>
          <span className="font-semibold">{say("declaration")}</span>
          <span className="block text-xs text-muted-foreground">{say("declarationHint")}</span>
        </span>
      </label>

      {problems.length > 0 && <LineList title={say("why")} lines={problems} lang={lang} say={say} />}
      {passing.length > 0 && (
        <LineList title={say("passesTitle")} lines={passing} lang={lang} say={say} folded />
      )}

      {problems.length === 0 && passing.length > 0 && (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-600/30 bg-emerald-600/5 p-3 text-sm">
          <Check className="h-4 w-4 text-emerald-600" />
          {say("allClear")}
        </p>
      )}

      <p className="text-xs text-muted-foreground">{say("pendingNote")}</p>

      {sendError && (
        <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          {sendError}
        </p>
      )}

      <Button className="w-full gap-2" disabled={busy !== "" || sendableCount === 0} onClick={onSend}>
        {busy === "submit" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        {busy === "submit" ? say("sending") : say("send", { count: sendableCount })}
      </Button>
      {sendableCount === 0 && (
        <p className="-mt-1 text-center text-xs text-muted-foreground">{say("nothingToSend")}</p>
      )}

      {preview.counts.refused > 0 && (
        <>
          <Button variant="outline" className="w-full gap-2" disabled={busy === "submit"} onClick={onExport}>
            <Download className="h-4 w-4" />
            {say("export")}
          </Button>
          <p className="-mt-2 text-center text-xs text-muted-foreground">{say("exportHint")}</p>
        </>
      )}
    </>
  );
}

/**
 * The answer, counted apart.
 *
 * One "40 filed" number would be a lie: eleven of them may already have been in the catalogue, three are
 * filed but still waiting on a lead's word, and that difference decides whether the typist types them again.
 */
function Receipt(props: {
  result: SheetSubmit; lang: Language; say: Say; onExport: () => void; onAgain: () => void;
}) {
  const { result, lang, say, onExport, onAgain } = props;
  const problems = result.lines.filter((line) => line.status !== "filed");

  return (
    <>
      <CountBoxes boxes={[
        { key: "filed", value: result.counts.filed, label: say("filed"), tone: "text-emerald-600" },
        { key: "waiting", value: result.counts.waitingOnLead, label: say("waitingOnLead"),
          tone: "text-amber-600" },
        { key: "refused", value: result.counts.refused, label: say("refused"), tone: "text-destructive" },
        { key: "already", value: result.counts.alreadyFiled, label: say("alreadyFiled") },
      ]} />

      <p className="rounded-xl border bg-card/50 p-3 text-xs text-muted-foreground">
        {say("byHand")}: {result.counts.filedByHand} · {say("fromPhoto")}: {result.counts.filedFromPhoto} ·{" "}
        {say("asksSent")}: {result.counts.asksWritten} · {say("duplicates")}: {result.counts.duplicateInSheet}
      </p>

      <p className="text-xs text-muted-foreground">{result.payout.note}</p>

      {result.ignoredAsks.length > 0 && (
        <p className="rounded-xl border border-amber-600/30 bg-amber-600/5 p-3 text-xs text-amber-800">
          {say("ignoredAsks", {
            list: result.ignoredAsks.map((ask) => `${ask.value} (${ask.why})`).join(", "),
          })}
        </p>
      )}

      {problems.length > 0 && <LineList title={say("why")} lines={problems} lang={lang} say={say} />}

      {result.counts.refused > 0 && (
        <>
          <Button variant="outline" className="w-full gap-2" onClick={onExport}>
            <Download className="h-4 w-4" />
            {say("export")}
          </Button>
          <p className="-mt-2 text-center text-xs text-muted-foreground">{say("exportHint")}</p>
        </>
      )}

      <Button variant="outline" className="w-full gap-2" onClick={onAgain}>
        <Upload className="h-4 w-4" />
        {say("again")}
      </Button>
    </>
  );
}
