/**
 * The catalogue curation tab: where a typing team files products, and where a
 * lead turns them on.
 *
 * Two things shape this screen more than any other in the panel. Nothing here is
 * live the moment it is saved — a filed row sits pending and every merchant stays
 * untouched until a lead publishes it, so the status chip and the publish button
 * are the interface, not decoration. And the person typing cannot approve their
 * own typing, so a lead's own submission shows the reason it is disabled instead
 * of a button that fails.
 *
 * The picker's rules stay the server's: this page never lists a vertical the
 * account was not granted, and the category control only offers words a lead has
 * listed — a typed word would become a real shelf in every shop that taps it in.
 *
 * A photo is a typing aid here, never a writer. The camera answers with drafts that
 * land in these same inputs, so what gets filed still passes the cap, the audit
 * trail and the author-cannot-approve rule as though it had been typed.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, FileSpreadsheet, FolderTree,
  ImageUp, Loader2, Pencil, Plus, Search, Sparkles, Trash2, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CatalogBrandInput, CatalogWarrantyInput } from "@/components/admin/CatalogBrandInput";
import { Loader } from "@/components/common/Loader";
import { CameraCapture } from "@/components/common/CameraCapture";
import { Pill } from "@/components/catalog/Pill";
import {
  CatalogDetailFields, CatalogWordFieldsEditor, VariantChips, fieldLabel, missingRequired,
  type FieldValues,
} from "@/components/admin/CatalogDetailFields";
import { CatalogShelfDialog } from "@/components/admin/CatalogShelfDialog";
import { CatalogSheetDialog } from "@/components/admin/CatalogSheetDialog";
import { CatalogSheetUpload } from "@/components/admin/CatalogSheetUpload";
import { CatalogWordForm } from "@/components/admin/CatalogWordForm";
import CatalogDeskTree, { sectionNodeId, wordNodeId, wordNameOf } from "@/components/admin/CatalogDeskTree";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import CatalogEarningsCard from "@/components/admin/CatalogEarningsCard";
import { CatalogAskDesk } from "@/components/admin/CatalogAskDesk";
import { CatalogFitCheckDesk } from "@/components/admin/CatalogFitCheckDesk";
import { CatalogMakerDesk } from "@/components/admin/CatalogMakerDesk";
import { CatalogFitDesk } from "@/components/admin/CatalogFitDesk";
import { CatalogCoveragePanel } from "@/components/admin/CatalogCoveragePanel";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { useAppSelector } from "@/store/hooks";
import { cn, toSafeDate } from "@/lib/utils";
import { ApiError } from "@/lib/api/errors";
import { fieldErrorsOf } from "@/lib/api/fieldErrors";
import { compressImage } from "@/lib/imageUtils";
import { fileToDataUrl } from "@/lib/qr";
import { toast } from "sonner";
import {
  addCatalogWord,
  createCatalogRow,
  draftCatalogRows,
  fetchCatalogClash,
  fetchCatalogEdits,
  fetchCatalogRow,
  fetchCatalogRows,
  fetchCatalogCoverage,
  fetchCatalogWords,
  publishCatalogRow,
  rejectCatalogRow,
  restoreCatalogRow,
  retireCatalogRow,
  updateCatalogRow,
  updateCatalogWord,
  CATALOG_TABLE_PAGE_SIZE,
  type CatalogClashAnswer,
  type CatalogDraftClash,
  type CatalogEditEntry,
  type CatalogField,
  type CatalogPhotoDraft,
  type CatalogReview,
  type CatalogRow,
  type CatalogRowDraft,
  type CatalogSectionStat,
  type CatalogUnfiledRows,
  type CatalogWord,
} from "@/lib/api/domains/catalogCurator";
import { uploadImageOnApi } from "@/lib/api/domains/uploads";

const PAGE_SIZE = CATALOG_TABLE_PAGE_SIZE;

/** The translator's function: keys are checked at compile time, values are not interpolated. */
type TFunction = (key: TranslationKey) => string;

/** Text plus colour, never colour alone: the queue is read on a phone in daylight. */
const statusConfig: Record<CatalogReview, { key: TranslationKey; className: string }> = {
  pending: { key: "admin.catalogPending", className: "bg-warning/10 text-warning border border-warning/30" },
  approved: { key: "admin.catalogApproved", className: "bg-success/10 text-success border border-success/30" },
  rejected: { key: "admin.catalogRejected", className: "bg-muted text-muted-foreground border border-border/60" },
};

const REVIEW_FILTERS = ["", "pending", "approved", "rejected"] as const;

const reviewFilterKeys: Record<(typeof REVIEW_FILTERS)[number], TranslationKey> = {
  "": "admin.catalogAll",
  pending: "admin.catalogPending",
  approved: "admin.catalogApproved",
  rejected: "admin.catalogRejected",
};

const editActionKeys: Record<CatalogEditEntry["action"], TranslationKey> = {
  created: "admin.catalogEditCreated",
  edited: "admin.catalogEditEdited",
  published: "admin.catalogEditPublished",
  rejected: "admin.catalogEditRejected",
  retired: "admin.catalogEditRetired",
  restored: "admin.catalogEditRestored",
  requested: "admin.catalogEditRequested",
  // Not a typing change: the row stayed as it was and a fit was judged. The label has to say so, or a
  // lead skimming the feed reads it as somebody editing their work.
  verified: "admin.catalogEditVerified",
};

/** Fields the audit trail compares, in the order a reviewer reads them. */
const DIFF_FIELDS = [
  "name", "brand", "category_name", "size_options", "colour_options", "is_active", "review_status",
] as const;

const emptyDraft = (): CatalogRowDraft => ({
  name: "", brand: "", category: "", barcode: "", imageUrl: "", defaultWarranty: "",
  requiresImei: false, sizeOptions: [], colourOptions: [],
});

function formatDate(value?: string): string {
  if (!value) return "—";
  const date = toSafeDate(value);
  return date ? date.toLocaleDateString() : "—";
}

export default function AdminCatalog() {
  const { t, lang } = useI18n();
  const me = useAppSelector((state) => state.auth.user);
  const isLead = Boolean(me?.isCatalogLead || me?.isStaff);

  const [sections, setSections] = useState<CatalogSectionStat[]>([]);
  const [unfiled, setUnfiled] = useState<CatalogUnfiledRows>({ rows: 0, live: 0, keys: [] });
  const [sectionKey, setSectionKey] = useState("");
  // Word lists are cached per vertical, keyed the way the tree opens them: a curator who walks
  // back to a section they looked at ten minutes ago should see it instantly.
  const [wordsBySection, setWordsBySection] = useState<Record<string, CatalogWord[]>>({});
  const [loadingSections, setLoadingSections] = useState<string[]>([]);
  const [deskOpen, setDeskOpen] = useState(false);
  // The tree's second level: a shelf word id, empty for "the whole vertical".
  const [wordFilter, setWordFilter] = useState("");
  const words = wordsBySection[sectionKey] ?? [];
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [review, setReview] = useState<(typeof REVIEW_FILTERS)[number]>("");
  const [mineOnly, setMineOnly] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(true);
  // Until the vertical list resolves we do not know which section to read, so the
  // first request would fetch rows the curator may not own and flash them.
  const [sectionsReady, setSectionsReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [tallyVersion, setTallyVersion] = useState(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogRow | null>(null);
  const [draft, setDraft] = useState<CatalogRowDraft>(emptyDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [wordForm, setWordForm] = useState<{ name: string; nameSw: string } | null>(null);
  const [wordErrors, setWordErrors] = useState<Record<string, string>>({});
  const [clash, setClash] = useState<CatalogClashAnswer | null>(null);
  const [clashOpening, setClashOpening] = useState<string | null>(null);
  // The shelf list is typed against, not scrolled through, and the optional fields only
  // take room on a wide panel; a phone starts with them folded away.
  const [wordSearch, setWordSearch] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(true);
  // Rows filed since the desk was opened. Filing is a batch job, so the form stays open
  // and keeps the shelf it was given; this is the only thing that says it is working.
  const [filedStreak, setFiledStreak] = useState(0);
  const nameRef = useRef<HTMLInputElement>(null);

  // The camera path for one row: the photo that was read, what it answered, and the
  // extra products it found that belong in the shelf list instead of this form.
  const [photoDraft, setPhotoDraft] = useState<{ dataUrl: string; draft: CatalogPhotoDraft } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoNotice, setPhotoNotice] = useState("");
  const [attachPhoto, setAttachPhoto] = useState(true);
  const [photoCameraOpen, setPhotoCameraOpen] = useState(false);
  const [shelfExtra, setShelfExtra] = useState<CatalogPhotoDraft[]>();
  const [shelfOpen, setShelfOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [shelfInitial, setShelfInitial] = useState<CatalogPhotoDraft[] | undefined>();
  // A lead's inline editor for what one category asks a product to carry.
  const [wordEditor, setWordEditor] = useState<CatalogWord | null>(null);
  const [wordBusy, setWordBusy] = useState(false);
  const photoUploadRef = useRef<HTMLInputElement>(null);

  const [audit, setAudit] = useState<{ rowId: string; entries: CatalogEditEntry[] } | null>(null);
  // Which row a dialog was opened from, so focus can go back to it on close.
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  // A stale response must not overwrite a newer one while a filter is being changed.
  const requestSeq = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  // The duplicate warning is asked of the guard that refuses the filing, on the same folded
  // identity of brand and name. A comparison written here would be a second rule, and the two
  // would drift: the form would say "clear" and the POST would still reject the row.
  useEffect(() => {
    const name = draft.name.trim();
    const barcode = (draft.barcode || "").trim();
    if (!dialogOpen || (!name && !barcode)) {
      setClash(null);
      return;
    }
    const seq = ++requestSeq.current;
    const timer = setTimeout(() => {
      fetchCatalogClash({ name, brand: draft.brand.trim(), barcode, exclude: editing?.id })
        .then((answer) => { if (seq === requestSeq.current) setClash(answer); })
        .catch(() => { if (seq === requestSeq.current) setClash(null); });
    }, 350);
    return () => clearTimeout(timer);
  }, [dialogOpen, draft.name, draft.brand, draft.barcode, editing]);

  useEffect(() => {
    let cancelled = false;
    fetchCatalogCoverage()
      .then((answer) => {
        if (cancelled) return;
        const list = answer.sections;
        setSections(list);
        setUnfiled(answer.unfiled);
        setSectionKey((current) => current || list.find((s) => s.canWrite)?.key || list[0]?.key || "");
      })
      .catch((error) => !cancelled && setLoadError(error instanceof Error ? error.message : String(error)))
      .finally(() => { if (!cancelled) setSectionsReady(true); });
    return () => { cancelled = true; };
  }, []);

  // A vertical's words are fetched the first time its branch opens and kept after that: a
  // typist who walks back to a shelf they filed ten minutes ago should not wait for it again.
  const wordsCache = useRef<Record<string, CatalogWord[]>>({});

  const loadWords = useCallback((key: string) => {
    if (!key || wordsCache.current[key]) return;
    setLoadingSections((prev) => (prev.includes(key) ? prev : [...prev, key]));
    fetchCatalogWords(key)
      .then((list) => {
        wordsCache.current = { ...wordsCache.current, [key]: list };
        setWordsBySection(wordsCache.current);
      })
      // Nothing is cached on a failure, so reopening the branch tries again instead of
      // leaving a shelf that looks empty when the network only blinked. The reason is said
      // out loud: a rejection nobody catches tears the desk down under the curator's hands.
      .catch((err: unknown) => setLoadError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoadingSections((prev) => prev.filter((item) => item !== key)));
  }, []);

  /** Writes one vertical's list back into the cache the tree reads from. */
  const putWords = useCallback((key: string, next: (prev: CatalogWord[]) => CatalogWord[]) => {
    if (!key) return;
    wordsCache.current = { ...wordsCache.current, [key]: next(wordsCache.current[key] ?? []) };
    setWordsBySection(wordsCache.current);
  }, []);

  useEffect(() => { loadWords(sectionKey); }, [sectionKey, loadWords]);

  const loadRows = useCallback(async () => {
    if (!sectionsReady) return;
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError("");
    try {
      const page1 = await fetchCatalogRows({
        section: sectionKey || undefined,
        category: wordFilter || undefined,
        review: review || undefined,
        mine: mineOnly || undefined,
        search: search || undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      if (seq !== requestSeq.current) return;
      setRows(page1.rows);
      setTotal(page1.total);
    } catch (error) {
      if (seq !== requestSeq.current) return;
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [sectionsReady, sectionKey, wordFilter, review, mineOnly, search, page]);

  useEffect(() => { loadRows(); }, [loadRows]);

  useEffect(() => { setPage(1); }, [sectionKey, wordFilter, review, mineOnly, search]);

  const section = sections.find((item) => item.key === sectionKey) || null;
  const canWrite = Boolean(section?.canWrite);
  const hasWork = sectionsReady && sections.length > 0;
  const filteredWord = words.find((word) => word.id === wordFilter) || null;

  /**
   * The tree's one action. A word belongs to exactly one vertical, so walking to a shelf also
   * walks to the vertical it is listed in — the alternative is a table filtered by a shelf the
   * header says is somewhere else.
   */
  function selectNode(id: string) {
    if (id.startsWith("section:")) {
      // A vertical is a step, not a destination: closing the phone sheet here would send the
      // curator back to the rows they were already looking at, then make them reopen it.
      setSectionKey(id.slice("section:".length));
      setWordFilter("");
      return;
    }
    setDeskOpen(false);
    const wordId = id.slice("word:".length);
    const owner = Object.entries(wordsBySection)
      .find(([, list]) => list.some((word) => word.id === wordId));
    if (!owner) return;
    if (owner[0] !== sectionKey) setSectionKey(owner[0]);
    setWordFilter(wordId);
  }

  function replaceRow(row: CatalogRow) {
    setRows((prev) => prev.map((item) => (item.id === row.id ? row : item)));
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((item) => item.id !== id));
  }

  /** Rows and section counts always move together: a published row leaves the
   * pending badge behind, so refreshing one without the other shows a stale rail. */
  const refreshCoverage = useCallback(() => fetchCatalogCoverage()
    .then((answer) => { setSections(answer.sections); setUnfiled(answer.unfiled); })
    .catch(() => undefined), []);

  function reload() {
    loadRows();
    refreshCoverage();
    // Filing and publishing move the numbers on the tree's branches, so they are re-read with
    // the table rather than left to drift until the typist walks back to another vertical.
    delete wordsCache.current[sectionKey];
    loadWords(sectionKey);
    // What the desk is owed moves with every row a lead accepts, so the tally is
    // refreshed with the table rather than left to a timer that drifts behind the work.
    setTallyVersion((prev) => prev + 1);
  }

  async function runOnRow(id: string, action: () => Promise<CatalogRow | void>, done: () => void) {
    setBusyId(id);
    try {
      const result = await action();
      if (result) replaceRow(result);
      done();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyId("");
    }
  }

  function handlePublish(row: CatalogRow) {
    runOnRow(row.id, () => publishCatalogRow(row.id), () => {
      toast.success(`${row.name} — ${t("admin.catalogPublishedToast")}`);
      reload();
    });
  }

  function handleReject(row: CatalogRow) {
    runOnRow(row.id, () => rejectCatalogRow(row.id), () => {
      toast.success(t("admin.catalogRejectedToast"));
      reload();
    });
  }

  // Retiring is the only removal a curator gets, and the row is kept on the
  // server for a week — so the toast carries the undo instead of a confirm dialog.
  function handleRetire(row: CatalogRow) {
    runOnRow(row.id, async () => {
      await retireCatalogRow(row.id);
      removeRow(row.id);
    }, () => {
      toast.success(t("admin.catalogRetiredToast"), {
        duration: 8000,
        action: {
          label: t("admin.catalogRestore"),
          onClick: () => runOnRow(row.id, () => restoreCatalogRow(row.id), reload),
        },
      });
    });
  }

  function handleRestore(row: CatalogRow) {
    runOnRow(row.id, () => restoreCatalogRow(row.id), () => {
      toast.success(t("admin.catalogRestoredToast"));
      reload();
    });
  }

  // ── the camera path ────────────────────────────────────────────────────────
  // A photo is read into drafts, never straight into a row: whatever the model
  // guesses still goes through the same POST, review queue and daily cap as typing.
  function clearPhoto() {
    setPhotoDraft(null);
    setPhotoNotice("");
    setPhotoBusy(false);
    setShelfExtra(undefined);
  }

  /** Fills only what is still empty, so a typist's own typing is never overwritten. */
  function applyPhotoDraft(photo: CatalogPhotoDraft, rest: CatalogPhotoDraft[]) {
    const read: FieldValues = { ...photo.other };
    for (const field of photo.fields) {
      const value = (field.value ?? "").trim();
      if (value) read[field.key] = value;
    }
    setDraft((prev) => ({
      ...prev,
      name: prev.name.trim() ? prev.name : photo.name,
      brand: prev.brand.trim() ? prev.brand : photo.brand,
      barcode: (prev.barcode || "").trim() ? prev.barcode : photo.barcode,
      defaultWarranty: (prev.defaultWarranty || "").trim() ? prev.defaultWarranty : photo.warranty,
      // A word the model could not place leaves the pick untouched rather than
      // filing the row under a shelf that does not exist.
      category: photo.categoryId || prev.category,
      requiresImei: prev.requiresImei || photo.requiresImei,
      attributes: { ...read, ...(prev.attributes ?? {}) },
    }));
    const missing = missingRequired(photo.fields, read);
    const notes: string[] = [];
    if (photo.already) {
      notes.push(photo.already.reviewStatus === "approved"
        ? `${t("admin.catalogAlready")} — ${photo.already.rowName}`
        : `${t("admin.catalogAlreadyPending")} — ${photo.already.rowName}`);
    }
    if (missing.length) {
      notes.push(`${t("admin.catalogDetailsMissing")}: ${missing.map(fieldLabel).join(", ")}`);
    }
    if (photo.unplacedCategory) {
      notes.push(`${t("admin.catalogShelfUnplaced")}: ${photo.unplacedCategory}`);
    }
    setPhotoNotice(notes.join(" · "));
    setShelfExtra(rest);
  }

  async function readPhoto(dataUrl: string) {
    setPhotoBusy(true);
    setPhotoNotice("");
    setShelfExtra(undefined);
    try {
      const compressed = await compressImage(dataUrl, {
        maxWidth: 1600, maxHeight: 1600, quality: 0.7, format: "image/jpeg",
      });
      const result = await draftCatalogRows({ image: compressed, section: sectionKey });
      if (!result.drafts.length) {
        setPhotoNotice(t("admin.catalogPhotoReadFail"));
        return;
      }
      setPhotoDraft({ dataUrl, draft: result.drafts[0] });
      applyPhotoDraft(result.drafts[0], result.drafts.slice(1));
      if (result.drafts.length > 1) {
        setPhotoNotice((prev) => [prev, `${t("admin.catalogPhotoMany")} ${result.drafts.length}`]
          .filter(Boolean).join(" · "));
      }
    } catch (error) {
      setPhotoNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handlePhotoFile(file: File | undefined | null) {
    if (!file) return;
    try {
      await readPhoto(await fileToDataUrl(file));
    } catch (error) {
      setPhotoNotice(error instanceof Error ? error.message : String(error));
    }
  }

  /** Hands the extra products from the same photo to the shelf list — no second read. */
  function openShelfWithExtras() {
    setShelfInitial(shelfExtra);
    setShelfOpen(true);
  }

  async function handleSaveWordFields(fields: CatalogField[]) {
    if (!wordEditor) return;
    setWordBusy(true);
    try {
      const word = await updateCatalogWord(wordEditor.id, { fields });
      putWords(sectionKey, (prev) => prev.map((item) => (item.id === word.id ? word : item)));
      setWordEditor(null);
      toast.success(`${t("admin.catalogWordFieldsSave")}: ${word.label}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setWordBusy(false);
    }
  }

  async function handleResetWordFields() {
    if (!wordEditor) return;
    setWordBusy(true);
    try {
      const word = await updateCatalogWord(wordEditor.id, { fields: [] });
      putWords(sectionKey, (prev) => prev.map((item) => (item.id === word.id ? word : item)));
      setWordEditor(null);
      toast.success(`${t("admin.catalogWordFieldsReset")}: ${word.label}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setWordBusy(false);
    }
  }

  /**
   * A duplicate warning is only useful if it ends somewhere. Naming a row and telling the typist
   * to go find it sends them hunting through a fifty-row table, which is how a product that is
   * already filed gets typed a second time out of frustration.
   */
  async function openClashedRow(target: CatalogDraftClash, trigger: HTMLElement | null) {
    setClashOpening(target.reason);
    try {
      openEdit(await fetchCatalogRow(target.rowId), trigger);
    } catch {
      toast.error(t("admin.catalogClashRowGone"));
    } finally {
      setClashOpening(null);
    }
  }

  /**
   * An ask names a catalogue row, and the size that answers it is filed on that row. Reaching it from
   * the queue rather than from the tree is the difference between answering a shop and filing a
   * duplicate: the lead who has to go hunt the row down may not, and the ask stays open.
   */
  async function openAskRow(rowId: string, trigger: HTMLElement | null) {
    try {
      openEdit(await fetchCatalogRow(rowId), trigger);
    } catch {
      toast.error(t("admin.catalogClashRowGone"));
    }
  }

  /**
   * Filing is a batch, not a single act: a typist works down one shelf. The panel therefore
   * stays open on the shelf it was given with the identity fields emptied, so the next product
   * starts at the name box rather than back at the add button and the shelf picker.
   */
  function keepFiling() {
    setDraft({ ...emptyDraft(), category: draft.category });
    setErrors({});
    setClash(null);
    setWordForm(null);
    setWordEditor(null);
    setAttachPhoto(true);
    clearPhoto();
    setFiledStreak((prev) => prev + 1);
    nameRef.current?.focus();
  }

  /**
   * The shelf decides which details the form then asks for, so picking one on a phone opens
   * the folded block instead of hiding the reason for filing behind a tap.
   */
  function pickWord(word: CatalogWord) {
    setDraft({ ...draft, category: word.id });
    setWordSearch("");
    if (word.fields.length) setDetailsOpen(true);
  }

  function openCreate(trigger: HTMLElement | null) {
    lastTriggerRef.current = trigger;
    setEditing(null);
    // Standing on a shelf means the next row goes on that shelf: the typist who filed forty
    // cooking oils should not have to name the forty-first one's category.
    setDraft({ ...emptyDraft(), category: wordFilter });
    setErrors({});
    setWordForm(null);
    setWordEditor(null);
    setWordSearch("");
    setDetailsOpen(!window.matchMedia("(max-width: 640px)").matches);
    setFiledStreak(0);
    setAttachPhoto(true);
    clearPhoto();
    setDialogOpen(true);
  }

  function openEdit(row: CatalogRow, trigger: HTMLElement | null) {
    lastTriggerRef.current = trigger;
    setEditing(row);
    setDraft({
      name: row.name, brand: row.brand, category: row.categoryId, barcode: row.barcode || "",
      imageUrl: row.imageUrl || "", defaultWarranty: row.defaultWarranty || "",
      requiresImei: row.requiresImei, attributes: row.attributes,
      sizeOptions: row.sizes, colourOptions: row.colours,
    });
    setErrors({});
    setWordForm(null);
    setWordEditor(null);
    setWordSearch("");
    setDetailsOpen(true);
    clearPhoto();
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    const target = lastTriggerRef.current;
    if (target && document.contains(target)) target.focus();
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    const payload: CatalogRowDraft = { ...draft, name: draft.name.trim(), brand: draft.brand.trim() };
    // A row the camera filled is priced as a camera row. The word is only a hint — the
    // server checks it against the drafts it handed this person — but the form can be
    // filled from a photo the typist then retyped past, which identity matching alone
    // would read as hand typing.
    if (!editing && photoDraft) payload.viaAi = true;
    try {
      if (!editing && attachPhoto && photoDraft && !payload.imageUrl) {
        // The photographed pack is the best image a new row will get, but a link the
        // typist pasted on purpose outranks it — and switching the option off files
        // the row without an image at all.
        payload.imageUrl = await uploadImageOnApi(photoDraft.dataUrl, { folder: "products" });
      }
      if (editing) {
        // The word pick is only sent when it changed: an unchanged `category` would
        // re-derive the vertical from a stale id instead of leaving the row where it is.
        const changes: Partial<CatalogRowDraft> = { ...payload };
        if (editing.categoryId && editing.categoryId === payload.category) delete changes.category;
        await updateCatalogRow(editing.id, changes);
        toast.success(t("admin.catalogSavedToast"));
        closeDialog();
      } else {
        await createCatalogRow(payload);
        toast.success(t("admin.catalogFiledToast"));
        // The next product usually belongs on the same shelf, so the desk stays open on it
        // rather than sending the typist back through the add button for the fortieth row.
        keepFiling();
      }
      reload();
    } catch (error) {
      const map = fieldErrorsOf(error);
      setErrors(map);
      if (!Object.keys(map).length) toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  async function handleAddWord() {
    if (!wordForm || !sectionKey) return;
    const name = wordForm.name.trim();
    const nameSw = wordForm.nameSw.trim();
    // Both names or nothing. The English spelling is the key a merchant's own shelf row is
    // built from when staff tap a product in, the Swahili one is what their pill shows, and a
    // word filed with only half of that pair reads the wrong language everywhere at once.
    if (!name || !nameSw) {
      setWordErrors({ [name ? "nameSw" : "name"]: t("admin.catalogAddWordNeedsBoth") });
      return;
    }
    setWordErrors({});
    try {
      const word = await addCatalogWord({ section: sectionKey, name, nameSw });
      putWords(sectionKey, (prev) => [...prev, word].sort((a, b) => a.name.localeCompare(b.name)));
      setDraft((prev) => ({ ...prev, category: word.id }));
      setWordForm(null);
      toast.success(`${t("admin.catalogWordAddedToast")}: ${word.label}`);
    } catch (error) {
      // Named on the box that caused it: a toast about "nameSw" does not tell a lead which of
      // the two fields they left standing empty.
      const map = fieldErrorsOf(error);
      if (Object.keys(map).length) {
        setWordErrors(map);
        return;
      }
      toast.error(error instanceof Error ? error.message : String(error));
    }
  }

  async function toggleAudit(row: CatalogRow) {
    if (audit?.rowId === row.id) { setAudit(null); return; }
    setBusyId(row.id);
    try {
      setAudit({ rowId: row.id, entries: await fetchCatalogEdits({ row: row.id, days: 90 }) });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyId("");
    }
  }

  const groupedWords = sectionKey ? words : [];
  // The details the form asks for follow this pick, because the word — not the
  // vertical — is what decides which shelf a merchant's product lands on.
  const pickedWord = words.find((word) => word.id === draft.category);
  // Counting units one by one is a property of the shelf, not of the form: a typist filing
  // seed or medicine who is offered a serial switch learns to ignore the ones they need. A
  // row that already carries the flag keeps the switch visible, so an edit cannot hide it.
  const serialTracked = Boolean(pickedWord?.tracksSerials) || draft.requiresImei;
  // A section carries dozens of shelf words, and scrolling a dropdown to find one is the
  // slowest part of filing. Typing three letters and tapping is not, and with nothing typed
  // the busiest shelves come to the typist rather than the alphabet.
  // The API label carries both spellings ("Mafuta ya Kupikia (Cooking Oil)"); a chip on a
  // phone has room for the one the typist reads, and the search still matches both.
  const wordName = (word: CatalogWord) => wordNameOf(word, lang);
  const wordNeedle = wordSearch.trim().toLowerCase();
  const wordChoices = (wordNeedle
    ? groupedWords.filter((word) => word.label.toLowerCase().includes(wordNeedle)
        || word.name.toLowerCase().includes(wordNeedle)
        || word.nameSw.toLowerCase().includes(wordNeedle)).sort((a, b) => b.rows - a.rows)
    : [...groupedWords].sort((a, b) => b.rows - a.rows)
  ).slice(0, wordNeedle ? 30 : 12);
  // How much of the optional block is actually filled, so a collapsed one on a phone
  // still says whether there is anything inside it.
  const detailCount = [draft.barcode, draft.defaultWarranty, draft.imageUrl]
    .filter((value) => String(value || "").trim()).length
    + Object.values(draft.attributes ?? {}).filter((value) => String(value || "").trim()).length;
  // The size list counts toward the badge and names itself, because "3" inside a collapsed
  // block could be three weights or the three sizes every shop will choose between.
  const variantSummary = [
    (draft.sizeOptions ?? []).length ? `${t("admin.catalogVariantSizesShort")} ${(draft.sizeOptions ?? []).length}` : "",
    (draft.colourOptions ?? []).length ? `${t("admin.catalogVariantColoursShort")} ${(draft.colourOptions ?? []).length}` : "",
  ].filter(Boolean).join(" · ");
  const pendingCount = section?.pending ?? 0;
  const from = rows.length ? (page - 1) * PAGE_SIZE + 1 : 0;
  const to = (page - 1) * PAGE_SIZE + rows.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // One tree, two surfaces: a column on a wide panel, the same tree inside a sheet on a phone.
  const deskTree = (
    <CatalogDeskTree
      sections={sections}
      wordsBySection={wordsBySection}
      loadingSections={loadingSections}
      selectedId={wordFilter ? wordNodeId(wordFilter) : sectionNodeId(sectionKey)}
      lang={lang}
      onSelect={selectNode}
      onLoadWords={loadWords}
      t={t}
    />
  );

  return (
    <div className="space-y-5">
      <div className="page-header flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-primary" />
            {t("admin.catalogTitle")}
          </h1>
          <p className="page-description">{t("admin.catalogDesc")}</p>
        </div>
        {canWrite && (
          <div className="flex gap-2">
            <Button variant="outline" className="gap-2" onClick={() => setExcelOpen(true)}>
              <FileSpreadsheet className="h-4 w-4" />
              {t("admin.catalogSheetCta")}
            </Button>
            <CatalogSheetUpload />
            <Button variant="outline" className="gap-2"
              onClick={() => { setShelfInitial(undefined); setShelfOpen(true); }}>
              <Camera className="h-4 w-4" />
              {t("admin.catalogShelfCta")}
            </Button>
            <Button
              className="gap-2"
              onClick={(event) => openCreate(event.currentTarget)}
            >
              <Plus className="h-4 w-4" />
              {t("admin.catalogAdd")}
            </Button>
          </div>
        )}
      </div>

      {sectionsReady && !sections.length && !loadError && (
        <div className="stat-card text-center py-10">
          <p className="font-medium mb-1">{t("admin.catalogNoSections")}</p>
          <p className="text-sm text-muted-foreground">{t("admin.catalogNoSectionsDesc")}</p>
        </div>
      )}

      {/* The verticals used to be a rail you scrolled sideways; they are now the top level of
          one tree, with their shelf words folded under them. */}

      {loadError && (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {loadError}
        </div>
      )}

      <CatalogEarningsCard version={tallyVersion} />

      {/* The queue of what shops are carrying that this catalogue never filed, then the figures that
          say which vertical needs the filing. Both sit above the tree deliberately: they decide where
          the curator's next row goes, so they are read before the table rather than after it. */}
      <CatalogAskDesk isLead={isLead} onOpenRow={openAskRow} onDecided={refreshCoverage} />
      {/* Fits a typist claimed and nobody judged. A customer's "for a Boxer" is answered from these
          rows with no review gate, so this queue is where a wrong fit is caught — read it before the
          table, because the next row typed against the same branch inherits the mistake. */}
      <CatalogFitCheckDesk
        sectionNames={Object.fromEntries(
          sections.map((item) => [item.key, item.name || item.nameSw || item.key]))}
        onOpenRow={openAskRow}
        onDecided={refreshCoverage}
      />
      {/* What each filed maker actually is. Backfill set every one of them to genuine because it only
          knew the spelling, and a copy sold as the maker's own is a claim a till cannot walk back — so
          the list belongs beside the queue that decides the next row, not under the table. */}
      <CatalogMakerDesk isLead={isLead} />
      {/* The words a fit is filed against. A row can only claim a branch that exists, so the make, the
          model and the engine are decided here first — and never deleted here, because retiring a
          branch takes every product's claim standing on it. */}
      <CatalogFitDesk isLead={isLead} sections={sections} />
      <CatalogCoveragePanel
        sections={sections}
        unfiled={unfiled}
        onPick={(key) => { setSectionKey(key); setWordFilter(""); }}
      />

      {hasWork && (
      <div className="grid gap-3 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
        <aside className="hidden lg:block" aria-label={t("admin.catalogTreeAria")}>
          <div className="sticky top-4 rounded-lg border border-border/60 bg-card/50 p-1.5">
            <p className="px-1.5 pb-1 pt-0.5 text-[11px] font-black uppercase tracking-wide text-muted-foreground">
              {t("admin.catalogTreeHeading")}
            </p>
            <div className="max-h-[calc(100vh-16rem)] overflow-y-auto pr-0.5">
              {deskTree}
            </div>
          </div>
        </aside>

        <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* On a phone the tree is one button away, and where you are stands in its place. */}
        <button
          type="button"
          onClick={() => setDeskOpen(true)}
          className="flex min-h-11 max-w-[60vw] items-center gap-1.5 rounded-md border border-border/60 px-2.5 text-xs font-bold lg:hidden"
        >
          <FolderTree className="h-4 w-4 shrink-0 text-primary" />
          <span className="truncate">{filteredWord ? wordName(filteredWord) : (section?.name || section?.nameSw || t("admin.catalogTreeHeading"))}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
        {filteredWord && (
          <span className="flex min-h-11 items-center gap-1 rounded-md bg-primary/10 px-2.5 text-xs font-bold text-primary lg:min-h-9">
            <span className="max-w-24 truncate">{section?.name || section?.nameSw}</span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{wordName(filteredWord)}</span>
            <button
              type="button"
              onClick={() => setWordFilter("")}
              aria-label={t("admin.catalogTreeClear")}
              className="-mr-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md hover:bg-primary/15 lg:min-h-9 lg:min-w-9"
            >
              <X className="h-4 w-4" />
            </button>
          </span>
        )}
        {isLead && pendingCount > 0 && review !== "pending" && (
          <button
            type="button"
            onClick={() => setReview("pending")}
            className="flex min-h-11 items-center rounded-md bg-warning/10 px-2.5 text-xs font-bold text-warning hover:bg-warning/20 lg:min-h-8"
          >
            {pendingCount} {t("admin.catalogQueueTail")}
          </button>
        )}
        {REVIEW_FILTERS.map((value) => (
          <Pill key={value || "all"} active={review === value} onClick={() => setReview(review === value ? "" : value)}>
            {t(reviewFilterKeys[value])}
          </Pill>
        ))}
        <Pill active={mineOnly} onClick={() => setMineOnly((prev) => !prev)}>
          {t("admin.catalogMine")}
        </Pill>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder={t("admin.catalogSearch")}
            className="pl-9"
            aria-label={t("admin.catalogSearch")}
          />
        </div>
      </div>

      <div className="stat-card overflow-x-auto">
        {loading ? (
          <div className="flex justify-center py-12"><Loader size={14} /></div>
        ) : !rows.length ? (
          <div className="py-10 text-center">
            <p className="font-medium">{t("admin.catalogEmpty")}</p>
            <p className="text-sm text-muted-foreground mt-1">
              {canWrite ? t("admin.catalogEmptyCanWrite") : t("admin.catalogEmptyReadOnly")}
            </p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th scope="col" className="pb-3 font-medium">{t("admin.catalogColProduct")}</th>
                <th scope="col" className="pb-3 font-medium hidden sm:table-cell">{t("admin.catalogColCategory")}</th>
                <th scope="col" className="pb-3 font-medium">{t("admin.catalogColStatus")}</th>
                <th scope="col" className="pb-3 font-medium hidden lg:table-cell">{t("admin.catalogColFiledBy")}</th>
                <th scope="col" className="pb-3 font-medium text-right">{t("admin.catalogColActions")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const status = statusConfig[row.reviewStatus] || statusConfig.pending;
                // The account id is what the server compares; the address is only a
                // fallback for rows stamped before it was recorded.
                const ownRow = row.submittedBy
                  ? row.submittedBy === me?.id
                  : Boolean(me?.email) && row.submittedByEmail === me?.email;
                // Rows filed before the queue existed carry no submitter and stay
                // editable by anyone in the vertical, exactly as the API treats them.
                const foreign = Boolean(row.submittedBy) && row.submittedBy !== me?.id;
                const canPublish = isLead && row.reviewStatus !== "approved" && !ownRow;
                const label = row.categorySw ? `${row.categorySw} (${row.categoryName})` : row.categoryName;
                return (
                  <RowWithAudit
                    key={row.id}
                    row={row}
                    busy={busyId === row.id}
                    canWrite={canWrite}
                    isLead={isLead}
                    audit={audit?.rowId === row.id ? audit.entries : null}
                    status={status}
                    label={label}
                    canPublish={canPublish}
                    ownRow={ownRow}
                    foreign={foreign}
                    t={t}
                    onEdit={(trigger) => openEdit(row, trigger)}
                    onRetire={() => handleRetire(row)}
                    onPublish={() => handlePublish(row)}
                    onReject={() => handleReject(row)}
                    onRestore={() => handleRestore(row)}
                    onAudit={() => toggleAudit(row)}
                  />
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {rows.length > 0 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{t("admin.catalogShowing")} {from}–{to} / {total}</span>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" className="h-11 w-11 lg:h-9 lg:w-9" disabled={page <= 1}
              onClick={() => setPage((prev) => Math.max(1, prev - 1))} aria-label={t("admin.catalogPrev")}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="px-2">{page} / {pages}</span>
            <Button variant="outline" size="icon" className="h-11 w-11 lg:h-9 lg:w-9" disabled={page >= pages}
              onClick={() => setPage((prev) => prev + 1)} aria-label={t("admin.catalogNext")}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
        </div>
      </div>
      )}

      {/* The phone's copy of the same tree: choosing a shelf closes the sheet onto the rows,
          instead of leaving a panel open over the list it just filtered. */}
      <Sheet open={deskOpen} onOpenChange={setDeskOpen}>
        <SheetContent side="bottom" className="flex max-h-[78vh] flex-col gap-2 rounded-t-2xl p-3">
          <SheetHeader className="text-left">
            <SheetTitle className="text-base">{t("admin.catalogTreeHeading")}</SheetTitle>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pb-2">{deskTree}</div>
        </SheetContent>
      </Sheet>

      <Dialog open={dialogOpen} onOpenChange={(open) => (open ? setDialogOpen(true) : closeDialog())}>
        <DialogContent className="w-[calc(100vw-0.5rem)] max-w-5xl gap-3 sm:gap-4">
          <DialogHeader>
            <DialogTitle>
              {editing ? t("admin.catalogFormEditTitle") : t("admin.catalogFormTitle")}
            </DialogTitle>
            {!editing && filedStreak > 0 && (
              <p className="text-xs text-muted-foreground" role="status">
                {t("admin.catalogFiledStreak")} {filedStreak}
              </p>
            )}
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-1.5">
            {!editing && (
              <div className="rounded-md bg-muted/40 px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 basis-32 truncate text-xs text-muted-foreground">
                    {t("admin.catalogPhotoTitle")}
                  </p>
                  {photoBusy ? (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Loader size={12} />{t("admin.catalogPhotoReading")}
                    </span>
                  ) : (
                    <div className="flex gap-1.5">
                      <Button type="button" size="sm" variant="outline" className="h-9 gap-1.5"
                        onClick={() => setPhotoCameraOpen(true)}>
                        <Camera className="h-3.5 w-3.5" />{t("admin.catalogPhotoCamera")}
                      </Button>
                      <Button type="button" size="sm" variant="outline" className="h-9 gap-1.5"
                        onClick={() => photoUploadRef.current?.click()}>
                        <ImageUp className="h-3.5 w-3.5" />{t("admin.catalogPhotoUpload")}
                      </Button>
                    </div>
                  )}
                </div>
                {/* The two buttons name themselves; the longer guidance is for the wider panel. */}
                <p className="mt-1 hidden text-xs text-muted-foreground sm:block">{t("admin.catalogPhotoHint")}</p>
                {photoNotice && (
                  <p className="mt-1 text-xs text-warning" role="status">{photoNotice}</p>
                )}
                {!photoBusy && (shelfExtra?.length ?? 0) > 0 && (
                  <button type="button" onClick={openShelfWithExtras}
                    className="mt-1 flex items-center gap-1.5 text-xs font-medium text-primary hover:underline">
                    <Sparkles className="h-3.5 w-3.5" />
                    {t("admin.catalogShelfHandoff")} {shelfExtra?.length}
                  </button>
                )}
              </div>
            )}

            <p className="pt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t("admin.catalogIdentityGroup")}
            </p>
            {/* minmax(0,1fr) tracks: a plain grid-cols-2 sizes to each input's intrinsic
                width (~190px), so two columns push past a phone panel and clip. */}
            <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 [&>div]:min-w-0">
              <div>
                <Label htmlFor="catalog-name" className="mb-1 block">{t("admin.catalogFieldName")}</Label>
                <Input id="catalog-name" ref={nameRef} value={draft.name} autoFocus
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  placeholder={t("admin.catalogFieldNamePlaceholder")} required />
                <FormError text={errors.name} />
              </div>

              <div>
                <Label htmlFor="catalog-brand" className="mb-1 block">{t("admin.catalogFieldBrand")}</Label>
                <CatalogBrandInput id="catalog-brand" value={draft.brand} section={sectionKey || undefined} t={t}
                  onChange={(next) => setDraft({ ...draft, brand: next })}
                  placeholder={t("admin.catalogFieldBrandPlaceholder")} />
                <FormError text={errors.brand} />
              </div>
            </div>
            <ClashNote
              clash={clash?.name ?? null}
              typedName={draft.name}
              opening={clashOpening === "name"}
              onOpen={(found) => openClashedRow(found, null)}
              t={t}
            />

            <div>
              <Label htmlFor="catalog-word" className="mb-1 block">{t("admin.catalogFieldCategory")}</Label>
              {pickedWord ? (
                <div className="flex h-10 items-center gap-2 rounded-md border border-primary/40 bg-primary/5 px-2.5">
                  <Check className="h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{wordName(pickedWord)}</span>
                  <button type="button" onClick={() => { setDraft({ ...draft, category: "" }); setWordSearch(""); }}
                    className="shrink-0 text-xs font-medium text-muted-foreground hover:text-foreground">
                    {t("admin.catalogWordChange")}
                  </button>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input id="catalog-word" className="pl-8" value={wordSearch}
                      onChange={(event) => setWordSearch(event.target.value)}
                      placeholder={t("admin.catalogWordSearch")} />
                  </div>
                  <div className="mt-1.5 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                    {wordChoices.map((word) => (
                      <button key={word.id} type="button" onClick={() => pickWord(word)}
                        className={cn(
                          "inline-flex h-9 max-w-full items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors",
                          word.id === draft.category
                            ? "border-primary/50 bg-primary/10 font-medium text-primary"
                            : "border-border/60 hover:bg-muted/50",
                        )}
                      >
                        <span className="truncate">{wordName(word)}</span>
                        {word.rows > 0 && <span className="shrink-0 text-muted-foreground">{word.rows}</span>}
                      </button>
                    ))}
                  </div>
                  {!wordChoices.length && (
                    <p className="mt-1 text-xs text-muted-foreground">{t("admin.catalogWordNoMatch")}</p>
                  )}
                </>
              )}
              <FormError text={errors.category} />
              {!wordForm && isLead && (
                <button type="button" onClick={() => { setWordForm({ name: "", nameSw: "" }); setWordErrors({}); }}
                  className="mt-1.5 text-xs font-medium text-primary hover:underline">
                  + {t("admin.catalogAddWord")}
                </button>
              )}
              {wordForm && (
                <CatalogWordForm value={wordForm} errors={wordErrors} busy={saving}
                  onChange={(next) => setWordForm(next)}
                  onSubmit={handleAddWord}
                  onCancel={() => { setWordForm(null); setWordErrors({}); }} />
              )}
              {!wordForm && !wordEditor && isLead && pickedWord && (
                <button type="button" onClick={() => setWordEditor(pickedWord)}
                  className="mt-1.5 ml-3 text-xs font-medium text-primary hover:underline">
                  {t("admin.catalogWordFieldsCta")}
                </button>
              )}
              {wordEditor && (
                <div className="mt-2 rounded-md border border-border/60 p-2">
                  <CatalogWordFieldsEditor
                    wordName={wordEditor.label}
                    initial={wordEditor.fields}
                    ownFields={wordEditor.ownFields}
                    busy={wordBusy}
                    t={t}
                    onSave={handleSaveWordFields}
                    onReset={handleResetWordFields}
                    onCancel={() => setWordEditor(null)}
                  />
                </div>
              )}
            </div>

            {/* Everything past the identity is a bonus a merchant can fill later, so it is
                one folded block on a phone instead of six more boxes to scroll past. */}
            <div className="mt-2 rounded-md border border-border/60">
              <button type="button" onClick={() => setDetailsOpen((prev) => !prev)} aria-expanded={detailsOpen}
                className="flex w-full items-center gap-2 px-2.5 py-2 text-left">
                <span className="min-w-0 flex-1 truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t("admin.catalogDetailsGroup")}
                </span>
                {!detailsOpen && detailCount > 0 && (
                  <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                    {detailCount}
                  </span>
                )}
                {!detailsOpen && variantSummary && (
                  <span className="shrink-0 text-[11px] font-medium text-primary">{variantSummary}</span>
                )}
                <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                  detailsOpen && "rotate-180")} />
              </button>
              {detailsOpen && (
                <div className="space-y-1.5 border-t border-border/60 px-2.5 pb-2.5 pt-1.5">
                  {/* What this category asks a product to say about itself — the typist's
                      reason for filing the row instead of the merchant typing it themselves. */}
                  <CatalogDetailFields
                    fields={pickedWord?.fields ?? []}
                    values={draft.attributes ?? {}}
                    onChange={(values) => setDraft({ ...draft, attributes: values })}
                    t={t}
                    idPrefix="row-detail"
                  />

                  {/* One product's sizes live on this row, not as one row each: two master rows
                      for 20L and 30L is one bucket split inside every shop that taps it in. */}
                  <div className="mt-1 grid grid-cols-1 gap-3 rounded-md border border-border/60 p-2 sm:grid-cols-[repeat(2,minmax(0,1fr))] sm:[&>div]:min-w-0">
                    <VariantChips kind="size" values={draft.sizeOptions ?? []} section={sectionKey || undefined}
                      onChange={(values) => setDraft({ ...draft, sizeOptions: values })} t={t} />
                    <VariantChips kind="colour" values={draft.colourOptions ?? []} section={sectionKey || undefined}
                      onChange={(values) => setDraft({ ...draft, colourOptions: values })} t={t} />
                  </div>

                  <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 [&>div]:min-w-0">
                    <div>
                      <Label htmlFor="catalog-barcode" className="mb-1 block">{t("admin.catalogFieldBarcode")}</Label>
                      <Input id="catalog-barcode" inputMode="numeric" value={draft.barcode || ""}
                        onChange={(event) => setDraft({ ...draft, barcode: event.target.value })}
                        placeholder="6001234567899" />
                      <FormError text={errors.barcode} />
                      <ClashNote
                        clash={clash?.barcode ?? null}
                        typedName=""
                        opening={clashOpening === "barcode"}
                        onOpen={(found) => openClashedRow(found, null)}
                        t={t}
                      />
                    </div>
                    <div>
                      <Label htmlFor="catalog-warranty" className="mb-1 block">{t("admin.catalogFieldWarranty")}</Label>
                      {/* The taps carry the wording the rows already promise. "12 months warranty" and
                          "1 year warranty" are one promise written two ways, and a third wording typed
                          here becomes a third filter a shop has to recognise. */}
                      <CatalogWarrantyInput id="catalog-warranty" value={draft.defaultWarranty || ""}
                        section={sectionKey || undefined} t={t}
                        onChange={(next) => setDraft({ ...draft, defaultWarranty: next })}
                        placeholder={t("admin.catalogFieldWarrantyPlaceholder")} />
                    </div>
                  </div>

                  <div className={`grid items-end gap-3 [&>div]:min-w-0 ${
                    serialTracked ? "grid-cols-[repeat(2,minmax(0,1fr))]" : "grid-cols-1"
                  }`}>
                    <div>
                      <Label htmlFor="catalog-image" className="mb-1 block">{t("admin.catalogFieldImage")}</Label>
                      <Input id="catalog-image" value={draft.imageUrl || ""}
                        onChange={(event) => setDraft({ ...draft, imageUrl: event.target.value })}
                        placeholder="https://…" />
                      <FormError text={errors.imageUrl} />
                    </div>

                    {/* Same height as the input beside it, so the two cells sit on one line. */}
                    {serialTracked && (
                      <div>
                        <Label htmlFor="catalog-imei" className="mb-1 block">{t("admin.catalogFieldImei")}</Label>
                        <div className="flex h-10 items-center gap-2 rounded-md border border-border/60 px-2.5">
                          <Switch id="catalog-imei" className="shrink-0" checked={draft.requiresImei}
                            onCheckedChange={(value) => setDraft({ ...draft, requiresImei: value })} />
                          <span className="truncate text-[11px] leading-tight text-muted-foreground">
                            {t("admin.catalogFieldImeiHint")}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {photoDraft && (
                    <div className="flex items-center gap-2.5">
                      <img src={photoDraft.dataUrl} alt="" className="h-10 w-10 shrink-0 rounded-md border object-cover" />
                      <div className="flex flex-1 items-center justify-between gap-3 rounded-md border border-border/60 px-2.5 py-1">
                        <Label htmlFor="catalog-attach" className="cursor-pointer text-xs">
                          {t("admin.catalogPhotoAttach")}
                        </Label>
                        <Switch id="catalog-attach" checked={attachPhoto} onCheckedChange={setAttachPhoto} />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* The submit button already reads "Tuma kwa Idhini", so this explanation waits for the wider panel. */}
            <p className="hidden text-xs text-muted-foreground sm:block">{t("admin.catalogFormFootnote")}</p>

            <div className="sticky -bottom-4 -mx-4 flex items-center gap-2 border-t border-border/60 bg-background/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:justify-end sm:px-6">
              <Button type="button" variant="ghost" onClick={closeDialog} className="shrink-0">
                {t("admin.catalogCancel")}
              </Button>
              <Button type="submit" className="flex-1 sm:flex-none"
                disabled={saving || !draft.name.trim() || !draft.category}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                {editing ? t("admin.catalogSave") : t("admin.catalogFile")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Mounted beside the form dialog, not inside it: both are portals, so the
          camera sheet still stacks above the form without trapping its focus. */}
      <CameraCapture
        isOpen={photoCameraOpen}
        onClose={() => setPhotoCameraOpen(false)}
        onCapture={(dataUrl) => {
          setPhotoCameraOpen(false);
          void readPhoto(dataUrl);
        }}
        title={t("admin.catalogPhotoCamera")}
      />
      <input
        ref={photoUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void handlePhotoFile(file);
        }}
      />
      <CatalogShelfDialog
        open={shelfOpen}
        onClose={() => { setShelfOpen(false); setShelfInitial(undefined); }}
        sectionKey={sectionKey}
        sectionLabel={section?.name || section?.nameSw || ""}
        words={words}
        initialDrafts={shelfInitial}
        onFiled={reload}
      />
      <CatalogSheetDialog
        open={excelOpen}
        onClose={() => setExcelOpen(false)}
        sectionKey={sectionKey}
        sectionLabel={section?.name || section?.nameSw || ""}
        words={words}
      />
    </div>
  );
}

function FormError({ text }: { text?: string }) {
  if (!text) return null;
  return <p className="mt-1 text-xs text-destructive">{text}</p>;
}

/**
 * The clash, told before the typing rather than in the refusal after it.
 *
 * The colour carries the difference the typist acts on: a live row means the product is
 * already on the shelf and only the price is missing, a pending one means somebody else
 * is mid-flight on the same row and the two filings need settling.
 *
 * A third case needs its own sentence. When the guard matched on folded identity while the
 * typed text differs, nothing is missing from the catalog — the same size was simply written
 * another way. Saying "already filed" alone reads as an accusation and sends the typist to
 * invent a new name for a product that already exists, which is how near-duplicates get in.
 */
function ClashNote({
  clash,
  typedName,
  opening,
  onOpen,
  t,
}: {
  clash: CatalogDraftClash | null;
  typedName: string;
  opening: boolean;
  onOpen: (clash: CatalogDraftClash) => void;
  t: TFunction;
}) {
  if (!clash) return null;
  const pending = clash.reviewStatus === "pending";
  const drift = clash.sameSpelling === false;
  // A family clash says something a plain duplicate does not: the row is right and the second
  // one is not, because the value being filed is one of its sizes. Naming the list is what the
  // typist acts on — otherwise the answer reads as "already filed" and they invent a third name.
  const listed = (clash.stockedIn ?? []).filter(Boolean);
  const offering = (clash.offering ?? []).filter(Boolean).join(", ");
  return (
    <div
      className={cn(
        "mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md border px-2.5 py-1.5 text-[11px] leading-snug",
        pending ? "border-warning/30 bg-warning/5 text-warning" : "border-destructive/30 bg-destructive/5 text-destructive",
      )}
    >
      <span className="min-w-0 flex-1">
        {drift ? t("admin.catalogClashSpelling") : t(pending ? "admin.catalogAlreadyPending" : "admin.catalogAlready")}{" "}
        <span className="font-semibold">{clash.rowName}</span>
        {drift && typedName.trim() ? (
          <span className="text-muted-foreground"> ← {typedName.trim()}</span>
        ) : null}
        {listed.length > 0 && (
          <span className="mt-0.5 block text-muted-foreground">
            {t("admin.catalogClashSizes")} {listed.join(", ")}
            {offering ? ` — ${t("admin.catalogClashOffering")} ${offering}` : ""}
          </span>
        )}
      </span>
      <button
        type="button"
        disabled={opening}
        onClick={() => onOpen(clash)}
        className={cn(
          "inline-flex h-8 shrink-0 items-center rounded-md border px-2.5 font-semibold transition-opacity",
          pending ? "border-warning/40" : "border-destructive/40",
          opening ? "opacity-60" : "hover:opacity-80",
        )}
      >
        {opening ? t("admin.catalogClashOpening") : t("admin.catalogClashOpen")}
      </button>
    </div>
  );
}

function StatusChip({ status, t }: { status: { key: TranslationKey; className: string }; t: TFunction }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium", status.className)}>
      {t(status.key)}
    </span>
  );
}

const FIELD_LABEL_KEYS: Record<(typeof DIFF_FIELDS)[number], TranslationKey> = {
  name: "admin.catalogFieldLabelName",
  brand: "admin.catalogFieldLabelBrand",
  category_name: "admin.catalogFieldLabelCategory",
  size_options: "admin.catalogVariantSizesShort",
  colour_options: "admin.catalogVariantColoursShort",
  is_active: "admin.catalogFieldLabelActive",
  review_status: "admin.catalogFieldLabelStatus",
};

function diffOf(entry: CatalogEditEntry, t: TFunction): string[] {
  // An option list is stored as entries, and the audit line has to read as the chips the lead
  // actually moved: "Saizi: 20L → 20L, 30L" — a "[object Object]" teaches nobody anything.
  const shown = (value: unknown): string => {
    if (value === "" || value == null) return "—";
    if (Array.isArray(value)) {
      const parts = value.map((item) => (item && typeof item === "object"
        ? [String((item as { value?: unknown }).value ?? ""),
           String((item as { barcode?: unknown }).barcode ?? "").trim()].filter(Boolean).join(" ")
        : String(item)));
      return parts.length ? parts.join(", ") : "—";
    }
    return String(value);
  };
  const out: string[] = [];
  for (const field of DIFF_FIELDS) {
    const before = entry.before?.[field];
    const after = entry.after?.[field];
    if (before === undefined || after === undefined) continue;
    const [beforeText, afterText] = [shown(before), shown(after)];
    if (beforeText === afterText) continue;
    out.push(`${t(FIELD_LABEL_KEYS[field])}: ${beforeText} → ${afterText}`);
  }
  return out;
}

function RowWithAudit(props: {
  row: CatalogRow;
  busy: boolean;
  canWrite: boolean;
  isLead: boolean;
  canPublish: boolean;
  ownRow: boolean;
  /** Filed by someone else in this vertical: readable, not writable. */
  foreign: boolean;
  label: string;
  status: { key: TranslationKey; className: string };
  audit: CatalogEditEntry[] | null;
  t: TFunction;
  onEdit: (trigger: HTMLElement | null) => void;
  onRetire: () => void;
  onPublish: () => void;
  onReject: () => void;
  onRestore: () => void;
  onAudit: () => void;
}) {
  const { row, busy, canWrite, isLead, canPublish, ownRow, foreign, label, status, audit, t } = props;
  const isOff = !row.isActive;
  const isPending = row.reviewStatus === "pending";
  // Same rule the API applies: a typist edits their own rows, and a teammate's row
  // is offered as read-only rather than as a button that will refuse.
  const mayEdit = canWrite && !foreign;
  // Switching a row off is wider than editing it, and deliberately so: the typist who filed it
  // may have stopped typing, and a shelf nobody can turn off is a lead's problem forever. The
  // row stays readable and restorable either way, which is what makes the asymmetry safe.
  const mayRetire = canWrite && (!foreign || isLead);

  return (
    <>
      <tr className={cn("border-b last:border-0", isOff && "bg-muted/20")}>
        <td className="py-2.5 pr-2">
          <p className="font-medium leading-tight">{row.name}</p>
          <p className="text-xs text-muted-foreground">
            {row.brand || "—"}
            {row.barcode && <span className="ml-2 font-mono">{row.barcode}</span>}
          </p>
          {/* A row that carries its sizes is a family, and a lead deciding whether to publish
              it needs that said here: the shops below it will pick from this list. */}
          {(row.sizes.length > 0 || row.colours.length > 0) && (
            <p className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
              {row.sizes.length > 0 && (
                <span>{t("admin.catalogVariantSizesShort")}: {row.sizes.map((entry) => entry.value).join(" · ")}</span>
              )}
              {row.colours.length > 0 && (
                <span>{t("admin.catalogVariantColoursShort")}: {row.colours.map((entry) => entry.value).join(" · ")}</span>
              )}
            </p>
          )}
          {foreign && (
            <p className="mt-0.5 text-[10px] text-muted-foreground lg:hidden">
              {t("admin.catalogTeammateRow")}
            </p>
          )}
        </td>
        <td className="py-2.5 pr-2 hidden sm:table-cell text-muted-foreground">{label || "—"}</td>
        <td className="py-2.5 pr-2">
          <StatusChip status={status} t={t} />
          {isOff && (
            <p className="mt-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
              {t(isPending ? "admin.catalogNotLiveYet" : "admin.catalogSwitchedOff")}
            </p>
          )}
        </td>
        <td className="py-2.5 pr-2 hidden lg:table-cell text-xs text-muted-foreground">
          <p className="truncate">{row.submittedByEmail || "—"}</p>
          <p>{formatDate(row.publishedAt || row.submittedAt)}</p>
        </td>
        <td className="py-2.5">
          <div className="flex items-center justify-end gap-1">
            {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            {isLead && (
              <Button variant="ghost" size="icon" className="h-11 w-11"
                onClick={(event) => { event.currentTarget.blur(); props.onAudit(); }}
                aria-label={t("admin.catalogAudit")} title={t("admin.catalogAudit")}>
                <ChevronDown className={cn("h-4 w-4 transition-transform", audit && "rotate-180")} />
              </Button>
            )}
            {mayEdit && (
              <Button variant="ghost" size="icon" className="h-11 w-11"
                onClick={(event) => props.onEdit(event.currentTarget)}
                aria-label={t("admin.catalogEdit")} title={t("admin.catalogEdit")}>
                <Pencil className="h-4 w-4" />
              </Button>
            )}
            {isLead && isPending && (
              <>
                <Button size="icon" className="h-11 w-11" disabled={!canPublish || busy}
                  onClick={props.onPublish}
                  aria-label={canPublish ? t("admin.catalogPublish") : t("admin.catalogOwnRow")}
                  title={canPublish ? t("admin.catalogPublish") : t("admin.catalogOwnRowHint")}>
                  <Check className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" className="h-11 w-11 text-destructive hover:bg-destructive/10"
                  onClick={props.onReject} aria-label={t("admin.catalogReject")} title={t("admin.catalogReject")}>
                  <X className="h-4 w-4" />
                </Button>
              </>
            )}
            {mayRetire && !isOff && (
              <Button variant="ghost" size="icon" className="h-11 w-11 text-destructive hover:bg-destructive/10"
                onClick={props.onRetire} aria-label={t("admin.catalogRetire")} title={t("admin.catalogRetire")}>
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
            {!isPending && isOff && isLead && (
              <Button variant="outline" size="sm" className="h-11 gap-1.5 px-3" onClick={props.onRestore}>
                <Check className="h-4 w-4" />
                {t("admin.catalogRestore")}
              </Button>
            )}
            {isLead && isPending && ownRow && (
              <span className="ml-1 max-w-24 text-[10px] leading-tight text-muted-foreground">
                {t("admin.catalogOwnRow")}
              </span>
            )}
          </div>
        </td>
      </tr>
      {audit && (
        <tr className="border-b bg-muted/30 last:border-0">
          <td colSpan={5} className="py-3">
            {!audit.length ? (
              <p className="text-xs text-muted-foreground">{t("admin.catalogAuditEmpty")}</p>
            ) : (
              <ul className="space-y-1.5">
                {audit.map((entry) => {
                  const changes = diffOf(entry, t);
                  return (
                    <li key={entry.id} className="text-xs">
                      <span className="font-semibold">{t(editActionKeys[entry.action] || "admin.catalogEditEdited")}</span>
                      <span className="text-muted-foreground">
                        {" · "}{entry.editorEmail || "—"}{" · "}{formatDate(entry.createdAt)}
                      </span>
                      {changes.length > 0 && (
                        <p className="text-muted-foreground">{changes.join(" · ")}</p>
                      )}
                      {entry.action === "requested" && (
                        <p className="text-muted-foreground">
                          {String(entry.after.shop_name || "—")}
                          {" · "}
                          {entry.after.kind === "colour" ? t("catalog.variantColours") : t("catalog.variantSizes")}{" "}
                          {String(entry.after.value || "")}
                          {/* A question somebody answered must not read as one still waiting, in the one
                              place a typist looks when they wonder whether anyone heard. */}
                          {" · "}
                          {entry.status === "answered"
                            ? `${t("admin.asksAnsweredTag")} ${formatDate(entry.resolvedAt)}`
                            : entry.status === "refused"
                              ? `${t("admin.asksRefusedTag")} ${formatDate(entry.resolvedAt)}`
                              : t("admin.asksStillOpen")}
                          {entry.resolutionNote && ` · ${entry.resolutionNote}`}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
