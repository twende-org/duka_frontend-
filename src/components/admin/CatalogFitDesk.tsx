/**
 * The fits vocabulary: which makes, models and engines a part can be filed against.
 *
 * "What do you have for a Bajaj Boxer?" is the question a shop asks and a till answers. It can only be
 * answered from this tree, because until the fitment table the same fact was written wherever a typist
 * could put it — a model's name sitting in ``size_options`` beside ``XL`` and ``38T``. A shelf cannot
 * carry both a bucket size and a bike, so the words live here instead and a row claims them.
 *
 * The same table serves every vertical, which is the point of filing a vehicle beside a handset:
 * ``Samsung > Galaxy A15`` and ``Bajaj > Boxer`` are a make then a model, differing only by the
 * vertical they belong to. So this panel asks for a vertical first and never offers a mixed tree.
 *
 * Four rules this screen keeps:
 *
 * * Filing a fit is a lead's tap. A fit is a promise about somebody else's vehicle that every merchant
 *   repeats, and one wrong word here is said in every shop that stocks the row.
 * * A branch always belongs to a named vertical. The door refuses a lane-less filing because such a
 *   row is invisible to every picker, and this panel will not send a request it knows to refuse.
 * * Nothing is deleted or renamed here. Retiring a branch takes the claims standing on it with it, and
 *   a rename rewrites answers shops have already given — so the panel files and reads only.
 * * The depth stops where the read stops. An engine is the last level the desk can name, so a year or
 *   a body change is written as a note on the fit rather than filed as a fourth node nobody can find.
 *
 * The read is capped at forty branches by the adapter, and the door paginates. That is said out loud
 * here rather than left as a list that looks complete, because a lead who cannot see ``Haojue`` files a
 * second ``Haojue``.
 */
import { useEffect, useMemo, useState } from "react";
import { Car, ChevronRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { isAuthError } from "@/lib/api/errors";
import { fieldErrorsOf, generalErrorOf } from "@/lib/api/fieldErrors";
import { toast } from "sonner";
import {
  createCatalogFitment,
  fetchCatalogFitments,
  type CatalogFitment,
  type CatalogFitmentKind,
  type CatalogSectionStat,
} from "@/lib/api/domains/catalogCurator";

/** What the server's own read can name; :func:`filingLevel` refuses a branch below it. */
const MAX_NAMABLE_LEVELS = 3;
/** The adapter's own ceiling on one read of the tree. */
const BRANCH_LIMIT = 40;

const kindKeys: Record<string, TranslationKey> = {
  make: "admin.fitsKindMake",
  model: "admin.fitsKindModel",
  engine: "admin.fitsKindEngine",
  device: "admin.fitsKindDevice",
  other: "admin.fitsKindOther",
};

/** The branch the desk is standing in, and what may be filed under it. */
function filingLevel(trail: CatalogFitment[]): { kind: CatalogFitmentKind; labelKey: TranslationKey } | null {
  if (trail.length >= MAX_NAMABLE_LEVELS) return null;
  if (trail.length === 0) return { kind: "make", labelKey: "admin.fitsTreeAddMake" };
  if (trail.length === 1) return { kind: "model", labelKey: "admin.fitsTreeAddModel" };
  return { kind: "engine", labelKey: "admin.fitsTreeAddEngine" };
}

interface CatalogFitDeskProps {
  /** Filing what a part fits is lead work; a curator reads the vocabulary without a form. */
  isLead: boolean;
  /** The verticals this account may file into, in desk order. */
  sections: CatalogSectionStat[];
}

export function CatalogFitDesk({ isLead, sections }: CatalogFitDeskProps) {
  const { t } = useI18n();
  const [section, setSection] = useState("");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [trail, setTrail] = useState<CatalogFitment[]>([]);
  const [nodes, setNodes] = useState<CatalogFitment[]>([]);
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [name, setName] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  const parent = trail.length ? trail[trail.length - 1] : null;
  const level = filingLevel(trail);

  useEffect(() => {
    // A search answers the vertical, not the branch standing in, so the walk is dropped with the query.
    if (!query && !section) { setNodes([]); setReady(true); return; }
    let cancelled = false;
    setReady(false);
    fetchCatalogFitments(query
      ? { section: section || undefined, q: query }
      : { section: section || undefined, parent: parent?.id })
      .then((answer) => {
        if (cancelled) return;
        setNodes(answer);
        setError("");
      })
      // A grant that lapsed mid-session reads 403 here. The vocabulary is a reference, not a task, so
      // it removes itself rather than sitting above the work explaining access.
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isAuthError(err)) setHidden(true);
        else setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, [section, query, parent?.id, reloadToken]);

  const sectionName = useMemo(() => {
    const found = sections.find((item) => item.key === section);
    return found ? (found.name || found.nameSw || found.key) : "";
  }, [sections, section]);

  if (hidden) return null;

  const kindLabel = (kind: string) => {
    const key = kindKeys[kind];
    return key ? t(key) : kind;
  };

  function open(node: CatalogFitment) {
    setTyped("");
    setQuery("");
    setFormError("");
    setTrail((prev) => [...prev, node]);
  }

  async function file() {
    const typedName = name.trim();
    if (!typedName) { setFormError(t("admin.fitsTreeNeedsName")); return; }
    // Checked before any request, because the request would be refused and a lead who filed "Bajaj"
    // into nothing would find it in no picker at all.
    if (!section) { setFormError(t("admin.fitsTreeNeedsSection")); return; }
    if (!level) { setFormError(t("admin.fitsTreeDepthNote")); return; }
    setBusy(true);
    setFormError("");
    try {
      const filed = await createCatalogFitment({
        name: typedName, kind: level.kind, section, parent: parent?.id ?? null,
      });
      setNodes((prev) => (prev.some((node) => node.id === filed.id) ? prev : [...prev, filed]));
      setName("");
      toast.success(t("admin.fitsTreeFiledToast")
        .replace("{name}", filed.name)
        .replace("{path}", parent ? parent.fullPath || parent.name : sectionName || section));
    } catch (err: unknown) {
      // The server's own sentence, unwritten: "Boxer is already filed as a model under Bajaj, which 14
      // products claim to fit" is the refusal that decides the next tap, and paraphrasing it loses the
      // count. A branch that vanished mid-form re-reads the level rather than leaving a stale name.
      const fields = fieldErrorsOf(err);
      const text = fields.name || fields.section || fields.parent
        || generalErrorOf(err) || (err instanceof Error ? err.message : String(err));
      setFormError(text);
      if (/no longer in the catalogue|not a fit/i.test(text)) setReloadToken((prev) => prev + 1);
    } finally {
      setBusy(false);
    }
  }

  // This panel never hides itself for being empty, unlike the queue desks: choosing a vertical is the
  // first piece of work, so a screen that vanished before one was picked could never be reached again.
  // Only a lapsed grant takes it away.

  return (
    <section className="stat-card space-y-3" aria-labelledby="catalog-fit-tree-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="catalog-fit-tree-heading" className="flex items-center gap-2 text-sm font-semibold">
          <Car className="h-4 w-4 text-primary" />
          {t("admin.fitsTreeHeading")}
        </h2>
        {sectionName && (
          <span className="text-[11px] font-medium text-muted-foreground">{sectionName}</span>
        )}
        <div className="relative ml-auto w-full sm:w-56">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={t("admin.fitsTreeSearch")}
            className="pl-9"
            aria-label={t("admin.fitsTreeSearch")}
          />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">{t("admin.fitsTreeDesc")}</p>

      <label className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
        {t("admin.fitsTreePickSection")}
        <select
          value={section}
          aria-label={t("admin.fitsTreePickSection")}
          onChange={(event) => {
            setSection(event.target.value);
            setTrail([]);
            setFormError("");
            setNodes([]);
          }}
          className="h-11 rounded-xl border border-input bg-background px-3 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:h-9"
        >
          <option value="">—</option>
          {sections.map((item) => (
            <option key={item.key} value={item.key}>{item.name || item.nameSw || item.key}</option>
          ))}
        </select>
      </label>

      {error && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" className="h-9"
            onClick={() => { setError(""); setReloadToken((prev) => prev + 1); }}>
            {t("admin.fitsTreeRetry")}
          </Button>
        </div>
      )}

      {(trail.length > 0 || query) && (
        <div className="flex flex-wrap items-center gap-1 text-[11px] font-medium text-muted-foreground">
          <button type="button" className="underline-offset-2 hover:underline"
            onClick={() => { setTrail([]); setTyped(""); setQuery(""); }}>
            {query ? t("admin.fitsTreeSearchResults") : t("admin.fitsTreeRoot")}
          </button>
          {trail.map((node) => (
            <span key={node.id} className="flex items-center gap-1">
              <ChevronRight className="h-3 w-3" aria-hidden="true" />
              <button type="button" className="underline-offset-2 hover:underline"
                onClick={() => setTrail((prev) => prev.slice(0, prev.findIndex((item) => item.id === node.id) + 1))}>
                {node.name}
              </button>
            </span>
          ))}
        </div>
      )}

      {ready && nodes.length >= BRANCH_LIMIT && !query && (
        <p role="status" className="rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs font-medium text-warning">
          {t("admin.fitsTreeTruncated")}
        </p>
      )}

      {ready && !query && !nodes.length && !error && section && (
        <p className="text-xs text-muted-foreground">{t("admin.fitsTreeEmpty")}</p>
      )}

      {ready && query && !nodes.length && !error && (
        <p className="text-xs text-muted-foreground">
          {t("admin.fitsTreeNoResults").replace("{q}", query)}
        </p>
      )}

      {nodes.length > 0 && (
        <ul className="space-y-2">
          {nodes.map((node) => (
            <li key={node.id} className="rounded-lg border border-border/60 bg-card/50 p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm font-semibold">
                    <span className="min-w-0 break-words">{node.name}</span>
                    <span className="shrink-0 rounded-md bg-primary/10 px-2 py-1 text-[11px] font-bold text-primary">
                      {kindLabel(node.targetType)}
                    </span>
                  </p>
                  {query && node.fullPath && (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{node.fullPath}</p>
                  )}
                </div>
                {/* An engine is the last level the read can name, so opening one would walk nowhere. */}
                {!query && node.targetType !== "engine" && (
                  <Button variant="outline" size="sm" className="h-9"
                    onClick={() => open(node)}
                    aria-label={`${node.name} — ${t("admin.fitsTreeOpen")}`}>
                    {t("admin.fitsTreeOpen")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {isLead && (level ? (
        <div className="space-y-2 rounded-lg border border-border/60 p-3">
          <label className="block text-xs font-medium text-muted-foreground" htmlFor="catalog-fit-name">
            {level.labelKey === "admin.fitsTreeAddModel" || level.labelKey === "admin.fitsTreeAddEngine"
              ? t(level.labelKey).replace("{name}", parent?.name ?? "")
              : t(level.labelKey)}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id="catalog-fit-name"
              value={name}
              onChange={(event) => { setName(event.target.value); setFormError(""); }}
              placeholder={t("admin.fitsTreeNamePlaceholder")}
              className="h-11 w-full sm:h-9 sm:max-w-xs"
            />
            <Button size="sm" className="h-11 sm:h-9" disabled={busy} onClick={() => file()}>
              {t("admin.fitsTreeFile")}
            </Button>
          </div>
          {formError && (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              {formError}
            </p>
          )}
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">{t("admin.fitsTreeDepthNote")}</p>
      ))}

      {!isLead && (
        <p className="text-[11px] text-muted-foreground">{t("admin.fitsTreeLeadOnly")}</p>
      )}
    </section>
  );
}

export default CatalogFitDesk;
