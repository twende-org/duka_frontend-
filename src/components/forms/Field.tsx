import { useEffect, useState, isValidElement, cloneElement, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";

/**
 * The a11y wiring a labelled control needs. Exported so a control that lives inside a compound
 * component (a Radix select trigger, a popover button) can carry it itself.
 */
export function fieldA11y(id: string, opts: { error?: string; hint?: ReactNode } = {}) {
  // An error replaces the hint on screen, so the control must not point at a line that is not there.
  const describedBy = opts.error ? `${id}-error` : opts.hint ? `${id}-hint` : "";
  return {
    id,
    "aria-invalid": opts.error ? true : undefined,
    "aria-describedby": describedBy || undefined,
  };
}

/**
 * One labelled control: label, input, hint, and the field's own error line.
 *
 * The merchant forms each wrote their own <label> with no htmlFor, so a screen reader announced
 * every input as unnamed and tapping a label did nothing. The error line always reserves its
 * height: a message appearing under "Bei ya kununulia" must not shove the fields below it down the
 * screen while a thumb is mid-scroll.
 */
export function Field({
  id,
  label,
  hint,
  error,
  required,
  className,
  wire = true,
  children,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  className?: string;
  /** False when the caller already spread fieldA11y(id) onto the control itself. */
  wire?: boolean;
  children: ReactNode;
}) {
  const a11y = fieldA11y(id, { error, hint });
  const { t } = useI18n();
  const child = wire
    ? Children0(children, (node) => (isValidElement(node) ? cloneElement(node, a11y) : node))
    : children;

  return (
    <div className={cn("min-w-0", className)}>
      <Label htmlFor={id} className="mb-1 block text-sm font-bold leading-tight text-foreground">
        {label}
        {required && (
          <>
            <span aria-hidden="true" className="ml-0.5 text-primary"> *</span>
            <span className="sr-only"> {t("form.fieldRequired")}</span>
          </>
        )}
      </Label>
      {child}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1 min-h-[1.05rem] text-xs leading-tight text-muted-foreground">
          {hint}
        </p>
      )}
      <p
        id={`${id}-error`}
        role="status"
        className={cn(
          "mt-1 min-h-[1.05rem] text-xs font-semibold leading-tight text-destructive",
          !error && "invisible",
        )}
      >
        {error || " "}
      </p>
    </div>
  );
}

/** Hand the wiring to the first real element, leave the rest alone. */
function Children0(children: ReactNode, fn: (node: ReactNode) => ReactNode): ReactNode {
  let done = false;
  const map = (node: ReactNode): ReactNode => {
    if (done) return node;
    if (Array.isArray(node)) return node.map(map);
    if (isValidElement(node)) {
      done = true;
      return fn(node);
    }
    return node;
  };
  return map(children);
}

/**
 * Fields side by side only where they stay readable. A number field is never three-up on a phone:
 * "1,250,000" inside a 100px box cannot be read back, so the rep cannot tell what they typed.
 */
export function FieldGrid({
  cols = 2,
  className,
  children,
}: {
  cols?: 1 | 2 | 3;
  className?: string;
  children: ReactNode;
}) {
  const track = cols === 1
    ? "grid-cols-1"
    : cols === 2
      ? "grid-cols-1 sm:grid-cols-[repeat(2,minmax(0,1fr))]"
      : "grid-cols-1 min-[560px]:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))]";
  return <div className={cn("grid gap-x-3 gap-y-2", track, className)}>{children}</div>;
}

/**
 * A titled block of fields. Optional sections fold on a phone so the form opens at what has to be
 * filled, but a folded section that gains an error forces itself open — hiding the reason a save
 * failed is how a form turns into a wall.
 */
export function FormSection({
  id,
  title,
  icon,
  collapsible,
  defaultOpen = true,
  errorCount = 0,
  children,
}: {
  id: string;
  title: string;
  icon?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  errorCount?: number;
  children: ReactNode;
}) {
  const foldable = Boolean(collapsible);
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen || !foldable);
  const [wasErrored, setWasErrored] = useState(false);

  useEffect(() => {
    if (errorCount > 0 && !wasErrored) {
      setOpen(true);
      setWasErrored(true);
    } else if (errorCount === 0 && wasErrored) {
      setWasErrored(false);
    }
  }, [errorCount, wasErrored]);

  return (
    <section className="rounded-2xl border bg-card/50 p-4 shadow-sm sm:p-5">
      <div className={cn("flex items-center gap-2", (foldable && open) || !foldable ? "mb-4" : "")}>
        {icon && <span className="shrink-0 text-primary">{icon}</span>}
        <h3 className="min-w-0 flex-1 text-base font-black leading-tight sm:text-lg">{title}</h3>
        {errorCount > 0 && (
          <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-black text-destructive">
            {errorCount}
          </span>
        )}
        {foldable && (
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-expanded={open}
            aria-controls={`${id}-body`}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted/60"
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", !open && "-rotate-90")} />
            <span className="sr-only">{open ? t("form.foldSection") : t("form.expandSection")}</span>
          </button>
        )}
      </div>
      {(!foldable || open) && <div id={`${id}-body`} className="space-y-3">{children}</div>}
    </section>
  );
}
