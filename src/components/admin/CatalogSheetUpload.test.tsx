import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CatalogSheetUpload } from "./CatalogSheetUpload";
import { ApiError } from "@/lib/api/errors";
import {
  SHEET_REASON_KEYS, SHEET_REASON_SW, sheetReasonText, type SheetLine,
} from "@/lib/api/domains/catalogSheet";
import { refusedLinesCsv } from "@/lib/excel/catalogV2Read";

/**
 * The upload desk, tested on the four things it must never get wrong.
 *
 * It must not file a row the judge refused, it must not ask a lead about a word nobody ticked, it must not
 * send a sheet twice because a finger slipped, and it must not show a typist a rule they cannot read — which
 * for a Swahili desk means every key in the server's table has to arrive as a sentence.
 *
 * The API domain is real here, mocked only at the HTTP client: the shapes the desk renders are the shapes the
 * server answers, and a test that stubs the mapper proves the map rather than the screen.
 */

const view = vi.hoisted(() => ({ lang: "sw" as "sw" | "en" }));
const http = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
const read = vi.hoisted(() => ({
  grid: { tab: "Bidhaa", headers: [] as string[], rows: [] as string[][] },
  refusedCsv: [] as number[][],
}));

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, lang: view.lang }),
}));
vi.mock("@/lib/api", async (original) => {
  const real = await original<typeof import("@/lib/api")>();
  return { ...real, getApiClient: () => ({ post: http.post, get: http.get }) };
});
vi.mock("@/lib/api/domains/catalogCurator", () => ({
  fetchCatalogCoverage: vi.fn(async () => ({
    sections: [
      { key: "auto", name: "Auto Parts", nameSw: "Vifaa", canWrite: true },
      { key: "electronics", name: "Electronics", nameSw: "Elektroniki", canWrite: false },
    ],
    unfiled: { rows: 0, live: 0, keys: [] },
  })),
  fetchCatalogWords: vi.fn(async () => [{ name: "Bulbs", nameSw: "Balbu", rows: 4 }]),
}));
vi.mock("@/lib/excel/catalogTemplate", () => ({ downloadCatalogTemplate: vi.fn(async () => {}) }));
vi.mock("@/lib/excel/catalogV2Read", async (original) => {
  const real = await original<typeof import("@/lib/excel/catalogV2Read")>();
  return {
    ...real,
    readCatalogV2File: vi.fn(async () => read.grid),
    downloadRefusedCsv: vi.fn((_grid: unknown, lines: number[]) => { read.refusedCsv.push(lines); }),
  };
});

const HEADER = ["name", "category", "brand", "barcode", "sizes", "colours", "fits", "warranty", "warranty_months"];
const ROWS = [
  ["Sunco 0L Bulb", "Bulbs", "Sunco", "6001234567890", "0L", "white", "Toyota > Hiace", "12", "12"],
  ["Philips 5W Bulb", "Bulbs", "Tupeuke", "", "", "", "", "", ""],
  ["No name at all", "", "", "", "", "", "", "", ""],
  ["Philips 5W Bulb", "Bulbs", "Tupeuke", "", "", "", "", "", ""],
];

const budget = { cap: 150, left: 148, uncapped: false, resetsInSeconds: 0 };

const line = (over: Partial<SheetLine> & { line: number; status: string }): SheetLine => ({
  name: "", problems: [], warnings: [], asks: [], ...over,
});

/** A preview body in the shape :mod:`api.v1.views.catalog_sheet` answers with. */
function previewBody(over: Record<string, unknown> = {}) {
  const lines = [
    line({ line: 2, status: "ok", name: ROWS[0][0] }),
    line({
      line: 3, status: "waiting", name: ROWS[1][0],
      problems: [{ key: "brand_unfiled", en: 'no filed maker named "Tupeuke"',
        detail: 'no filed maker named "Tupeuke"', params: { detail: "Tupeuke" } }],
      asks: [{ kind: "brand", value: "Tupeuke", foldedKey: "brand|tupeuke",
        door: "Ask a catalogue lead to file the maker" }],
    }),
    line({
      line: 4, status: "refused", name: ROWS[2][0],
      problems: [{ key: "blank_category", en: "the shelf word is blank",
        detail: "the shelf word is blank", params: {} }],
    }),
    line({ line: 5, status: "repeat", name: ROWS[3][0], firstLine: 3 }),
  ];
  return {
    section: "auto",
    counts: { ok: 1, waiting: 1, refused: 1, repeat: 1 },
    budget,
    lines,
    askCandidates: [{
      kind: "brand", value: "Tupeuke", foldedKey: "brand|tupeuke", lines: [3, 5],
      door: "Ask a catalogue lead to file the maker", tickDefault: true,
      alreadyOpen: false, refusedNote: "", sendable: true,
    }],
    columns: { columns: {}, missing: [], duplicated: [], unknown: [], attrUnsupported: [] },
    fieldKeys: ["name", "category", "brand"],
    blockedByBudget: 0,
    ...over,
  };
}

const submitBody = (over: Record<string, unknown> = {}) => ({
  section: "auto",
  counts: { filed: 2, filedByHand: 2, filedFromPhoto: 0, asksWritten: 1, alreadyFiled: 0,
    waitingOnLead: 1, refused: 1, duplicateInSheet: 1 },
  budget,
  lines: [
    line({ line: 2, status: "filed", name: ROWS[0][0], pk: "MP-1" }),
    line({ line: 3, status: "filed", name: ROWS[1][0], pk: "MP-2" }),
    line({ line: 4, status: "refused", name: ROWS[2][0],
      problems: [{ key: "blank_category", en: "the shelf word is blank",
        detail: "the shelf word is blank", params: {} }] }),
    line({ line: 5, status: "repeat", name: ROWS[3][0], firstLine: 3 }),
  ],
  ignoredAsks: [],
  payout: { owed: 0, hand: 2, photo: 0, note: "a sheet is not credit-eligible piecework" },
  ...over,
});

/** Opens the desk and drops a file on it. `answer` is a preview body, or the whole server handler. */
async function openWith(answer?: Record<string, unknown> | ((path: string) => unknown)) {
  http.post.mockImplementation(async (path: string) => {
    if (typeof answer === "function") return answer(path);
    if (path.endsWith("/submit/")) return submitBody();
    return answer ?? previewBody();
  });
  const rendered = render(<CatalogSheetUpload />);
  fireEvent.click(screen.getByRole("button", { name: view.lang === "sw" ? "Pakia Faili" : "Sheet Upload" }));
  await waitFor(() => expect(screen.getByText("Auto Parts")).toBeInTheDocument());
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], "katalogu.csv", { type: "text/csv" })] } });
  return rendered;
}

beforeEach(() => {
  vi.clearAllMocks();
  view.lang = "sw";
  read.grid = { tab: "Bidhaa", headers: HEADER, rows: ROWS };
  read.refusedCsv = [];
  http.get.mockImplementation(async () => ({ makers: [], fits: [] }));
});

describe("the sheet upload desk", () => {
  it("shows the judge's answer before anything is filed, and files nothing on its own", async () => {
    await openWith();
    expect(await screen.findByText(/kinachohitajika kwenye faili/i)).toBeInTheDocument();

    expect(http.post.mock.calls.map((call) => call[0])).toEqual(["/api/v1/catalog/sheet/preview/"]);
    expect(screen.getByText("zimekataliwa")).toBeInTheDocument();
    expect(screen.getByText(/neno la rafu \(kundi\) halijaandikwa/i)).toBeInTheDocument();
  });

  it("sends the preview the file's own grid and the vertical the desk picked", async () => {
    await openWith();
    await waitFor(() => expect(http.post).toHaveBeenCalled());

    const [path, body] = http.post.mock.calls[0];
    expect(path).toBe("/api/v1/catalog/sheet/preview/");
    expect(body).toEqual({ section: "auto", headers: HEADER, rows: ROWS });
  });

  it("starts every ask unticked, whatever the server suggested", async () => {
    await openWith();
    const tick = await screen.findByRole("checkbox", { name: /Tupeuke/i });
    expect(tick).not.toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: /Hifadhi safu 2/ }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2));
    expect(http.post.mock.calls[1][1].asks).toBeUndefined();
  });

  it("sends only what the desk ticked, and the declaration it made", async () => {
    await openWith();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Tupeuke/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Orodha hii imeandikwa kutoka picha/i }));

    fireEvent.click(screen.getByRole("button", { name: /Hifadhi safu 2/ }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2));

    const [path, body] = http.post.mock.calls[1];
    expect(path).toBe("/api/v1/catalog/sheet/submit/");
    expect(body).toMatchObject({ section: "auto", asks: [{ kind: "brand", value: "Tupeuke" }],
      filedViaAi: true });
  });

  it("files a sheet once, however many times the button is pressed", async () => {
    let release: (() => void) | null = null;
    await openWith((path) => {
      if (path.endsWith("/preview/")) return previewBody();
      return new Promise((resolve) => { release = () => resolve(submitBody()); });
    });
    const button = await screen.findByRole("button", { name: /Hifadhi safu 2/ });

    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(http.post.mock.calls.filter((call) => call[0].endsWith("/submit/"))).toHaveLength(1);
    expect(button).toBeDisabled();

    release?.();
    expect(await screen.findByText(/za kuandikwa/i)).toBeInTheDocument();
  });

  it("counts the answer apart, so a filed row and a row left waiting are not one number", async () => {
    await openWith();
    fireEvent.click(await screen.findByRole("button", { name: /Hifadhi safu 2/ }));

    expect(await screen.findByText(/zakisubiri kiongozi/i)).toBeInTheDocument();
    expect(screen.getByText(/tayari ziko kataloguni/i)).toBeInTheDocument();
    // The refused line is still on the screen after the filing, with its reason in the desk's language.
    expect(screen.getByText(/neno la rafu \(kundi\) halijaandikwa/i)).toBeInTheDocument();
  });

  it("hands the refused lines back under the header the file came in with", async () => {
    await openWith();
    await screen.findByText(/kinachohitajika kwenye faili/i);

    fireEvent.click(screen.getByRole("button", { name: /Toa safu zilizokataliwa/i }));
    expect(read.refusedCsv).toEqual([[4]]);

    const [header] = refusedLinesCsv(read.grid, [4]).split("\n");
    expect(header).toBe(HEADER.join(","));
  });

  it("refuses to send a sheet with nothing filable in it", async () => {
    await openWith(previewBody({
      counts: { ok: 0, waiting: 0, refused: 2, repeat: 0 },
      lines: [line({ line: 2, status: "refused", name: "x" }), line({ line: 3, status: "refused", name: "y" })],
      askCandidates: [],
    }));
    const button = await screen.findByRole("button", { name: /Hifadhi safu/ });
    expect(button).toBeDisabled();
    expect(screen.getByText(/hakuna safu inayopita bado/i)).toBeInTheDocument();
  });

  it("shows a whole-file refusal in the server's own words instead of a row verdict", async () => {
    await openWith((path) => {
      if (path.endsWith("/preview/")) {
        throw new ApiError("Bad Request", { status: 400,
          data: { file: ["only 500 lines come in one sheet"], code: ["sheet_format"] } });
      }
      return submitBody();
    });
    expect(await screen.findByText(/only 500 lines come in one sheet/i)).toBeInTheDocument();
    expect(screen.queryByText(/kinachohitajika kwenye faili/i)).not.toBeInTheDocument();
  });

  it("renders every reason the server can answer with, as a sentence in the desk's language", async () => {
    const lines = SHEET_REASON_KEYS.map((key, index) => line({
      line: index + 2, status: "refused", name: `item ${index}`,
      problems: [{
        key,
        en: `english for ${key}`,
        detail: `english for ${key}`,
        params: { detail: "Sunco", detail2: "Vehicles", detail3: "18" },
      }],
    }));
    const body = previewBody({
      counts: { ok: 0, waiting: 0, refused: lines.length, repeat: 0 },
      lines, askCandidates: [],
    });
    await openWith(body);
    await screen.findByText(/item 0/);

    for (const key of SHEET_REASON_KEYS) {
      const reason = { key, en: `english for ${key}`, detail: `english for ${key}`,
        params: { detail: "Sunco", detail2: "Vehicles", detail3: "18" } };
      const text = sheetReasonText(reason, "sw");
      expect(text, key).not.toBe(reason.en);
      expect(text, key).not.toMatch(/[{}]/);
      expect(screen.getAllByText(text).length, key).toBeGreaterThan(0);
    }
  });

  it("reads a key this desk has never seen as the server's English, not as a blank or a code", async () => {
    const future = line({
      line: 2, status: "refused", name: "a row",
      problems: [{ key: "engine_size_unknown", en: "the engine size is not filed",
        detail: "the engine size is not filed", params: {} }],
    });
    await openWith(previewBody({
      counts: { ok: 0, waiting: 0, refused: 1, repeat: 0 }, lines: [future], askCandidates: [],
    }));

    expect(await screen.findByText("the engine size is not filed")).toBeInTheDocument();
    expect(screen.queryByText("engine_size_unknown")).not.toBeInTheDocument();
  });

  it("keeps the desk's Swahili honest: every key in the table has a sentence and no sentence is orphaned", () => {
    const keys = Object.keys(SHEET_REASON_SW);
    expect(keys.sort()).toEqual([...SHEET_REASON_KEYS].sort());
    for (const key of SHEET_REASON_KEYS) {
      expect(SHEET_REASON_SW[key].length, key).toBeGreaterThan(3);
    }
  });
});
