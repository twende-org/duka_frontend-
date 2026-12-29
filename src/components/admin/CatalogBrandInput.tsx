/**
 * A box that offers the wording the catalogue already holds, so a typist taps it instead of adding
 * another spelling of the same thing.
 *
 * Two doors file a master row — the desk form and a photo batch — and both need the same help, so the
 * field lives here once rather than twice. It changes nothing about what gets saved: it offers a
 * wording the book already uses, and a value nobody has filed is still typed by hand. That last part
 * is the whole design. Brands arrive weekly and a guarantee changes with a supplier, so a closed list
 * at the only door staff can reach would keep the new thing out of the catalogue altogether.
 */
import { useEffect, useRef, useState } from "react";
import {
  fetchCatalogBrands, fetchCatalogWarranties,
  type CatalogBrandSuggestion, type CatalogWarrantySuggestion,
} from "@/lib/api/domains/catalogCurator";
import { Input } from "@/components/ui/input";
import type { TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type TFunction = (key: TranslationKey) => string;

/** Long enough to stop a request per keystroke, short enough that the list keeps up with a thumb. */
const TYPE_DELAY_MS = 250;

/** One offered wording, whatever box it belongs to. */
interface SuggestEntry {
  value: string;
  count: number;
}

/** The box's own words and its own read: the interaction is the same for every column. */
interface SuggestField {
  load: (input: { q?: string; section?: string }) => Promise<SuggestEntry[]>;
  /** Names the field for a screen reader, which cannot tell a warranty box from a brand box by shape. */
  labelKey: TranslationKey;
  headingKey: TranslationKey;
  freshKey: TranslationKey;
}

const BRAND_FIELD: SuggestField = {
  load: async (input) => (await fetchCatalogBrands(input))
    .map((row: CatalogBrandSuggestion) => ({ value: row.brand, count: row.count })),
  labelKey: "admin.catalogFieldBrand",
  headingKey: "admin.catalogBrandSuggest",
  freshKey: "admin.catalogBrandNew",
};

const WARRANTY_FIELD: SuggestField = {
  load: async (input) => (await fetchCatalogWarranties(input))
    .map((row: CatalogWarrantySuggestion) => ({ value: row.warranty, count: row.count })),
  labelKey: "admin.catalogFieldWarranty",
  headingKey: "admin.catalogWarrantySuggest",
  freshKey: "admin.catalogWarrantyNew",
};

interface SuggestInputProps {
  field: SuggestField;
  id?: string;
  value: string;
  onChange: (next: string) => void;
  t: TFunction;
  /** Narrows the offer to the vertical being filed; omit it for every vertical this account covers. */
  section?: string;
  readOnly?: boolean;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
}

/** Cycles the highlight through "nothing chosen" and back, the way a keyboard user expects. */
function cycle(current: number, step: number, length: number): number {
  const slots = length + 1;
  return (current + 1 + step + slots) % slots - 1;
}

function SuggestInput({
  field, id, value, onChange, t, section, readOnly, placeholder, className, inputClassName,
}: SuggestInputProps) {
  const [known, setKnown] = useState<SuggestEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [focused, setFocused] = useState(false);
  const seq = useRef(0);
  // A wording that was just tapped came from the list, so the list has nothing left to say about it.
  const tapped = useRef<string | null>(null);

  const typed = value.trim();

  useEffect(() => {
    if (!focused || readOnly || tapped.current === value) {
      return undefined;
    }
    const request = ++seq.current;
    const timer = setTimeout(() => {
      field.load({ q: typed, section })
        .then((rows) => {
          if (request !== seq.current) return;
          setKnown(rows);
          setHighlight(-1);
          setOpen(true);
        })
        // A read that fails is a suggestion list missing, never a row that cannot be filed.
        .catch(() => {
          if (request === seq.current) {
            setKnown([]);
            setOpen(false);
          }
        });
    }, TYPE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [focused, readOnly, section, typed, value, field]);

  const choose = (next: string) => {
    tapped.current = next;
    setOpen(false);
    onChange(next);
  };

  const isFresh = !known.some((row) => row.value.trim().toLowerCase() === typed.toLowerCase());

  return (
    <div className={cn("relative", className)}>
      <Input
        id={id}
        value={value}
        readOnly={readOnly}
        placeholder={placeholder}
        autoComplete="off"
        aria-label={t(field.labelKey)}
        aria-expanded={open}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setOpen(false);
        }}
        onChange={(event) => {
          tapped.current = null;
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          // Escape is left to the dialog on purpose: the panel the row is typed into catches it at
          // the document's capture phase, so a field cannot take the key back — and a half-open
          // suggestion list is not worth re-deciding what Escape means on every form in the portal.
          if (!open || known.length === 0) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setHighlight((current) => cycle(current, event.key === "ArrowDown" ? 1 : -1, known.length));
            return;
          }
          // Enter with nothing highlighted is the typist finishing the field, never a guess.
          if (event.key === "Enter" && highlight >= 0) {
            event.preventDefault();
            choose(known[highlight].value);
          }
        }}
        className={inputClassName}
      />

      {open && !readOnly && (known.length > 0 || (isFresh && typed.length > 0)) && (
        <div className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border bg-card shadow-md">
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {t(field.headingKey)}
          </p>
          <ul className="max-h-56 overflow-y-auto pb-1">
            {known.map((row, index) => (
              <li key={row.value}>
                <button
                  type="button"
                  // Mouse-down keeps focus on the field, so the blur that closes the list never
                  // beats the tap that fills the box.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(row.value)}
                  className={cn(
                    "flex min-h-10 w-full items-center justify-between gap-2 px-2.5 text-left text-sm",
                    index === highlight ? "bg-primary/10" : "hover:bg-muted/60",
                  )}
                >
                  <span className="truncate font-medium">{row.value}</span>
                  <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{row.count}</span>
                </button>
              </li>
            ))}
            {isFresh && typed.length > 0 && (
              <li className="px-2.5 py-2 text-xs text-muted-foreground">{t(field.freshKey)}</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The brand box, offered the makers the catalogue already files. */
export function CatalogBrandInput(props: Omit<SuggestInputProps, "field">) {
  return <SuggestInput {...props} field={BRAND_FIELD} />;
}

/** The warranty box, offered the promises the catalogue already files. */
export function CatalogWarrantyInput(props: Omit<SuggestInputProps, "field">) {
  return <SuggestInput {...props} field={WARRANTY_FIELD} />;
}
