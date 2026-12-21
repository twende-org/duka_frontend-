/**
 * The one control that creates a shelf: a lead naming a new catalogue word.
 *
 * A word is two strings doing two different jobs. The Swahili one is what the merchant
 * and the curator read on the pill; the English one is the key a shop's own shelf row is
 * filed under the moment staff tap a product in. File either alone and the damage is not
 * local — an unlabelled word shows English inside a Swahili interface in every shop that
 * uses it, and a word keyed in Swahili becomes a second shelf beside the same product's
 * English one. So the pair is asked for here, in the order a person reads them, and the
 * preview below the boxes is the actual answer: it shows what the pill will say.
 */
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/lib/i18n";

export interface WordNames {
  name: string;
  nameSw: string;
}

interface CatalogWordFormProps {
  value: WordNames;
  errors?: Record<string, string>;
  busy?: boolean;
  onChange: (next: WordNames) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export const CatalogWordForm: React.FC<CatalogWordFormProps> = ({
  value, errors = {}, busy = false, onChange, onSubmit, onCancel,
}) => {
  const { t } = useI18n();
  const english = value.name.trim();
  const swahili = value.nameSw.trim();
  const complete = Boolean(english && swahili);

  // A missing half stays visible as a gap rather than collapsing into the other name: the
  // empty parentheses are what make a lead finish the pair instead of guessing at the rule.
  const preview = swahili ? `${swahili} (${english || "—"})` : english;

  // Enter means "add the word". Both boxes sit inside the product row's own <form>, so an
  // unhandled Enter there would file a half-typed product instead of naming a shelf.
  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (complete) onSubmit();
  }

  return (
    <div className="mt-2 space-y-2 rounded-md border border-border/60 p-2">
      <div>
        <Label htmlFor="catalog-word-sw" className="mb-1 block text-xs font-medium">
          {t("admin.catalogAddWordSw")}
        </Label>
        <Input id="catalog-word-sw" value={value.nameSw} disabled={busy}
          onChange={(event) => onChange({ ...value, nameSw: event.target.value })}
          onKeyDown={onKeyDown} />
        {errors.nameSw && <p className="mt-1 text-xs text-destructive">{errors.nameSw}</p>}
      </div>
      <div>
        <Label htmlFor="catalog-word-en" className="mb-1 block text-xs font-medium">
          {t("admin.catalogAddWordEn")}
        </Label>
        <Input id="catalog-word-en" value={value.name} disabled={busy}
          onChange={(event) => onChange({ ...value, name: event.target.value })}
          onKeyDown={onKeyDown} />
        <p className="mt-1 text-xs text-muted-foreground">{t("admin.catalogAddWordEnHint")}</p>
        {errors.name && <p className="mt-1 text-xs text-destructive">{errors.name}</p>}
      </div>
      {preview && (
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {t("admin.catalogAddWordPreview")}
          </span>
          <span className="inline-flex h-9 min-w-0 items-center rounded-md border border-primary/50 bg-primary/10 px-2.5 text-xs font-medium text-primary">
            <span className="truncate">{preview}</span>
          </span>
        </div>
      )}
      <div className="flex gap-2">
        <Button type="button" onClick={onSubmit} disabled={!complete || busy}>
          {t("admin.catalogAddWordSave")}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
          {t("admin.catalogCancel")}
        </Button>
      </div>
      {!complete && (
        <p className="text-xs text-muted-foreground">{t("admin.catalogAddWordNeedsBoth")}</p>
      )}
    </div>
  );
};

export default CatalogWordForm;
