import { ApiError } from "./errors";

/**
 * DRF answers a rejected write with the offending fields as keys. Turning that into a
 * field -> message map is what lets a server refusal land under the box it came from instead of
 * vanishing into a toast the rep has already scrolled past.
 */
export function fieldErrorsOf(error: unknown): Record<string, string> {
  const data = error instanceof ApiError ? error.data : null;
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const out: Record<string, string> = {};
  for (const [field, value] of Object.entries(data as Record<string, unknown>)) {
    if (field === "detail" || field === "non_field_errors") continue;
    const message = Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
    if (message) out[field] = message;
  }
  return out;
}

/** The whole-body message DRF puts under detail/non_field_errors, when it sends one. */
export function generalErrorOf(error: unknown): string {
  const data = error instanceof ApiError ? error.data : null;
  if (!data || typeof data !== "object" || Array.isArray(data)) return "";
  const record = data as Record<string, unknown>;
  for (const key of ["detail", "non_field_errors", "message"]) {
    const value = record[key];
    const text = Array.isArray(value) ? String(value[0] ?? "") : typeof value === "string" ? value : "";
    if (text) return text;
  }
  return "";
}
