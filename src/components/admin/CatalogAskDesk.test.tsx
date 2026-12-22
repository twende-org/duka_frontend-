import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CatalogAskDesk from "./CatalogAskDesk";
import { ApiError } from "@/lib/api/errors";

/**
 * The queue a lead answers shops from, tested on the things that would otherwise be believed:
 *
 * A panel that appears for a typist is a door that will 403 them, and a panel with no ledger behind it
 * pushes the filing table off a phone for nothing — so both render nothing. The shop's own spelling has
 * to survive onto the card ("lita 60", not "60L"), because that is the evidence the filing decision is
 * made from. A refusal cannot be sent without a reason, since a reasonless "no" is the failure this
 * whole desk exists to close. And when the server refuses an answer — marking a line answered while the
 * catalogue still has no such size — its own sentence goes on the line it is about and the line stays
 * in the queue.
 */
/**
 * The copy a placeholder needs is the copy the sentence is tested against: `t: key => key` would
 * quietly make every "{n} shops" assertion below pass on a screen that printed nothing.
 */
vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => ({
      "admin.asksShops": "{n} shops",
      "admin.asksShopOne": "1 shop",
      "admin.asksShopsMore": "and {n} more",
      "admin.asksAnsweredToast": "{value} is answered",
      "admin.asksSkipped": "{n} had already been answered by somebody else",
    }[key] ?? key),
    lang: "en",
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const api = vi.hoisted(() => ({
  asks: [] as Record<string, unknown>[],
  error: null as unknown,
  resolveError: null as unknown,
  sent: [] as Record<string, unknown>[],
  skipped: [] as string[],
  /** Which queue each desk open asked for, oldest first. */
  reads: [] as (string | undefined)[],
}));

vi.mock("@/lib/api/domains/catalogCurator", () => ({
  fetchCatalogAsks: vi.fn(async (query: { status?: string } = {}) => {
    api.reads.push(query.status);
    if (api.error) throw api.error;
    const wanted = query.status || "open";
    // The door filters, but the desk reads the whole ledger once and splits it by hand: a lead who
    // has nothing waiting still has to be able to reach the answers they gave.
    return wanted === "all" ? api.asks : api.asks.filter((ask) => (ask.status ?? "open") === wanted);
  }),
  resolveCatalogAsks: vi.fn(async (input: Record<string, unknown>) => {
    api.sent.push(input);
    if (api.resolveError) throw api.resolveError;
    // The door takes the line out of the open queue, so a desk that refetches after deciding must not
    // see it come back.
    const closed = new Set((input.askIds as string[]).slice(api.skipped.length));
    api.asks = api.asks.filter((row) => !(row.askIds as string[]).some((id) => closed.has(String(id))));
    return {
      decision: input.decision,
      resolved: [{ kind: "size", value: "60L", state: input.decision,
        note: String(input.note ?? ""), resolvedBy: "lead@x.tz", resolvedAt: "2026-12-02T10:00:00Z" }],
      skipped: api.skipped,
    };
  }),
}));

function ask(overrides: Record<string, unknown> = {}) {
  return {
    rowId: "r-1", rowName: "Ndoo", sectionKey: "kitchen", kind: "size", value: "lita 60",
    shops: 3, shopNames: ["Duka la Ndoo", "Duka la Pili", "Duka la Tatu"],
    askIds: ["a-1", "a-2", "a-3"], askedAt: "2026-12-01T10:00:00Z", status: "open",
    resolvedBy: "", resolvedAt: undefined, note: "", ...overrides,
  };
}

function desk(overrides = {}) {
  const props = { isLead: true, onOpenRow: vi.fn(), onDecided: vi.fn(), ...overrides };
  const view = render(<CatalogAskDesk {...props} />);
  return { ...props, ...view };
}

beforeEach(() => {
  api.asks = [];
  api.error = null;
  api.resolveError = null;
  api.sent = [];
  api.skipped = [];
  api.reads = [];
});

describe("CatalogAskDesk", () => {
  it("never asks the queue for a typist, let alone shows them a locked panel", async () => {
    api.asks = [ask()];
    const { container } = desk({ isLead: false });
    await waitFor(() => expect(container).toBeTruthy());
    expect(api.reads.length).toBe(0);
    expect(container.textContent).toBe("");
  });

  it("renders nothing at all when no shop has ever asked", async () => {
    const { container } = desk();
    await waitFor(() => expect(api.reads).toEqual(["all"]));
    expect(container.textContent).toBe("");
  });

  it("shows the shop's own spelling, how many shops want it, and which ones", async () => {
    api.asks = [ask()];
    desk();
    expect(await screen.findByText("Ndoo")).toBeTruthy();
    expect(screen.getByText("lita 60")).toBeTruthy();
    const line = screen.getByText(/3 shops/);
    expect(line.textContent).toContain("Duka la Ndoo");
    expect(line.textContent).toContain("and 1 more");
  });

  it("says one shop, not one shops, when a single duka asked", async () => {
    api.asks = [ask({ shops: 1, shopNames: ["Duka la Ndoo"] })];
    desk();
    expect(await screen.findByText(/1 shop · Duka la Ndoo/)).toBeTruthy();
  });

  it("hands the row to the desk so the size is filed where sizes are filed", async () => {
    api.asks = [ask()];
    const { onOpenRow } = desk();
    fireEvent.click(await screen.findByText("admin.asksOpenRow"));
    expect(onOpenRow).toHaveBeenCalledWith("r-1", expect.anything());
  });

  it("will not send a refusal that gives the shop no reason", async () => {
    api.asks = [ask()];
    desk();
    fireEvent.click(await screen.findByText("admin.asksRefuse"));
    const send = await screen.findByText("admin.asksRefuseSend");
    expect((send as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("admin.asksRefuseWhy"), { target: { value: "moja tu" } });
    expect((send as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(send);
    await waitFor(() => expect(api.sent.length).toBe(1));
    expect(api.sent[0]).toEqual({ askIds: ["a-1", "a-2", "a-3"], decision: "refused", note: "moja tu" });
  });

  it("keeps the line and reads the server its own words when an answer is refused", async () => {
    api.asks = [ask()];
    api.resolveError = new ApiError("refused", {
      status: 400,
      data: { detail: ['Nothing in the catalogue offers "60L" yet. File the size first.'] },
    });
    const { onDecided } = desk();
    fireEvent.click(await screen.findByText("admin.asksAnswer"));
    expect((await screen.findByRole("alert")).textContent).toContain("File the size first");
    expect(screen.getByText("lita 60")).toBeTruthy();
    expect(onDecided).not.toHaveBeenCalled();
  });

  it("closes the line, tells the scoreboard, and says when somebody got there first", async () => {
    api.asks = [ask()];
    api.skipped = ["a-3"];
    const { onDecided } = desk();
    fireEvent.click(await screen.findByText("admin.asksAnswer"));
    await waitFor(() => expect(onDecided).toHaveBeenCalled());
    const { toast } = await import("sonner");
    expect(vi.mocked(toast.warning)).toHaveBeenCalled();
    // Part of the line was answered by another lead, so the desk re-reads the whole ledger rather than
    // keep a line whose truth it no longer holds.
    await waitFor(() => expect(api.reads).toEqual(["all", "all"]));
    await waitFor(() => expect(screen.queryByText("lita 60")).toBeNull());
  });

  it("filters the ledger it already read, so answered history survives an empty queue", async () => {
    api.asks = [
      ask(),
      ask({ rowId: "r-2", value: "paa 3", askIds: ["a-4"], status: "answered", resolvedBy: "lead@x.tz", note: "imeongezwa" }),
    ];
    desk();
    expect(await screen.findByText("lita 60")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /admin.asksFilterAnswered/ }));
    expect(api.reads).toEqual(["all"]);
    expect(await screen.findByText("imeongezwa")).toBeTruthy();
    expect(screen.getByText(/lead@x\.tz/)).toBeTruthy();
    expect(screen.queryByText("lita 60")).toBeNull();
    // A line nobody is waiting on has no answer button left to press.
    expect(screen.queryByText("admin.asksAnswer")).toBeNull();
  });

  it("stays open for a lead who has only answered things to show", async () => {
    api.asks = [ask({ status: "refused", note: "siko", resolvedBy: "lead@x.tz" })];
    desk();
    // The whole point of reading the ledger at once: a desk that hid itself on an empty open queue
    // left a lead unable to reach a refusal the shops were still reading.
    expect(await screen.findByText(/admin.asksFilterRefused \(1\)/)).toBeTruthy();
    expect(screen.getByText("admin.asksEmptyOpen")).toBeTruthy();
  });

  it("removes itself when the account no longer leads", async () => {
    api.error = new ApiError("forbidden", { status: 403 });
    const { container } = desk();
    await waitFor(() => expect(api.reads).toEqual(["all"]));
    expect(container.textContent).toBe("");
  });

  it("says the queue failed rather than showing an empty one", async () => {
    api.error = new ApiError("boom", { status: 500 });
    desk();
    expect(await screen.findByText("boom")).toBeTruthy();
    expect(screen.getByText("admin.asksRetry")).toBeTruthy();
  });
});
