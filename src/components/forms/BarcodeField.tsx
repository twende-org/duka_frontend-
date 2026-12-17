import { useState, type ReactNode } from "react";
import { ClipboardPaste, ScanLine } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { Field, fieldA11y } from "./Field";

/**
 * A code the rep either scans or types, on one line.
 *
 * The IMEI/barcode controls used to put their Paste and Scan buttons on a row of their own above the
 * input, so on a phone the field and its actions were separated by the keyboard. Here the action sits
 * at the end of the same row, and typing is never refused: a code the shop has never seen is still
 * accepted, the counter just says how long it is.
 */
export function BarcodeField({
  id,
  label,
  value,
  onValueChange,
  error,
  hint,
  onScan,
  placeholder,
  required,
  className,
  expectedLength,
  trailing,
}: {
  id: string;
  label: ReactNode;
  value: string;
  onValueChange: (raw: string) => void;
  error?: string;
  hint?: ReactNode;
  onScan?: () => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
  /** EAN-13 shows "13", an IMEI box shows nothing. */
  expectedLength?: number;
  trailing?: ReactNode;
}) {
  const { t } = useI18n();
  const [pasteError, setPasteError] = useState("");
  const digits = value.replace(/\D/g, "");
  const canPaste = typeof navigator !== "undefined" && Boolean(navigator.clipboard?.readText);

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      onValueChange(text.replace(/[^\w-]/g, ""));
      setPasteError("");
    } catch {
      // A blocked clipboard is the browser's answer, not the rep's mistake: say how to get round it.
      setPasteError(t("form.pasteBlocked"));
    }
  }

  const shownError = error || pasteError;
  const counter = hint ?? (expectedLength ? `${digits.length}/${expectedLength}` : undefined);

  return (
    <Field
      id={id}
      label={label}
      error={shownError}
      hint={counter}
      required={required}
      className={className}
      wire={false}
    >
      <div className="flex items-center gap-2">
        <Input
          {...fieldA11y(id, { error: shownError, hint: counter })}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onChange={(event) => onValueChange(event.target.value)}
          className="min-h-11 min-w-0 flex-1 rounded-xl bg-background font-mono text-base"
        />
        {onScan && (
          <button
            type="button"
            onClick={onScan}
            aria-label={t("form.scanCode")}
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary hover:bg-primary/20"
          >
            <ScanLine className="h-4 w-4" />
          </button>
        )}
        {canPaste && (
          <button
            type="button"
            onClick={paste}
            aria-label={t("form.paste")}
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-border/60 text-muted-foreground hover:bg-muted/60"
          >
            <ClipboardPaste className="h-4 w-4" />
          </button>
        )}
        {trailing && <div className="flex shrink-0 items-center gap-1">{trailing}</div>}
      </div>
    </Field>
  );
}

/** The chip strip that used to scroll sideways: a rep reads a list of codes by seeing them. */
export function ChipStrip({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-1.5", className)}>{children}</div>;
}
