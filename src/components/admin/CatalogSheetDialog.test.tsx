import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CatalogSheetDialog } from "./CatalogSheetDialog";
import type { CatalogWord } from "@/lib/api/domains/catalogCurator";

/**
 * The desk's promise in one line: a typist can look at a 40-row sheet and know what will be filed
 * before anything is filed.
 *
 * So these tests aim at the three ways that promise could rot quietly. Counts that disagree with the
 * reasons beneath them send a typist hunting through Excel for a row the screen says is fine. A
 * duplicate answered from the phone's own guess instead of the catalogue read would say "ready"
 * here and be refused on the way in — the failure the clash sweep exists to prevent, so the sweep is
 * tested through the real read. And a screen that filed while it judged would put unreviewed
 * products in front of every shop, which is why "nothing was sent" is asserted rather than assumed.
 */

const words = [
  { id: "w1", name: "Bottled Water", nameSw: "Maji", rows: 11 },
  { id: "w2", name: "Cooking Oil", nameSw: "Mafuta", rows: 4 },
] as unknown as CatalogWord[];

const HEAD = "name,category,brand,barcode,sizes,colours,warranty,image_url,requires_imei,section\n";

const COPY: Record<string, string> = {
  "admin.catalogSheetColumns": "Columns in the sheet",
  "admin.catalogSheetTabUpload": "Upload",
  "admin.catalogSheetDownload": "Download the sheet for",
  "admin.catalogSheetNoWords": "This section has no categories yet — a lead adds those first.",
  "admin.catalogSheetReady": "ready",
  "admin.catalogSheetRefused": "refused",
  "admin.catalogSheetRepeat": "duplicates",
  "admin.catalogSheetWhy": "Why they were refused",
  "admin.catalogSheetLine": "Line",
  "admin.catalogSheetSend": "Send as pending",
  "admin.catalogSheetProblems": "Download the refused lines",
  "admin.catalogSheetUnknownCols": "Columns the catalogue has no place for",
  "admin.catalogSheetErrName": "no product name",
  "admin.catalogSheetErrCategoryUnknown": "not an approved category in this section",
  "admin.catalogSheetErrInCatalog": "already filed in the catalogue",
};

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({ t: (key: string) => (COPY[key] ?? key) as never, lang: "en" }),
}));

const sheet = vi.hoisted(() => ({ built: [] as unknown[], problems: 0 }));

vi.mock("@/lib/excel/catalogWorkbook", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/excel/catalogWorkbook")>();
  return {
    ...real,
    downloadCatalogSheet: vi.fn(async (input: unknown) => { sheet.built.push(input); }),
    downloadProblemsCsv: vi.fn(() => { sheet.problems += 1; }),
  };
});

const clash = vi.hoisted(() => ({ filed: [] as string[], calls: 0, hold: false, gate: [] as (() => void)[] }));

vi.mock("@/lib/api/domains/catalogCurator", () => ({
  fetchCatalogClash: vi.fn(async ({ name }: { name: string }) => {
    clash.calls += 1;
    if (clash.hold) await new Promise<void>((resolve) => { clash.gate.push(resolve); });
    if (clash.filed.includes(name)) {
      return { name: { rowName: `${name} (already filed)` }, barcode: null };
    }
    return { name: null, barcode: null };
  }),
}));

function openUpload() {
  fireEvent.click(screen.getByRole("button", { name: "Upload" }));
}

async function pickFile(body: string) {
  // Radix mounts the dialog in a portal, so the input lives outside the render container.
  const input = document.querySelector("input[type=file]") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File([body], "sheet.csv", { type: "text/csv" })] } });
}

/** The number inside a count box, read from its label rather than by matching loose digits. */
function countFor(label: string): string | undefined {
  return screen.getByText(label).closest("div")?.querySelector("p")?.textContent;
}

beforeEach(() => {
  sheet.built = [];
  sheet.problems = 0;
  clash.filed = [];
  clash.calls = 0;
  clash.hold = false;
  clash.gate = [];
});

function renderDialog(list: CatalogWord[] = words) {
  return render(
    <CatalogSheetDialog open onClose={vi.fn()} sectionKey="food" sectionLabel="Chakula" words={list} />,
  );
}

describe("CatalogSheetDialog — download", () => {
  it("hands over a sheet built from the categories this vertical actually holds", async () => {
    renderDialog();
    expect(screen.getByText("Columns in the sheet")).toBeInTheDocument();
    expect(screen.getByText("category")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Download the sheet for/ }));

    await waitFor(() => expect(sheet.built.length).toBe(1));
    expect(sheet.built[0]).toMatchObject({ sectionKey: "food", sectionLabel: "Chakula", words });
  });

  it("will not offer a download for a vertical with no approved categories", () => {
    renderDialog([]);
    expect(screen.getByRole("button", { name: /Download the sheet for/ })).toBeDisabled();
    expect(screen.getByText(/a lead adds those first/)).toBeInTheDocument();
  });
});

describe("CatalogSheetDialog — upload", () => {
  it("counts the lines and names the row each refusal belongs to", async () => {
    renderDialog();
    openUpload();
    await pickFile(HEAD
      + "Maji Viczi,Bottled Water,Viczi,,,,,,,food\n"
      + ",Bottled Water,,,,,,,,food\n"
      + "Unga,Kitu,,,,,,,food\n");

    await waitFor(() => expect(screen.getByText("Why they were refused")).toBeInTheDocument());
    expect(countFor("ready")).toBe("1");
    expect(countFor("refused")).toBe("2");
    expect(countFor("duplicates")).toBe("0");
    expect(screen.getByText(/no product name/)).toBeInTheDocument();
    expect(screen.getByText(/not an approved category/)).toBeInTheDocument();
    expect(screen.getByText("Line 3")).toBeInTheDocument();
    expect(screen.getByText("Line 4")).toBeInTheDocument();
  });

  it("moves a line the catalogue already holds into duplicates, from the server's own answer", async () => {
    clash.filed = ["Maji Viczi"];
    renderDialog();
    openUpload();
    await pickFile(HEAD
      + "Maji Viczi,Bottled Water,Viczi,,,,,,,food\n"
      + "Maji Kilimanjaro,Bottled Water,Kilimanjaro,,,,,,,food\n");

    await waitFor(() => expect(screen.getByText(/already filed in the catalogue/)).toBeInTheDocument());
    expect(countFor("duplicates")).toBe("1");
    expect(countFor("ready")).toBe("1");
    expect(screen.getByText("Line 2")).toBeInTheDocument();
    // Every line that passed locally is asked, because the phone cannot answer this one alone.
    expect(clash.calls).toBe(2);
  });

  it("refuses the whole sheet over a column the catalogue has no place for", async () => {
    renderDialog();
    openUpload();
    await pickFile("name,category,price\nMaji,Bottled Water,500\n");

    const label = await screen.findByText(/Columns the catalogue has no place for/);
    expect(label.parentElement?.textContent).toContain("price");
    expect(screen.queryByText("Why they were refused")).toBeNull();
    expect(clash.calls).toBe(0);
  });

  it("sends nothing, whatever the sheet looks like", async () => {
    renderDialog();
    openUpload();
    await pickFile(`${HEAD}Maji Viczi,Bottled Water,Viczi,,,,,,,food\n`);

    const send = await screen.findByRole("button", { name: /Send as pending/ });
    expect(send).toBeDisabled();
    expect(send.textContent).toBe("Send as pending 1");
    expect(sheet.problems).toBe(0);
  });

  it("will not call a line ready while the catalogue is still answering", async () => {
    clash.hold = true;
    renderDialog();
    openUpload();
    await pickFile(HEAD
      + "Maji Viczi,Bottled Water,Viczi,,,,,,,food\n"
      + "Maji Kilimanjaro,Bottled Water,Kilimanjaro,,,,,,,food\n");

    await waitFor(() => expect(countFor("ready")).toBe("…"));
    expect(screen.getByText("Send as pending …")).toBeInTheDocument();

    clash.gate.forEach((resolve) => resolve());
    await waitFor(() => expect(countFor("ready")).toBe("2"));
  });

  it("offers the refused lines as a file the typist can fix", async () => {
    renderDialog();
    openUpload();
    await pickFile(`${HEAD},Bottled Water,,,,,,,,food\n`);

    fireEvent.click(await screen.findByRole("button", { name: /Download the refused lines/ }));
    await waitFor(() => expect(sheet.problems).toBe(1));
  });
});
