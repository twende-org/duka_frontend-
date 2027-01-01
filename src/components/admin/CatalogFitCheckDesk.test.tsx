import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CatalogFitCheckDesk from "./CatalogFitCheckDesk";
import { ApiError } from "@/lib/api/errors";

/**
 * The queue a fit is judged from, tested on the things a curator would otherwise be fooled by:
 *
 * The whole branch has to be on the card, because "Hiace" alone does not say whose Hiace and a brake
 * shoe answers for two. Confirming must not touch the row, so nothing but the decision and an optional
 * reason leave this screen. An empty reason box must not erase the qualifier the typist filed — the
 * payload has to carry no `note` at all. A refusal from the server keeps its own words on the line it
 * is about and leaves the line where it was, and a curator who cannot open the door at all gets no
 * panel rather than a locked one.
 */
vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => ({
      "admin.fitsConfirmedToast": "{fit} is confirmed",
      "admin.fitsReopenedToast": "{fit} is back in the queue",
      "admin.fitsFilterWaiting": "Waiting",
      "admin.fitsFilterChecked": "Checked",
      "admin.fitsRowOff": "row switched off",
    }[key] ?? key),
    lang: "en",
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const api = vi.hoisted(() => ({
  claims: [] as Record<string, unknown>[],
  error: null as unknown,
  verifyError: null as unknown,
  sent: [] as Record<string, unknown>[],
  reads: [] as (string | undefined)[],
}));

vi.mock("@/lib/api/domains/catalogCurator", () => ({
  fetchCatalogFitmentClaims: vi.fn(async (query: { status?: string } = {}) => {
    api.reads.push(query.status);
    if (api.error) throw api.error;
    const wanted = query.status || "unverified";
    const claims = wanted === "all" ? api.claims
      : api.claims.filter((claim) => (claim.verified ?? false) === (wanted === "verified"));
    return { claims, unverified: api.claims.filter((claim) => !claim.verified).length };
  }),
  verifyCatalogFitmentClaim: vi.fn(async (id: string, input: Record<string, unknown>) => {
    api.sent.push({ id, ...input });
    if (api.verifyError) throw api.verifyError;
    const claim = api.claims.find((row) => row.id === id);
    return {
      ...claim,
      verified: Boolean(input.verified),
      ...(typeof input.note === "string" ? { note: input.note } : {}),
    };
  }),
}));

function claim(overrides: Record<string, unknown> = {}) {
  return {
    id: "c-1", rowId: "r-1", rowName: "Bosch Hiace Brake Shoe", name: "Hiace Brake Shoe",
    brand: "Bosch", sectionKey: "vehicles", categoryName: "Brake Parts",
    targetId: "t-1", targetName: "Hiace", targetType: "model", fitPath: "Toyota > Hiace",
    note: "", verified: false, claimedAt: "2026-12-20T10:00:00Z",
    reviewStatus: "approved", isActive: true, ...overrides,
  };
}

function desk(overrides = {}) {
  return render(<CatalogFitCheckDesk
    sectionNames={{ vehicles: "Vehicles", electronics: "Electronics" }}
    onOpenRow={vi.fn()} {...overrides} />);
}

beforeEach(() => {
  api.claims = [];
  api.error = null;
  api.verifyError = null;
  api.sent = [];
  api.reads = [];
});

describe("CatalogFitCheckDesk", () => {
  it("shows the part, the whole branch it claims, and the lane it belongs to", async () => {
    api.claims = [claim()];
    desk();
    expect(await screen.findByText("Bosch Hiace Brake Shoe")).toBeTruthy();
    expect(screen.getByText("Toyota > Hiace")).toBeTruthy();
    const meta = screen.getByText(/Vehicles/);
    expect(meta.textContent).toContain("Brake Parts");
    expect(meta.textContent).toContain("Model");
  });

  it("renders nothing when no fit has ever been claimed", async () => {
    const { container } = desk();
    await waitFor(() => expect(api.reads).toEqual(["all"]));
    expect(container.textContent).toBe("");
  });

  it("reads the ledger once and splits it by hand, so the counts cannot disagree", async () => {
    api.claims = [claim(), claim({ id: "c-2", fitPath: "Toyota > Hiace > 2L", verified: true })];
    desk();
    expect(await screen.findByText("Waiting (1)")).toBeTruthy();
    expect(screen.getByText("Checked (1)")).toBeTruthy();
    expect(api.reads).toEqual(["all"]);
  });

  it("confirms a fit without rewriting the typist's reason", async () => {
    api.claims = [claim({ note: "front only" })];
    desk();
    fireEvent.click(await screen.findByText("admin.fitsConfirm"));
    await waitFor(() => expect(api.sent.length).toBe(1));
    // No `note` key at all: an empty reason box means "keep what the typist filed", not "erase it".
    expect(api.sent[0]).toEqual({ id: "c-1", verified: true });
    expect(await screen.findByText("Waiting")).toBeTruthy();
    expect(screen.getByText("Checked (1)")).toBeTruthy();
    // The line follows the curator's eye to the tab it now belongs to, still naming the branch.
    expect(screen.getByText("Toyota > Hiace")).toBeTruthy();
    expect(screen.getByText("front only")).toBeTruthy();
  });

  it("sends a reason the curator typed along with the decision", async () => {
    api.claims = [claim()];
    desk();
    fireEvent.click(await screen.findByText("admin.fitsQualify"));
    fireEvent.change(screen.getByLabelText("admin.fitsQualifyLabel"),
      { target: { value: "  2019 up  " } });
    fireEvent.click(screen.getByText("admin.fitsConfirm"));
    await waitFor(() => expect(api.sent.length).toBe(1));
    expect(api.sent[0]).toEqual({ id: "c-1", verified: true, note: "2019 up" });
  });

  it("sends a checked fit back to the queue", async () => {
    api.claims = [claim({ verified: true })];
    desk();
    // The panel opens on the work, so reaching a decision that has to be undone is a tap away.
    fireEvent.click(await screen.findByText("Checked (1)"));
    fireEvent.click(screen.getByText("admin.fitsSendBack"));
    await waitFor(() => expect(api.sent[0]).toEqual({ id: "c-1", verified: false }));
    expect(await screen.findByText("Waiting (1)")).toBeTruthy();
  });

  it("hands the row to the desk so the fit is edited where fits are filed", async () => {
    api.claims = [claim()];
    const onOpenRow = vi.fn();
    desk({ onOpenRow });
    fireEvent.click(await screen.findByText("admin.fitsOpenRow"));
    expect(onOpenRow).toHaveBeenCalledWith("r-1", expect.anything());
  });

  it("keeps the line and the server's own sentence when the door refuses", async () => {
    api.claims = [claim()];
    api.verifyError = new ApiError("refused", {
      status: 403, data: { detail: ["That vertical is not yours to change."] },
    });
    const onDecided = vi.fn();
    desk({ onDecided });
    fireEvent.click(await screen.findByText("admin.fitsConfirm"));
    expect((await screen.findByRole("alert")).textContent).toContain("not yours to change");
    expect(screen.getByText("Toyota > Hiace")).toBeTruthy();
    expect(onDecided).not.toHaveBeenCalled();
    expect(screen.getByText("Waiting (1)")).toBeTruthy();
  });

  it("re-reads the queue when the claim it was shown no longer exists", async () => {
    api.claims = [claim()];
    api.verifyError = new ApiError("gone", {
      status: 400, data: { detail: ["No fit claim with that id. Reload the queue."] },
    });
    desk();
    fireEvent.click(await screen.findByText("admin.fitsConfirm"));
    await waitFor(() => expect(api.reads).toEqual(["all", "all"]));
  });

  it("removes itself when the account cannot open the door", async () => {
    api.error = new ApiError("forbidden", { status: 403 });
    const { container } = desk();
    await waitFor(() => expect(api.reads).toEqual(["all"]));
    expect(container.textContent).toBe("");
  });

  it("says the queue failed rather than showing an empty one", async () => {
    api.error = new ApiError("boom", { status: 500 });
    desk();
    expect(await screen.findByText("boom")).toBeTruthy();
    expect(screen.getByText("admin.fitsRetry")).toBeTruthy();
  });

  it("warns that a switched-off row is riding along, so a tick is not a publish", async () => {
    api.claims = [claim({ isActive: false })];
    desk();
    expect(await screen.findByText(/row switched off/)).toBeTruthy();
  });
});
