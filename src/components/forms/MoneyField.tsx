import { useState, type FocusEvent } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Field, fieldA11y } from "./Field";

/**
 * Numbers a shopkeeper types, not numbers a browser decides.
 *
 * These inputs are type="text" with an inputMode because type="number" hides the thousands
 * grouping a TZS price needs (1250000 vs 1,250,000), sprouts spinner arrows that eat a third of a
 * phone-width field, and on iOS drops the decimal keypad. An empty box stays empty: the forms used
 * to write Number(x) === 0 ? "" : x at read time and 0 at submit time, which turned "I have not
 * said the price yet" into "the price is zero".
 */
export function NumberField({
  id,
  label,
  value,
  onValueChange,
  error,
  hint,
  required,
  money,
  suffix,
  placeholder,
  className,
  inputMode = "decimal",
  onBlur,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onValueChange: (raw: string) => void;
  error?: string;
  hint?: string;
  required?: boolean;
  money?: boolean;
  suffix?: string;
  placeholder?: string;
  className?: string;
  inputMode?: "decimal" | "numeric";
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  disabled?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const shown = focused ? value : money ? groupNumber(value) : value;
  const tag = suffix ?? (money ? "TZS" : null);

  return (
    <Field id={id} label={label} hint={hint} error={error} required={required} className={className} wire={false}>
      <div className="relative">
        <Input
          {...fieldA11y(id, { error, hint })}
          type="text"
          inputMode={inputMode}
          autoComplete="off"
          disabled={disabled}
          value={shown}
          placeholder={placeholder ?? "0"}
          onFocus={() => setFocused(true)}
          onBlur={(event) => {
            setFocused(false);
            // Only write back what the grouping actually changed: a blur that re-sends the same
            // number marks a staged line dirty for no reason.
            if (money) {
              const plain = groupNumber(value).replace(/,/g, "");
              if (plain !== value) onValueChange(plain);
            }
            onBlur?.(event);
          }}
          onChange={(event) => onValueChange(money ? sanitizeAmount(event.target.value) : sanitizeNumber(event.target.value))}
          className={cn("min-h-11 rounded-xl bg-background text-base", tag && "pr-12 tabular-nums")}
        />
        {tag && (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-black uppercase text-muted-foreground">
            {tag}
          </span>
        )}
      </div>
    </Field>
  );
}

export function MoneyField(props: Omit<Parameters<typeof NumberField>[0], "money" | "inputMode">) {
  return <NumberField {...props} money inputMode="decimal" />;
}

/** Digits with at most one decimal point; anything else the keyboard sent is dropped, not refused. */
export function sanitizeNumber(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, "");
  const [head, ...rest] = cleaned.split(".");
  return rest.length ? `${head}.${rest.join("")}` : head;
}

export function sanitizeAmount(raw: string): string {
  return sanitizeNumber(raw.replace(/,/g, ""));
}

/** 1250000 -> "1,250,000"; keeps a trailing dot or partial decimal so typing does not stutter. */
export function groupNumber(raw: string): string {
  if (!raw) return "";
  const negative = raw.startsWith("-");
  const body = negative ? raw.slice(1) : raw;
  const dot = body.indexOf(".");
  const int = dot === -1 ? body : body.slice(0, dot);
  const dec = dot === -1 ? "" : body.slice(dot);
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${grouped}${dec}`;
}

export function amountValue(raw: string | number): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  const parsed = Number(raw.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}
