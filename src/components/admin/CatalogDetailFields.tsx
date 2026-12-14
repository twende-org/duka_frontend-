/**
 * The details a catalogue category asks a product to carry.
 *
 * Two halves share this file because they are the same list seen by two people: the
 * typist filling it in, and the lead deciding what it says. Keeping them together is
 * what stops the editor drifting into a shape the form cannot render.
 *
 * A required detail is marked and named, never a blocker. The server treats `required`
 * as "a shelf worth filing has this", and a form that refuses to save until six boxes
 * are full teaches a typist working from a faded carton to invent values — which is
 * worse than an honest gap for the lead to see.
 */
import { useState } from "react";
import { Check, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { CatalogField } from "@/lib/api/domains/catalogCurator";
import type { TranslationKey } from "@/lib/i18n";
import { matchUnitByName, UNITS } from "@/lib/units";
import { cn } from "@/lib/utils";

/** The translator's function: keys are checked at compile time, values are not interpolated. */
export type TFunction = (key: TranslationKey) => string;

/** Mirrors the server's ceiling, so a lead hits the button limit before a refusal. */
const MAX_WORDS_FIELDS_SHOWN = 16;

/**
 * Which keyboard a phone offers. A hint and nothing more: it restricts no keystroke,
 * because a typist who cannot enter their carton's real answer enters a fake one.
 */
const KEYBOARD_MODE: Record<string, "decimal" | "numeric" | "text"> = {
  measure: "decimal",
  number: "decimal",
  // Only reached when a stored date is not in the form the picker needs, so the box falls
  // back to typing instead of rendering the answer as blank.
  date: "numeric",
};

/** What the box suggests: the lead's example first, then the English name when it differs. */
function boxPlaceholder(field: CatalogField): string | undefined {
  if (field.hint) return field.hint;
  return field.en !== fieldLabel(field) ? field.en : undefined;
}

/** A date input shows nothing it cannot parse, so a legacy "12/06/2026" would read as empty. */
function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

/** "5 l", "5 litre", "5 Litres" — the unit is the same word however the carton spells it. */
function isUnitWord(token: string, unit: string): boolean {
  const said = matchUnitByName(token) ?? token.trim().toLowerCase();
  const asked = matchUnitByName(unit) ?? unit.trim().toLowerCase();
  return said === asked;
}

function carriesUnit(value: string, unit: string): boolean {
  const last = value.trim().split(/\s+/).pop() ?? "";
  return Boolean(last) && isUnitWord(last, unit);
}

/** What the box holds: the number, since the word beside it says the rest. */
function measureShown(value: string, unit: string): string {
  return carriesUnit(value, unit) ? value.trim().replace(/\s+\S+$/, "") : value;
}

/**
 * What the row keeps: one string with the unit on it, which is what a typist writes in that
 * plain box today. A bare "5" would read as an amount of nothing once the shelf is a merchant's
 * row, so the printed word has to survive the save rather than live only in the interface.
 */
function measureStored(typed: string, unit: string): string {
  const text = typed.trim().replace(/\s+/g, " ");
  if (!text) return "";
  return carriesUnit(text, unit) ? text : `${text} ${unit}`;
}

interface PickerEntry {
  label: string;
  value: string;
}

/**
 * The words this detail offers to be tapped instead of typed, or null for a box.
 *
 * A unit picker is the shop's own list rather than a shelf's invention, so the desk cannot
 * offer a word the till has no filter for. A choice with no words configured stays a text
 * box: an empty row of chips answers nothing, and refusing the detail would push the typist
 * toward a guess. Yes/no carries its own values, because the row stores `yes`, not whichever
 * language the desk happens to be reading in.
 */
function pickerOf(field: CatalogField, t: TFunction): PickerEntry[] | null {
  const type = field.type ?? "text";
  if (type === "yesno") {
    return [
      { label: t("admin.catalogDetailsYes"), value: "yes" },
      { label: t("admin.catalogDetailsNo"), value: "no" },
    ];
  }
  if (type === "unit") return UNITS.map((unit) => ({ label: unit, value: unit }));
  if (type === "choice") return (field.options ?? []).map((option) => ({ label: option, value: option }));
  return null;
}

interface ChipRowProps {
  id: string;
  labelId: string;
  options: PickerEntry[];
  value: string;
  hint?: string;
  otherLabel: string;
  closeLabel: string;
  onSelect: (value: string) => void;
}

/**
 * Chips a typist taps, with a way to keep an answer the list does not hold.
 *
 * The escape hatch is the point: a shelf that lists three pack types while the carton in
 * front of someone says a fourth has to accept the fourth, and the server keeps what they
 * typed rather than refusing it. A value already stored that is not on the list opens the
 * box on its own, so an old row never renders as though it had no answer.
 */
const ChipRow: React.FC<ChipRowProps> = ({
  id, labelId, options, value, hint, otherLabel, closeLabel, onSelect,
}) => {
  const [adding, setAdding] = useState(false);
  const typed = Boolean(value.trim())
    && !options.some((option) => option.value.toLowerCase() === value.trim().toLowerCase());
  const open = adding || typed;

  return (
    <div className="min-w-0">
      <div id={id} role="group" aria-labelledby={labelId} className="flex flex-wrap gap-1">
        {options.map((option) => {
          const on = option.value.toLowerCase() === value.trim().toLowerCase();
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(on ? "" : option.value)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] leading-tight transition-colors",
                on
                  ? "border-primary bg-primary/10 font-semibold text-primary"
                  : "border-border/70 text-muted-foreground hover:border-foreground/40 hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          );
        })}
        {!open && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="rounded-full border border-dashed px-2.5 py-1 text-[11px] leading-tight text-muted-foreground hover:text-foreground"
          >
            + {otherLabel}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-1 flex items-center gap-1.5">
          <Input
            className="h-8 min-w-0 flex-1 text-xs"
            value={value}
            autoFocus={adding && !typed}
            aria-label={otherLabel}
            placeholder={hint}
            onChange={(event) => onSelect(event.target.value)}
          />
          {!value.trim() && (
            <button
              type="button"
              onClick={() => setAdding(false)}
              aria-label={closeLabel}
              className="shrink-0 rounded-sm p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

/** Field labels only — the values live in the row's own `attributes`. */
export type FieldValues = Record<string, string>;

export function fieldLabel(field: CatalogField): string {
  return field.sw || field.en || field.key;
}

/** Everything stored on the row that the picked category never asked for. */
export function extraKeysOf(fields: CatalogField[], values: FieldValues): string[] {
  const template = new Set(fields.map((field) => field.key.toLowerCase()));
  return Object.keys(values).filter((key) => !template.has(key.toLowerCase())).sort();
}

export function missingRequired(fields: CatalogField[], values: FieldValues): CatalogField[] {
  return fields.filter((field) => field.required && !(values[field.key] || "").trim());
}

interface DetailFieldsProps {
  /** The picked category's list; empty means nothing has been decided for it yet. */
  fields: CatalogField[];
  values: FieldValues;
  onChange: (values: FieldValues) => void;
  t: TFunction;
  /** Section html id prefix, so two forms can sit in one page (the shelf cards do). */
  idPrefix?: string;
}

export const CatalogDetailFields: React.FC<DetailFieldsProps> = ({
  fields, values, onChange, t, idPrefix = "detail",
}) => {
  const extras = extraKeysOf(fields, values);
  const missing = missingRequired(fields, values);
  const [adding, setAdding] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");

  function setValue(key: string, value: string) {
    const next: FieldValues = { ...values };
    if (value.trim()) next[key] = value;
    else delete next[key];
    onChange(next);
  }

  function addPair() {
    const key = newKey.trim().slice(0, 40);
    if (!key || !newValue.trim()) return;
    setValue(key, newValue);
    setNewKey("");
    setNewValue("");
    setAdding(false);
  }

  const filled = fields.filter((field) => (values[field.key] || "").trim()).length;
  const firstMissing = missing[0];
  // "Done" belongs on the last box a typist actually types into, so a picker at the end of
  // the list does not leave the final keyboard hanging on a tap-target.
  const lastBoxKey = fields
    .filter((field) => !(pickerOf(field, t)?.length))
    .map((field) => field.key)
    .slice(-1)[0];

  function jumpToFirstMissing() {
    if (!firstMissing) return;
    const node = document.getElementById(`${idPrefix}-${firstMissing.key}`);
    if (!node) return;
    node.scrollIntoView({ block: "center" });
    if (node instanceof HTMLInputElement) node.focus();
    else node.querySelector("button")?.focus();
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t("admin.catalogDetailsTitle")}
        </Label>
        {fields.length > 0 && (
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-right text-[10px] text-muted-foreground">
              {t("admin.catalogDetailsFromWord")}
            </span>
            {/* Counts what is filled and jumps to the first required one left. A nudge, never
                a gate: filing stays open, because a form that refuses to save teaches someone
                working from a faded carton to type an answer they cannot read. */}
            <button
              type="button"
              onClick={jumpToFirstMissing}
              disabled={!firstMissing}
              title={firstMissing ? t("admin.catalogDetailsMeterJump") : undefined}
              aria-label={`${t("admin.catalogDetailsMeterLabel")} ${filled}/${fields.length}`}
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums",
                missing.length > 0 ? "bg-warning/15 text-warning" : "text-muted-foreground",
              )}
            >
              {filled}/{fields.length}
            </button>
          </div>
        )}
      </div>

      {fields.length > 0 ? (
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 [&>div]:min-w-0">
          {fields.map((field) => {
            const id = `${idPrefix}-${field.key}`;
            const value = values[field.key] || "";
            const empty = !value.trim();
            const picker = pickerOf(field, t);
            const chips = picker && picker.length > 0;
            const label = (
              <Label
                id={`${id}-label`}
                htmlFor={chips ? undefined : id}
                className="mb-0.5 flex items-center gap-1 text-xs font-medium"
              >
                {fieldLabel(field)}
                {field.required && (
                  <span
                    className={cn(
                      "rounded-sm px-1 text-[10px] font-bold",
                      empty ? "bg-warning/15 text-warning" : "text-muted-foreground",
                    )}
                    title={t("admin.catalogDetailsRequired")}
                  >
                    {t("admin.catalogDetailsRequiredShort")}
                  </span>
                )}
              </Label>
            );

            // A row of chips needs the whole width to stay one tap deep at phone size, so it
            // spans both columns while the boxes keep sitting two-up.
            if (chips) {
              return (
                <div key={field.key} className="col-span-2">
                  {label}
                  <ChipRow
                    id={id}
                    labelId={`${id}-label`}
                    options={picker}
                    value={value}
                    hint={field.hint}
                    otherLabel={t("admin.catalogDetailsOther")}
                    closeLabel={t("admin.catalogCancel")}
                    onSelect={(next) => setValue(field.key, next)}
                  />
                </div>
              );
            }

            const unit = field.type === "measure" ? (field.unit || "").trim() : "";

            return (
              <div key={field.key}>
                {label}
                <div className="relative">
                  <Input
                    id={id}
                    className={cn("h-9", unit && "pr-14")}
                    type={field.type === "date" && (empty || isIsoDate(value)) ? "date" : "text"}
                    value={unit ? measureShown(value, unit) : value}
                    onChange={(event) => setValue(
                      field.key, unit ? measureStored(event.target.value, unit) : event.target.value,
                    )}
                    placeholder={boxPlaceholder(field)}
                    aria-invalid={field.required && empty ? true : undefined}
                    inputMode={KEYBOARD_MODE[field.type ?? "text"] ?? "text"}
                    enterKeyHint={field.key === lastBoxKey ? "done" : "next"}
                  />
                  {/* The unit is printed, not typed, and rejoined on save — see measureStored. */}
                  {unit && (
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">
                      {unit}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{t("admin.catalogDetailsNone")}</p>
      )}

      {missing.length > 0 && (
        <p className="text-xs text-warning">
          {t("admin.catalogDetailsMissing")}{" "}
          {missing.map((field) => fieldLabel(field)).join(", ")}
        </p>
      )}

      {extras.length > 0 && (
        <div className="space-y-1.5 rounded-md border border-border/60 p-2">
          <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            {t("admin.catalogDetailsExtra")}
          </p>
          {extras.map((key) => (
            <div key={key} className="flex items-center gap-2">
              <span className="w-24 shrink-0 truncate text-xs font-medium" title={key}>{key}</span>
              <Input
                className="h-8 flex-1"
                value={values[key] || ""}
                aria-label={key}
                onChange={(event) => setValue(key, event.target.value)}
              />
              <button
                type="button"
                aria-label={t("admin.catalogDetailsRemove")}
                onClick={() => setValue(key, "")}
                className="shrink-0 rounded-sm p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {adding ? (
        <div className="flex items-center gap-2">
          <Input
            className="h-8 w-28"
            value={newKey}
            autoFocus
            maxLength={40}
            placeholder={t("admin.catalogDetailsKey")}
            aria-label={t("admin.catalogDetailsKey")}
            onChange={(event) => setNewKey(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addPair(); } }}
          />
          <Input
            className="h-8 flex-1"
            value={newValue}
            maxLength={200}
            placeholder={t("admin.catalogDetailsValue")}
            aria-label={t("admin.catalogDetailsValue")}
            onChange={(event) => setNewValue(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addPair(); } }}
          />
          <Button type="button" size="icon" className="h-8 w-8 shrink-0" onClick={addPair}
            disabled={!newKey.trim() || !newValue.trim()}
            aria-label={t("admin.catalogDetailsAdd")}>
            <Check className="h-4 w-4" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0"
            onClick={() => { setAdding(false); setNewKey(""); setNewValue(""); }}
            aria-label={t("admin.catalogCancel")}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)}
          className="text-xs font-medium text-primary hover:underline">
          + {t("admin.catalogDetailsAdd")}
        </button>
      )}
    </div>
  );
};

interface WordFieldsEditorProps {
  wordName: string;
  initial: CatalogField[];
  /** True when the list comes from the word itself rather than the vertical's default. */
  ownFields: boolean;
  onSave: (fields: CatalogField[]) => Promise<void>;
  onReset: () => Promise<void>;
  onCancel: () => void;
  t: TFunction;
  busy?: boolean;
}

/**
 * A lead's editor for what one category asks for.
 *
 * Keys are shown because they are what lands on every merchant's product row; the two
 * labels are what a person reads. Saving an empty list means "use the vertical's
 * default", so an over-specified shelf can be undone without losing the word.
 */
export const CatalogWordFieldsEditor: React.FC<WordFieldsEditorProps> = ({
  wordName, initial, ownFields, onSave, onReset, onCancel, t, busy,
}) => {
  const [rows, setRows] = useState<CatalogField[]>(initial.map((field) => ({ ...field })));

  function patchAt(index: number, patch: Partial<CatalogField>) {
    setRows((prev) => prev.map((field, i) => (i === index ? { ...field, ...patch } : field)));
  }

  function addRow() {
    setRows((prev) => [...prev, { key: "", sw: "", en: "", required: false }]);
  }

  const usable = rows.filter((field) => field.key.trim());

  return (
    <div className="mt-2 space-y-2 rounded-md border border-primary/30 bg-primary/5 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold">
          {t("admin.catalogWordFieldsTitle")} — {wordName}
        </p>
        <button type="button" onClick={onCancel} aria-label={t("admin.catalogCancel")}
          className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>
      {!ownFields && (
        <p className="text-[11px] text-muted-foreground">{t("admin.catalogWordFieldsDefaultNote")}</p>
      )}

      <div className="space-y-1.5">
        {rows.map((field, index) => (
          <div key={`${field.key}-${index}`} className="flex items-center gap-1.5">
            <Input
              className="h-8 w-[84px] shrink-0 font-mono text-[11px]"
              value={field.key}
              maxLength={40}
              placeholder={t("admin.catalogWordFieldsKey")}
              aria-label={t("admin.catalogWordFieldsKey")}
              onChange={(event) => patchAt(index, { key: event.target.value.toLowerCase().replace(/\s+/g, "_") })}
            />
            <Input
              className="h-8 min-w-0 flex-1"
              value={field.sw}
              maxLength={60}
              placeholder={t("admin.catalogWordFieldsSw")}
              aria-label={t("admin.catalogWordFieldsSw")}
              onChange={(event) => patchAt(index, { sw: event.target.value })}
            />
            <Input
              className="hidden h-8 min-w-0 flex-1 sm:block"
              value={field.en}
              maxLength={60}
              placeholder={t("admin.catalogWordFieldsEn")}
              aria-label={t("admin.catalogWordFieldsEn")}
              onChange={(event) => patchAt(index, { en: event.target.value })}
            />
            <div className="flex shrink-0 items-center gap-1" title={t("admin.catalogDetailsRequired")}>
              <Switch
                className="h-4 w-7"
                checked={field.required}
                onCheckedChange={(value) => patchAt(index, { required: value })}
                aria-label={t("admin.catalogDetailsRequired")}
              />
            </div>
            <button type="button" onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
              aria-label={t("admin.catalogWordFieldsDrop")}
              className="shrink-0 rounded-sm p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={addRow}
          disabled={rows.length >= MAX_WORDS_FIELDS_SHOWN}>
          <Plus className="h-3.5 w-3.5" />
          {t("admin.catalogWordFieldsAdd")}
        </Button>
        <Button type="button" size="sm" className="h-8 gap-1 text-xs" onClick={() => onSave(usable)}
          disabled={busy || usable.length === 0}>
          <Check className="h-3.5 w-3.5" />
          {t("admin.catalogWordFieldsSave")}
        </Button>
        {ownFields && (
          <Button type="button" size="sm" variant="ghost" className="h-8 gap-1 text-xs" onClick={onReset}
            disabled={busy}>
            <RotateCcw className="h-3.5 w-3.5" />
            {t("admin.catalogWordFieldsReset")}
          </Button>
        )}
      </div>
      {rows.length >= MAX_WORDS_FIELDS_SHOWN && (
        <p className="text-[11px] text-warning">{t("admin.catalogWordFieldsMax")}</p>
      )}
    </div>
  );
};
