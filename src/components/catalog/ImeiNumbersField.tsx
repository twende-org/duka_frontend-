import { useMemo, useState } from "react";
import { ClipboardPaste, Hash, Plus, ScanLine, TriangleAlert, X, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { parseImeiGroups } from "@/lib/serials";
import { BarcodeScanner } from "@/components/common/BarcodeScanner";
import { useI18n } from "@/lib/i18n";

const MAX_IMEI_LENGTH = 100;

export interface ImeiIssues {
  inList: string[];
  onShelf: string[];
  tooLong: string[];
}

/** Same rules the backend applies, computed live so nothing waits for a 400. */
export function imeiIssues(value: string[][], knownImeis?: string[]): ImeiIssues {
  const issues: ImeiIssues = { inList: [], onShelf: [], tooLong: [] };
  const known = new Set(knownImeis || []);
  const seen = new Set<string>();
  for (const group of value) {
    for (const imei of group) {
      if (seen.has(imei)) issues.inList.push(imei);
      seen.add(imei);
      if (known.has(imei)) issues.onShelf.push(imei);
      if (imei.length > MAX_IMEI_LENGTH) issues.tooLong.push(imei);
    }
  }
  return issues;
}

interface ImeiNumbersFieldProps {
  /** One group per physical phone; every IMEI for that phone stays in its group. */
  value: string[][];
  onChange: (next: string[][]) => void;
  /** Physical devices the caller still needs; renders the "n/m" counter when set. */
  required?: number;
  /** IMEIs the shop already holds — flagged red before the backend rejects them. */
  knownImeis?: string[];
  disabled?: boolean;
  scanTitle?: string;
  placeholder?: string;
  className?: string;
}

export default function ImeiNumbersField({
  value,
  onChange,
  required,
  knownImeis,
  disabled,
  scanTitle,
  placeholder,
  className,
}: ImeiNumbersFieldProps) {
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const [extraInput, setExtraInput] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteValue, setPasteValue] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanTarget, setScanTarget] = useState<number | null>(null);
  const [addingTo, setAddingTo] = useState<number | null>(null);
  const [scanNonce, setScanNonce] = useState(0);

  const issues = useMemo(() => imeiIssues(value, knownImeis), [value, knownImeis]);
  const complete = required === undefined || value.length >= required;

  const addImeis = (tokens: string[], target: number | null = null) => {
    const codes = [...new Set(tokens.map((token) => token.trim().slice(0, MAX_IMEI_LENGTH)).filter(Boolean))];
    if (codes.length === 0) return;
    if (target === null) {
      onChange([...value, codes]);
      return;
    }
    onChange(value.map((group, index) => index === target
      ? [...group, ...codes.filter((code) => !group.includes(code))]
      : group));
  };

  const commitInput = () => {
    const valueToAdd = addingTo === null ? input : extraInput;
    if (!valueToAdd.trim() || disabled) return;
    const tokens = valueToAdd.split(/[\s,;]+/).map((token) => token.trim()).filter(Boolean);
    addImeis(tokens, addingTo);
    setInput("");
    setExtraInput("");
    setAddingTo(null);
  };

  const startScan = (target: number | null) => {
    setScanTarget(target);
    setAddingTo(null);
    setInput("");
    setScanning(true);
  };

  const handleScanResult = (payload: string) => {
    addImeis(payload.split(/[\s,;]+/), scanTarget);
    setScanNonce((nonce) => nonce + 1);
  };

  const removeImei = (groupIndex: number, imei: string) => {
    onChange(value.map((group, index) => {
      if (index !== groupIndex) return group;
      const next = group.filter((value) => value !== imei);
      return next.length > 0 ? next : [];
    }).filter((group) => group.length > 0));
  };

  return (
    <div className={cn("space-y-2", className)}>
      <span className="block min-w-0 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
        {t("sales.imeiLabel")}
        {required !== undefined && (
          <span
            className={cn(
              "ml-2 rounded-full px-2 py-0.5 font-bold tabular-nums",
              complete ? "bg-emerald-500/15 text-emerald-600" : "bg-amber-500/15 text-amber-600"
            )}
          >
            {value.length}/{required}
          </span>
        )}
      </span>

      {/* The scanner button belongs on the same row as the box: a rep holds the phone in one hand and
          the box in the other, and cannot reach a control the keyboard has pushed off screen. */}
      <div className="flex items-center gap-2">
        <Input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitInput();
            }
          }}
          disabled={disabled}
          inputMode="numeric"
          autoComplete="off"
          aria-label={t("sales.imeiLabel")}
          placeholder={placeholder ?? t("serials.placeholder")}
          className="min-h-11 min-w-0 flex-1 rounded-xl bg-background font-mono text-base"
        />
        <button
          type="button"
          className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          disabled={disabled || !input.trim()}
          onClick={commitInput}
          aria-label={t("serials.add")}
          title={t("serials.add")}
        >
          <Hash className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary hover:bg-primary/20 disabled:opacity-50"
          disabled={disabled}
          onClick={() => startScan(null)}
          aria-label={t("form.scanCode")}
          title={t("serials.scan")}
        >
          <ScanLine className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={cn(
            "flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border text-muted-foreground disabled:opacity-50",
            pasteOpen ? "border-primary/30 bg-primary/10 text-primary" : "border-border/60 hover:bg-muted/60",
          )}
          disabled={disabled}
          onClick={() => setPasteOpen((open) => !open)}
          aria-label={t("serials.paste")}
          aria-expanded={pasteOpen}
          title={pasteOpen ? t("common.cancel") : t("serials.paste")}
        >
          {pasteOpen ? <X className="h-4 w-4" /> : <ClipboardPaste className="h-4 w-4" />}
        </button>
      </div>

      {pasteOpen && (
        <div className="space-y-1.5 rounded-xl border border-border/60 bg-muted/20 p-3">
          <Textarea
            value={pasteValue}
            onChange={(event) => setPasteValue(event.target.value)}
            disabled={disabled}
            rows={3}
            placeholder={t("serials.pasteDevicesHint")}
            className="rounded-lg bg-background font-mono text-base"
          />
          <div className="flex justify-end">
            <Button
              type="button"
              className="min-h-11 rounded-xl px-4 text-sm"
              disabled={disabled || parseImeiGroups(pasteValue).length === 0}
              onClick={() => {
                onChange([...value, ...parseImeiGroups(pasteValue)]);
                setPasteValue("");
                setPasteOpen(false);
              }}
            >
              {t("serials.add")}
            </Button>
          </div>
        </div>
      )}

      {value.length > 0 && (
        <div className="space-y-1.5">
          {value.map((group, groupIndex) => (
            <div
              key={`${groupIndex}-${group[0]}`}
              className="flex items-center gap-2 rounded-lg border border-border/60 bg-background px-2 py-1.5"
            >
              <span className="shrink-0 text-[10px] font-black uppercase tracking-wide text-muted-foreground">
                {t("serials.deviceNumber").replace("{n}", String(groupIndex + 1))}
              </span>
              {/* A clerk reads the box numbers back before saving — a rail you scroll sideways hides
                  the second IMEI of a dual-SIM phone, which is exactly the one that causes trouble. */}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                {group.map((imei) => {
                  const conflict = issues.onShelf.includes(imei) || issues.inList.includes(imei);
                  return (
                    <span
                      key={imei}
                      className={cn(
                        "flex min-h-8 items-center gap-1 rounded-md border px-2 font-mono text-xs font-semibold",
                        conflict
                          ? "border-destructive/40 bg-destructive/5 text-destructive"
                          : "border-border/60 bg-muted/40"
                      )}
                    >
                      {imei}
                      <button
                        type="button"
                        onClick={() => removeImei(groupIndex, imei)}
                        disabled={disabled}
                        aria-label={`${t("catalog.remove")} ${imei}`}
                        className="-mr-1 flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:text-destructive"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  );
                })}
                {addingTo === groupIndex && (
                  <Input
                    autoFocus
                    value={extraInput}
                    onChange={(event) => setExtraInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitInput();
                      }
                    }}
                    disabled={disabled}
                    inputMode="numeric"
                    autoComplete="off"
                    aria-label={t("serials.extraImei")}
                    placeholder={t("serials.extraImeiPlaceholder")}
                    className="min-h-11 w-[min(11rem,45vw)] shrink-0 rounded-lg bg-background px-2 font-mono text-base"
                  />
                )}
              </div>
              <div className="flex shrink-0 items-center">
                <button
                  type="button"
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-primary/10 hover:text-primary disabled:opacity-50"
                  disabled={disabled}
                  onClick={() => startScan(groupIndex)}
                  aria-label={`${t("serials.scan")} ${t("serials.deviceNumber").replace("{n}", String(groupIndex + 1))}`}
                  title={t("serials.extraImei")}
                >
                  <ScanLine className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-primary/10 hover:text-primary disabled:opacity-50"
                  disabled={disabled}
                  onClick={() => addingTo === groupIndex ? commitInput() : setAddingTo(groupIndex)}
                  aria-label={t("serials.extraImei")}
                  title={t("serials.extraImei")}
                >
                  {addingTo === groupIndex ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => onChange(value.filter((_, index) => index !== groupIndex))}
                  disabled={disabled}
                  aria-label={`${t("catalog.remove")} ${t("serials.deviceNumber").replace("{n}", String(groupIndex + 1))}`}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {(issues.inList.length > 0 || issues.onShelf.length > 0 || issues.tooLong.length > 0) && (
        <p className="flex items-start gap-1.5 text-[11px] font-semibold text-destructive">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>
            {issues.tooLong.length > 0
              ? t("serials.tooLong")
              : issues.onShelf.length > 0
                ? `${issues.onShelf.join(", ")} — ${t("serials.alreadyOnShelf")}`
                : `${issues.inList.join(", ")} — ${t("serials.duplicateImei")}`}
          </span>
        </p>
      )}

      <p className="text-[10px] font-medium text-muted-foreground">{t("serials.deviceHint")}</p>

      {scanning && (
        <BarcodeScanner
          key={scanNonce}
          isOpen
          onClose={() => {
            setScanning(false);
            setScanTarget(null);
          }}
          onResult={handleScanResult}
          title={scanTitle ?? t("serials.scanTitle")}
        />
      )}
    </div>
  );
}
