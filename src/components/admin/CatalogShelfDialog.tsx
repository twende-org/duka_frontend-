/**
 * "Photograph a shelf" — one photo (or several) of many products, filed as a batch.
 *
 * The merchant version of this lands rows in one shop's stock; this version feeds the
 * shared catalogue, where a wrong row is a wrong shelf in every shop that taps it in.
 * So nothing here saves on capture: the photo produces drafts the typist ticks, checks
 * and edits, and each ticked row then goes through the same filing call as a typed one —
 * which is what puts them all in front of a lead as pending instead of live.
 *
 * A row the catalogue already holds starts unticked, because filing it would be refused.
 */
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle, Camera, Check, ChevronDown, ChevronUp, Loader2, Plus, Sparkles,
  Trash2, Upload, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { CameraCapture } from "@/components/common/CameraCapture";
import { CatalogDetailFields, fieldLabel, missingRequired, VariantChips, type FieldValues } from "./CatalogDetailFields";
import { CatalogBrandInput } from "./CatalogBrandInput";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { compressImage } from "@/lib/imageUtils";
import { fileToDataUrl } from "@/lib/qr";
import {
  createCatalogRow,
  draftCatalogRows,
  photoDraftToRowInput,
  type CatalogPhotoDraft,
  type CatalogWord,
} from "@/lib/api/domains/catalogCurator";
import type { CatalogVariant } from "@/types";
import { toast } from "sonner";

/** One draft on the review list, with the typist's edits layered over the model's answer. */
interface ShelfItem {
  key: string;
  draft: CatalogPhotoDraft;
  name: string;
  brand: string;
  barcode: string;
  categoryId: string;
  requiresImei: boolean;
  values: FieldValues;
  /**
   * The sizes and colours this one photo's product comes in. A shelf photographed twice yields two
   * drafts whose names differ by a size, and the fix is one row carrying both — which is only possible
   * if the typist can say so here.
   */
  sizeOptions: CatalogVariant[];
  colourOptions: CatalogVariant[];
  picked: boolean;
  expanded: boolean;
  filed?: string;
  error?: string;
}

function valuesOf(draft: CatalogPhotoDraft): FieldValues {
  const values: FieldValues = { ...draft.other };
  for (const field of draft.fields) {
    if (field.value) values[field.key] = field.value;
  }
  return values;
}

function itemFromDraft(draft: CatalogPhotoDraft, offset: number): ShelfItem {
  return {
    // Two photos can read the same product name, so the key cannot be the name.
    key: `${offset}-${Math.random().toString(36).slice(2, 8)}`,
    draft,
    name: draft.name,
    brand: draft.brand,
    barcode: draft.barcode,
    categoryId: draft.categoryId,
    requiresImei: draft.requiresImei,
    values: valuesOf(draft),
    sizeOptions: [],
    colourOptions: [],
    picked: !draft.already,
    expanded: false,
  };
}

interface CatalogShelfDialogProps {
  open: boolean;
  onClose: () => void;
  sectionKey: string;
  sectionLabel: string;
  words: CatalogWord[];
  /** Prefills the list from a single-product photo that turned out to hold several. */
  initialDrafts?: CatalogPhotoDraft[];
  /** Lets the page refresh its rows and counts once something was filed. */
  onFiled: () => void;
}

export const CatalogShelfDialog: React.FC<CatalogShelfDialogProps> = ({
  open, onClose, sectionKey, sectionLabel, words, initialDrafts, onFiled,
}) => {
  const { t } = useI18n();
  const [items, setItems] = useState<ShelfItem[]>([]);
  const [reading, setReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const uploadRef = useRef<HTMLInputElement>(null);
  const handedOff = useRef(false);

  // A hand-off from the single-product dialog arrives with drafts already read, so the
  // typist is not made to pay for a second photo of the same carton.
  useEffect(() => {
    if (!open) {
      handedOff.current = false;
      setItems([]);
      setNotice("");
      return;
    }
    if (initialDrafts?.length && !handedOff.current) {
      handedOff.current = true;
      setItems(initialDrafts.map((draft, index) => itemFromDraft(draft, index)));
    }
  }, [open, initialDrafts]);

  function patchItem(key: string, patch: Partial<ShelfItem>) {
    setItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  async function readPhoto(dataUrl: string) {
    setReading(true);
    setNotice("");
    try {
      const compressed = await compressImage(dataUrl, {
        maxWidth: 1600, maxHeight: 1600, quality: 0.7, format: "image/jpeg",
      });
      const result = await draftCatalogRows({ image: compressed, section: sectionKey });
      if (!result.drafts.length) {
        setNotice(t("admin.catalogPhotoReadFail"));
        return;
      }
      setItems((prev) => [...prev, ...result.drafts.map((draft) => itemFromDraft(draft, prev.length))]);
      if (result.drafts.length > 1) {
        setNotice(`${t("admin.catalogPhotoMany")} ${result.drafts.length}`);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setReading(false);
    }
  }

  async function handleUpload(files: FileList | null) {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      try {
        await readPhoto(await fileToDataUrl(file));
      } catch (error) {
        setNotice(error instanceof Error ? error.message : String(error));
      }
    }
  }

  const openItems = items.filter((item) => !item.filed);
  const picked = openItems.filter((item) => item.picked && item.name.trim());

  async function submitPicked() {
    if (!picked.length || submitting) return;
    setSubmitting(true);
    let ok = 0;
    for (const item of picked) {
      const body = photoDraftToRowInput(item.draft, {
        name: item.name.trim(),
        brand: item.brand.trim(),
        barcode: item.barcode.trim(),
        category: item.categoryId,
        requiresImei: item.requiresImei,
        attributes: item.values,
        sizeOptions: item.sizeOptions,
        colourOptions: item.colourOptions,
      });
      try {
        const row = await createCatalogRow(body);
        ok += 1;
        patchItem(item.key, { filed: row.name, picked: false, error: undefined });
      } catch (error) {
        // Kept on the list *and still ticked*, with the server's reason on the card:
        // the typist fixes the name or the barcode and taps file again, instead of
        // having to hunt for which cards the refusal knocked out of the batch.
        patchItem(item.key, { error: error instanceof Error ? error.message : String(error) });
      }
    }
    setSubmitting(false);
    onFiled();
    const failed = picked.length - ok;
    const summary = [`${ok} ${t("admin.catalogShelfFiled")}`];
    if (failed) summary.push(`${failed} ${t("admin.catalogShelfFailed")}`);
    if (failed) toast.warning(summary.join(" · "));
    else toast.success(summary.join(" · "));
    if (!failed) onClose();
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
        <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] max-w-2xl overflow-y-auto sm:w-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Camera className="h-5 w-5 text-primary" />
              {t("admin.catalogShelfTitle")}
            </DialogTitle>
            <DialogDescription>{sectionLabel} — {t("admin.catalogShelfDesc")}</DialogDescription>
          </DialogHeader>

          <input ref={uploadRef} type="file" accept="image/*" multiple className="hidden"
            onChange={(event) => { handleUpload(event.target.files); event.target.value = ""; }} />

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" className="h-9 gap-1.5"
              onClick={() => setCameraOpen(true)} disabled={reading || submitting}>
              {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
              {t("admin.catalogPhotoCamera")}
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-9 gap-1.5"
              onClick={() => uploadRef.current?.click()} disabled={reading || submitting}>
              {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {t("admin.catalogPhotoUpload")}
            </Button>
            {reading && <span className="text-xs text-muted-foreground">{t("admin.catalogPhotoReading")}</span>}
            {items.length > 0 && (
              <Button type="button" size="sm" variant="ghost" className="ml-auto h-9 gap-1.5 text-xs"
                onClick={() => setItems([])} disabled={submitting}>
                <Trash2 className="h-4 w-4" />
                {t("admin.catalogShelfClear")}
              </Button>
            )}
          </div>

          {notice && (
            <p role="status"
              className="flex items-start gap-1.5 rounded-md bg-warning/10 px-2.5 py-2 text-xs text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{notice}</span>
            </p>
          )}

          {!items.length && !reading && (
            <div className="flex flex-col items-center gap-2 rounded-md border border-dashed px-3 py-8 text-center">
              <Sparkles className="h-5 w-5 text-primary" />
              <p className="text-xs text-muted-foreground">{t("admin.catalogShelfEmptyHint")}</p>
            </div>
          )}

          <div className="space-y-2.5">
            {items.map((item) => {
              const word = words.find((entry) => entry.id === item.categoryId) || null;
              const missing = missingRequired(word?.fields ?? [], item.values);
              const clash = item.draft.already;
              return (
                <div key={item.key}
                  className={cn(
                    "rounded-md border p-2.5",
                    item.filed
                      ? "border-success/40 bg-success/5"
                      : item.error
                        ? "border-destructive/40 bg-destructive/5"
                        : "bg-background/60",
                  )}>
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={item.picked}
                      aria-label={t("admin.catalogShelfInclude")}
                      disabled={Boolean(item.filed) || submitting}
                      onClick={() => patchItem(item.key, { picked: !item.picked })}
                      className={cn(
                        "mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border transition-colors",
                        item.filed
                          ? "border-success bg-success text-white"
                          : item.picked
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-muted-foreground/40",
                      )}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <div className="min-w-0 flex-1 space-y-2">
                      <Input
                        className="h-9 font-medium"
                        value={item.name}
                        readOnly={Boolean(item.filed)}
                        placeholder={t("admin.catalogFieldName")}
                        aria-label={t("admin.catalogFieldName")}
                        onChange={(event) => patchItem(item.key, { name: event.target.value })}
                      />
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[repeat(2,minmax(0,1fr))] sm:[&>div]:min-w-0">
                        <Select value={item.categoryId} disabled={Boolean(item.filed) || submitting}
                          onValueChange={(value) => patchItem(item.key, { categoryId: value })}>
                          <SelectTrigger className="h-9" aria-label={t("admin.catalogFieldCategory")}>
                            <SelectValue placeholder={t("admin.catalogShelfPickWord")} />
                          </SelectTrigger>
                          <SelectContent>
                            {words.map((entry) => (
                              <SelectItem key={entry.id} value={entry.id}>{entry.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <CatalogBrandInput value={item.brand} section={sectionKey} readOnly={Boolean(item.filed)}
                          placeholder={t("admin.catalogFieldBrand")} inputClassName="h-9"
                          onChange={(next) => patchItem(item.key, { brand: next })} t={t} />
                      </div>

                      {!item.filed && (clash || missing.length > 0 || item.draft.unplacedCategory) && (
                        <div className="flex flex-wrap gap-1.5">
                          {clash && (
                            <span className="rounded-sm bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                              {t("admin.catalogAlready")} {clash.rowName}
                              {/* A photo of a second size reads as a new product to a model. The
                                  row's own list is what says otherwise, so it travels with the chip. */}
                              {(clash.stockedIn?.length ?? 0) > 0 && (
                                <> · {t("admin.catalogClashSizes")} {clash.stockedIn?.join(", ")}</>
                              )}
                              {clash.reviewStatus === "pending"
                                ? ` · ${t("admin.catalogAlreadyPending")}` : ""}
                            </span>
                          )}
                          {missing.length > 0 && (
                            <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {t("admin.catalogDetailsMissing")}{" "}
                              {missing.map((field) => fieldLabel(field)).join(", ")}
                            </span>
                          )}
                          {item.draft.unplacedCategory && !item.categoryId && (
                            <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {t("admin.catalogShelfUnplaced")} {item.draft.unplacedCategory}
                            </span>
                          )}
                        </div>
                      )}

                      {item.expanded && !item.filed && (
                        <div className="space-y-2.5 rounded-md border border-border/60 p-2">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[repeat(2,minmax(0,1fr))] sm:[&>div]:min-w-0">
                            <Input className="h-8" value={item.barcode} inputMode="numeric"
                              placeholder={t("admin.catalogFieldBarcode")} aria-label={t("admin.catalogFieldBarcode")}
                              onChange={(event) => patchItem(item.key, { barcode: event.target.value })} />
                            <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2 py-1.5">
                              <Label className="text-xs font-normal">
                                {t("admin.catalogFieldImei")}
                                <span className="block text-[10px] text-muted-foreground">
                                  {t("admin.catalogFieldImeiHint")}
                                </span>
                              </Label>
                              <Switch className="shrink-0" checked={item.requiresImei}
                                onCheckedChange={(value) => patchItem(item.key, { requiresImei: value })}
                                aria-label={t("admin.catalogFieldImei")} />
                            </div>
                          </div>
                          {/* The sizes go on this row rather than becoming a second row: two drafts
                              named "Ndoo 20L" and "Ndoo 30L" is one bucket split inside every shop
                              that taps it in. */}
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[repeat(2,minmax(0,1fr))] sm:[&>div]:min-w-0">
                            <VariantChips kind="size" values={item.sizeOptions} section={sectionKey} t={t}
                              onChange={(values) => patchItem(item.key, { sizeOptions: values })} />
                            <VariantChips kind="colour" values={item.colourOptions} section={sectionKey} t={t}
                              onChange={(values) => patchItem(item.key, { colourOptions: values })} />
                          </div>
                          <CatalogDetailFields
                            idPrefix={`shelf-${item.key}`}
                            fields={word?.fields ?? []}
                            values={item.values}
                            onChange={(values) => patchItem(item.key, { values })}
                            t={t}
                          />
                        </div>
                      )}

                      {(item.filed || item.error) && (
                        <p className={cn("text-xs", item.error ? "text-destructive" : "text-success")}>
                          {item.filed
                            ? `${item.filed} — ${t("admin.catalogFiledToast")}`
                            : item.error}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-center gap-1">
                      <button type="button" disabled={Boolean(item.filed)}
                        onClick={() => patchItem(item.key, { expanded: !item.expanded })}
                        aria-label={item.expanded ? t("admin.catalogShelfHide") : t("admin.catalogShelfShow")}
                        className="rounded-sm p-1 text-muted-foreground hover:text-foreground disabled:opacity-40">
                        {item.expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </button>
                      <button type="button" disabled={submitting || Boolean(item.filed)}
                        onClick={() => setItems((prev) => prev.filter((entry) => entry.key !== item.key))}
                        aria-label={t("admin.catalogShelfDrop")}
                        className="rounded-sm p-1 text-muted-foreground hover:text-destructive disabled:opacity-40">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 bg-background/95 pt-2 backdrop-blur">
            <span className="text-xs text-muted-foreground">
              {picked.length} {t("admin.catalogShelfSelected")}
            </span>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
                {t("admin.catalogCancel")}
              </Button>
              <Button type="button" size="sm" className="gap-1.5" onClick={submitPicked}
                disabled={submitting || picked.length === 0}>
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                {t("admin.catalogShelfSubmit")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <CameraCapture
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(dataUrl) => { setCameraOpen(false); readPhoto(dataUrl); }}
        title={t("admin.catalogShelfTitle")}
      />
    </>
  );
};
