/**
 * The v2 template builder, judged as a file: the header a vertical gets, the rules that sit on it, and the
 * words that travel inside it.
 *
 * The vocabulary fixtures are the payloads the shelf-word endpoint serves today — one entry per shelf word,
 * each carrying the detail list that applies to it. They are written out rather than imported from a table
 * in this app on purpose: the module under test must not know what a vehicle or a phone asks about itself,
 * so the test can hand it a vertical nobody has heard of and the sheet must still come out right.
 */
import { describe, expect, it, vi } from "vitest";
import type { CatalogField, CatalogFitment, CatalogMaker, CatalogWord } from "@/lib/api/domains/catalogCurator";
import {
  CATALOG_V2_ATTR_CAP,
  CATALOG_V2_DATA_ROWS,
  CATALOG_V2_PROMPT_LINES,
  CATALOG_V2_UNIVERSAL,
  buildCatalogTemplateWorkbook,
  catalogV2HeaderProblem,
  catalogV2Headers,
  catalogV2Plan,
  downloadCatalogTemplate,
  isCatalogV2Header,
  type CatalogTemplateSheet,
  type CatalogTemplateWorkbook,
} from "./catalogTemplate";

/** `key:type:req:u=litre:o=4 GB,8 GB` — a served field, short enough to read a whole vertical at a glance. */
function field(spec: string): CatalogField {
  const [key, type = "text", ...flags] = spec.split(":");
  const out: CatalogField = { key, sw: key, en: key, required: false, type: type as CatalogField["type"] };
  for (const flag of flags) {
    if (flag === "req") out.required = true;
    else if (flag.startsWith("u=")) out.unit = flag.slice(2);
    else if (flag.startsWith("o=")) out.options = flag.slice(2).split(",");
  }
  return out;
}

function word(name: string, ownFields: boolean, specs: string[]): CatalogWord {
  return {
    id: name, name, nameSw: name, label: name, rows: 3, pending: 1,
    fields: specs.map(field), ownFields, tracksSerials: false,
  };
}

const VOCAB: Record<string, CatalogWord[]> = {
  agriculture: [word("Default Agriculture", false,
    ["pack_size", "active_ingredient", "target", "dosage"])],
  beauty: [word("Default Beauty", false,
    ["shade", "volume:measure:u=ml", "skin_type", "hair_type", "expiry:date"])],
  construction: [word("Default Construction", false,
    ["size", "material", "strength", "coverage"])],
  digital: [word("Default Digital", false,
    ["validity", "region", "platform", "accounts"])],
  education: [word("Default Education", false,
    ["subject", "level", "pack_size", "material"])],
  electronics: [
    word("Audio", true, ["type", "connectivity", "battery_life", "power"]),
    word("Cameras & Photography", true, ["megapixels", "storage_media", "battery_life"]),
    word("Chargers & Cables", true, ["output", "ports:number",
      "connector:choice:o=USB-C,USB-A,Micro-USB,Lightning", "cable_length:measure:u=metre",
      "fast_charge:yesno"]),
    word("Feature Phones", true, ["battery", "network:choice:o=2G,3G,4G,5G", "sim_slots:number", "screen"]),
    word("Flash Drives", true, ["capacity:req", "interface"]),
    word("Laptop Accessories", true, ["compatibility", "power"]),
    word("Laptops", true, ["processor:req", "ram:choice:req:o=4 GB,8 GB,12 GB,16 GB,32 GB",
      "storage:choice:o=128 GB SSD,256 GB SSD,512 GB SSD,1 TB SSD", "screen", "graphics"]),
    word("Memory Cards", true, ["capacity:req", "speed_class", "card_type"]),
    word("Networking", true, ["ports", "speed", "coverage"]),
    word("Phone Cases", true, ["compatibility:req", "material", "colour"]),
    word("Power Banks", true, ["capacity:req", "output_ports:number", "fast_charge:yesno"]),
    word("Screen Protectors", true, ["compatibility:req", "material", "pack_count"]),
    word("Smartphones", true, ["storage:choice:req:o=32 GB,64 GB,128 GB,256 GB,512 GB,1 TB",
      "ram:choice:req:o=2 GB,3 GB,4 GB,6 GB,8 GB,12 GB,16 GB", "screen", "battery", "camera",
      "network:choice:o=2G,3G,4G,5G", "condition:choice:o=Mpya,Mitumba,Refurbished"]),
    word("Smartwatches", true, ["battery_life", "screen", "water_resistance", "compatibility"]),
    word("Tablets", true, ["storage:req", "ram", "screen", "battery", "connectivity"]),
    word("Televisions", true, ["screen_size:req", "resolution:req", "smart_tv", "ports"]),
    word("Default Electronics", false, ["model", "capacity", "power", "connectivity", "colour"]),
  ],
  fashion: [
    word("Children Clothing", true, ["size:text:req", "colour",
      "condition:choice:o=Mpya,Mitumba,Refurbished", "material", "age_range"]),
    word("Men Clothing", true, ["size:text:req", "colour",
      "condition:choice:o=Mpya,Mitumba,Refurbished", "material", "fits"]),
    word("Shoes", true, ["size:text:req", "colour",
      "condition:choice:o=Mpya,Mitumba,Refurbished", "material", "fits"]),
    word("Undergarments", true, ["size:text:req", "pack_count:number", "colour", "material"]),
    word("Women Clothing", true, ["size:text:req", "colour",
      "condition:choice:o=Mpya,Mitumba,Refurbished", "material", "fits"]),
    word("Default Fashion", false, ["size:text:req", "colour",
      "condition:choice:o=Mpya,Mitumba,Refurbished", "material", "fits"]),
  ],
  food: [
    word("Beverages", true, ["volume:measure:u=litre:req", "pack_count:number", "flavour"]),
    word("Bread & Cakes", true, ["pack_count:number", "weight:measure:u=g", "shelf_life"]),
    word("Cooking Oil", true, ["volume:measure:u=litre:req", "pack_type", "shelf_life"]),
    word("Dairy", true, ["volume:measure:u=litre:req", "fat_content", "shelf_life"]),
    word("Fresh Food", true, ["unit:unit:req", "weight:measure:u=kg", "origin", "shelf_life"]),
    word("Meat & Fish", true, ["weight:measure:u=kg:req", "cut", "storage"]),
    word("Packaged Food", true, ["weight:measure:u=kg:req", "pack_count:number", "shelf_life", "flavour"]),
    word("Restaurants & Takeaway", true, ["servings:number", "portion_size"]),
    word("Snacks", true, ["weight:measure:u=g", "pack_count:number", "flavour"]),
    word("Spices", true, ["weight:measure:u=g:req", "pack_type", "heat_level"]),
    word("Sugar & Salt", true, ["weight:measure:u=kg:req", "pack_type"]),
    word("Water & Soft Drinks", true, ["volume:measure:u=litre:req", "pack_count:number"]),
    word("Default Food", false, ["pack_size", "weight:measure:u=kg", "unit:unit", "shelf_life", "flavour"]),
  ],
  health: [word("Default Health", false, ["strength:req", "pack_size", "form", "prescription"])],
  home: [word("Default Home", false, ["size", "material", "colour", "power"])],
  services: [word("Default Services", false, ["duration", "coverage", "turnaround"])],
  sports: [word("Default Sports", false, ["size", "material", "weight"])],
  vehicles: [word("Default Vehicles", false, ["fitment:req", "part_number", "material", "size"])],
};

const MAKERS: CatalogMaker[] = [
  { id: "1", name: "Tupeuke", rows: 4 } as CatalogMaker,
  { id: "2", name: "Bajaj", rows: 30 } as CatalogMaker,
];

const FITS: CatalogFitment[] = [
  { id: "1", name: "BM150", targetType: "model", parentId: "2", fullPath: "Bajaj > Boxer > BM150",
    note: "", verified: false },
  { id: "2", name: "Boxer", targetType: "model", parentId: "3", fullPath: "Bajaj > Boxer",
    note: "", verified: true },
  { id: "3", name: "Hiace", targetType: "model", parentId: null, fullPath: "Toyota > Hiace",
    note: "", verified: false },
];

const headersOf = (section: string) => catalogV2Headers(section, VOCAB[section]);

/** Addressed by tab name, because the reference tabs come and go with the vocabulary they carry. */
function tab(workbook: CatalogTemplateWorkbook, name: string): CatalogTemplateSheet {
  const found = workbook.worksheets.find((sheet) => sheet.name === name);
  if (!found) throw new Error(`no ${name} tab in ${workbook.worksheets.map((s) => s.name).join(", ")}`);
  return found;
}

/** One column of a tab, read down to the first cell nobody wrote in. */
function columnOf(sheet: CatalogTemplateSheet, letter: string, depth = 120): string[] {
  const out: string[] = [];
  for (let row = 1; row <= depth; row += 1) {
    const value = sheet.getCell(`${letter}${row}`).value;
    if (value === null || value === undefined) break;
    out.push(String(value));
  }
  return out;
}

function tableOf(sheet: CatalogTemplateSheet, rows = 120): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (let row = 1; row <= rows; row += 1) {
    const cells = ["A", "B", "C", "D"].map((letter) => String(sheet.getCell(`${letter}${row}`).value ?? ""));
    if (cells[0]) out.set(cells[0], cells);
  }
  return out;
}

describe("catalogV2Plan", () => {
  it("opens every vertical's sheet with the same nine columns, in the same order", () => {
    for (const section of Object.keys(VOCAB)) {
      expect(headersOf(section).slice(0, CATALOG_V2_UNIVERSAL.length)).toEqual([...CATALOG_V2_UNIVERSAL]);
    }
  });

  it("asks a vehicle for two details, so its sheet is eleven columns wide", () => {
    const plan = catalogV2Plan("vehicles", VOCAB.vehicles);
    expect(plan.columns.map((column) => column.header)).toEqual([
      ...CATALOG_V2_UNIVERSAL, "attr_material", "attr_part_number",
    ]);
    expect(plan.folded).toEqual([{ key: "fitment", into: "fits" }, { key: "size", into: "sizes" }]);
  });

  it("holds all of electronics' own details at the cap: 41 columns, nothing cut", () => {
    const plan = catalogV2Plan("electronics", VOCAB.electronics);
    expect(plan.columns).toHaveLength(CATALOG_V2_UNIVERSAL.length + CATALOG_V2_ATTR_CAP);
    expect(plan.attrKeys).toHaveLength(CATALOG_V2_ATTR_CAP);
    expect(plan.cut).toEqual([]);
  });

  it("counts every vertical's columns against the served vocabulary", () => {
    const widths = Object.fromEntries(Object.keys(VOCAB).map((section) =>
      [section, catalogV2Plan(section, VOCAB[section]).columns.length]));
    expect(widths).toEqual({
      agriculture: 12, beauty: 13, construction: 12, digital: 13, education: 12, electronics: 41,
      fashion: 13, food: 21, health: 12, home: 11, services: 12, sports: 10, vehicles: 11,
    });
  });

  it("folds the quantity a customer holds into the size chips, once", () => {
    const food = catalogV2Plan("food", VOCAB.food);
    expect(food.attrKeys).not.toContain("attr_volume");
    expect(food.attrKeys).not.toContain("attr_weight");
    expect(food.attrKeys).not.toContain("attr_pack_size");
    // There `storage` means fresh or frozen, so it stays a question of its own.
    expect(food.attrKeys).toContain("attr_storage");

    const electronics = catalogV2Plan("electronics", VOCAB.electronics);
    // A handset's storage is the variant a shop stocks, so electronics folds that same key away.
    expect(electronics.attrKeys).not.toContain("attr_storage");
    expect(electronics.attrKeys).not.toContain("attr_capacity");
    expect(electronics.attrKeys).not.toContain("attr_screen_size");
    expect(electronics.attrKeys).not.toContain("attr_compatibility");
    expect(electronics.folded.map((entry) => entry.key))
      .toEqual(["capacity", "colour", "compatibility", "screen_size", "storage"]);
  });

  it("leaves none of the v1 columns in any vertical's header", () => {
    for (const section of Object.keys(VOCAB)) {
      const headers = headersOf(section);
      for (const retired of ["image_url", "requires_imei", "section", "attr_other", "price", "quantity"]) {
        expect(headers, `${section} carries ${retired}`).not.toContain(retired);
      }
    }
  });

  it("builds its columns from the served list, not a table copied into this app", () => {
    expect(headersOf("electronics")).not.toContain("attr_widget_type");
    const novel = [word("Phones", true, ["storage:choice:req:o=64 GB,128 GB", "widget_type", "ram"])];
    expect(catalogV2Headers("phones", novel)).toContain("attr_widget_type");

    const renamed = [word("Smartphones", true, ["internal_storage", "ram"])];
    const headers = catalogV2Headers("electronics", renamed);
    expect(headers).toContain("attr_internal_storage");
    expect(headers).not.toContain("attr_storage");
  });

  it("costs a cap the questions one shelf asks, never a required or a default one", () => {
    const many = [
      word("Configured Shelf", true,
        ["must_answer", "also_must", ...Array.from({ length: 33 }, (_, index) => `tail_${index}`)]),
      word("Plain Shelf", false, ["must_answer", "also_must", "default_three", "vertical", "shape"]),
    ];
    const plan = catalogV2Plan("gadgets", many);
    expect(plan.attrKeys).toHaveLength(CATALOG_V2_ATTR_CAP);
    expect(plan.cut).toHaveLength(6);
    expect(plan.cut.every((key) => key.startsWith("tail_"))).toBe(true);
    for (const kept of ["attr_must_answer", "attr_also_must", "attr_default_three"]) {
      expect(plan.attrKeys, `${kept} was cut`).toContain(kept);
    }
    const universal = CATALOG_V2_UNIVERSAL.length;
    expect(plan.columns.slice(universal, universal + 2).map((column) => column.header))
      .toEqual(["attr_also_must", "attr_must_answer"]);
  });

  it("gives the same header the same stamp, and a new stamp when a lead renames a detail", () => {
    expect(catalogV2Plan("food", VOCAB.food).vocabularyHash)
      .toEqual(catalogV2Plan("food", VOCAB.food).vocabularyHash);
    const renamed = VOCAB.food.map((entry) => (entry.name !== "Spices" ? entry
      : word("Spices", true, ["weight:measure:u=g:req", "pack_type", "heat_unit"])));
    expect(catalogV2Plan("food", renamed).vocabularyHash)
      .not.toEqual(catalogV2Plan("food", VOCAB.food).vocabularyHash);
  });
});

describe("isCatalogV2Header", () => {
  const v2 = headersOf("vehicles");

  it("accepts the header its own builder wrote", () => {
    expect(isCatalogV2Header(v2)).toBe(true);
  });

  it("maps a sheet by column name, so an AI that reordered it is still this sheet", () => {
    const shuffled = [
      "Warranty Months", "attr part number", "name", "ATTR_MATERIAL", "fits", "sizes",
      "category", "Brand", "barcode", "warranty", "Colours",
    ];
    expect(shuffled).toHaveLength(headersOf("vehicles").length);
    expect(catalogV2HeaderProblem(shuffled)).toEqual({ missing: [], duplicated: [], unknown: [] });
    expect(isCatalogV2Header(shuffled)).toBe(true);
  });

  it("refuses a sheet that does not ask for a universal column, naming the one", () => {
    expect(catalogV2HeaderProblem(v2.filter((header) => header !== "fits")))
      .toMatchObject({ missing: ["fits"], unknown: [] });
    expect(catalogV2HeaderProblem([]).missing).toEqual([...CATALOG_V2_UNIVERSAL]);
  });

  it("refuses a column typed twice, which is a typist's inserted copy", () => {
    expect(catalogV2HeaderProblem([...v2, "Sizes"])).toMatchObject({ duplicated: ["Sizes"], missing: [] });
  });

  it("refuses a column the catalogue has no place for, naming each", () => {
    expect(catalogV2HeaderProblem([...v2, "price", "Qty"])).toMatchObject({
      missing: [], duplicated: [], unknown: ["price", "Qty"],
    });
  });

  it("refuses the v1 sheet for exactly the three columns v2 dropped", () => {
    const v1 = [...CATALOG_V2_UNIVERSAL, "image_url", "requires_imei", "section"];
    expect(catalogV2HeaderProblem(v1)).toEqual({
      missing: [], duplicated: [], unknown: ["image_url", "requires_imei", "section"],
    });
  });

  it("accepts an attr column this vertical has never filed, because the server decides that one", () => {
    expect(isCatalogV2Header([...v2, "attr_widget_type"])).toBe(true);
  });

  it("ignores the empty cells a spreadsheet always reports past its last column", () => {
    expect(isCatalogV2Header(["", ...v2, "", "  "])).toBe(true);
  });
});

describe("buildCatalogTemplateWorkbook", () => {
  const build = (over: Record<string, unknown> = {}) => buildCatalogTemplateWorkbook({
    sectionKey: "vehicles", sectionLabel: "Vehicle Parts", words: VOCAB.vehicles, ...over,
  });

  it("hands the typist the rows tab, the vocabularies, the instructions and a hint tab", async () => {
    const names = (workbook: { worksheets: Array<{ name: string }> }) =>
      workbook.worksheets.map((sheet) => sheet.name);
    expect(names(await build({ makers: MAKERS, fits: FITS })))
      .toEqual(["Bidhaa", "Makundi", "Chapa", "Inalingana", "Maelekezo", "template_info"]);
    expect(names(await build())).toEqual(["Bidhaa", "Makundi", "Maelekezo", "template_info"]);
  });

  it("writes the header, freezes it, and pre-fills no product nobody deleted", async () => {
    const sheet = tab(await build({ makers: MAKERS, fits: FITS }), "Bidhaa");
    expect(sheet.getRow(1).font).toMatchObject({ bold: true });
    expect(sheet.views?.[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(String(sheet.getCell("A1").value)).toBe("name");
    expect(sheet.getCell("A2").value).toBeNull();
    expect(sheet.getCell("K2").value).toBeNull();
  });

  it("offers the filed words in the three controlled columns and rules the months", async () => {
    const sheet = tab(await build({ makers: MAKERS, fits: FITS }), "Bidhaa");
    expect(sheet.getCell("B2").dataValidation)
      .toMatchObject({ type: "list", formulae: ["Makundi!$A$2:$A2"] });
    expect(sheet.getCell("C2").dataValidation)
      .toMatchObject({ type: "list", formulae: ["Chapa!$A$2:$A3"] });
    expect(sheet.getCell("G2").dataValidation)
      .toMatchObject({ type: "list", formulae: ["Inalingana!$C$2:$C4"] });
    expect(sheet.getCell("I2").dataValidation)
      .toMatchObject({ type: "whole", operator: "between", formulae: [0, 1200] });
  });

  it("leaves the free chips, the name, the barcode and the warranty unruled", async () => {
    const sheet = tab(await build({ makers: MAKERS, fits: FITS }), "Bidhaa");
    for (const address of ["A2", "D2", "E2", "F2", "H2", "J2", "K2", "E151", "F151"]) {
      expect(sheet.getCell(address).dataValidation, `${address} is ruled`).toBeUndefined();
    }
  });

  it("rules exactly the day's filing budget and no row past it", async () => {
    const sheet = tab(await build({ makers: MAKERS }), "Bidhaa");
    const last = CATALOG_V2_DATA_ROWS + 1;
    expect(sheet.getCell(`B${last}`).dataValidation).toMatchObject({ type: "list" });
    expect(sheet.getCell(`B${last + 1}`).dataValidation).toBeUndefined();
    expect(sheet.getCell(`I${last}`).dataValidation).toMatchObject({ type: "whole" });
    expect(sheet.getCell(`I${last + 1}`).dataValidation).toBeUndefined();
  });

  it("suggests rather than blocks, so a ; list survives and a typed word comes back with a reason", async () => {
    const sheet = tab(await build({ makers: MAKERS, fits: FITS }), "Bidhaa");
    for (const address of ["B2", "C2", "G2", "I2", `B${CATALOG_V2_DATA_ROWS + 1}`]) {
      expect(sheet.getCell(address).dataValidation, address)
        .toMatchObject({ allowBlank: true, showErrorMessage: false, errorStyle: "warning" });
    }
  });

  it("lists the vocabulary tabs a line is read against, sorted where a typist looks", async () => {
    const workbook = await build({ makers: MAKERS, fits: FITS });
    expect(columnOf(tab(workbook, "Makundi"), "A")).toEqual(["category", "Default Vehicles"]);
    expect(String(tab(workbook, "Makundi").getCell("C2").value)).toBe("3");
    expect(columnOf(tab(workbook, "Chapa"), "A")).toEqual(["chapa", "Tupeuke", "Bajaj"]);
    // The branch column is what a fits cell has to be typed as, so the tab is ordered by it.
    expect(columnOf(tab(workbook, "Inalingana"), "C")).toEqual([
      "tawi zima", "Bajaj > Boxer", "Bajaj > Boxer > BM150", "Toyota > Hiace",
    ]);
  });

  it("carries the paste-able instructions word for word", async () => {
    const guide = tab(await build(), "Maelekezo");
    const lines = columnOf(guide, "A", CATALOG_V2_PROMPT_LINES.length + 1);
    expect(lines[0]).toContain("what to paste to an AI");
    expect(lines.slice(1)).toEqual([...CATALOG_V2_PROMPT_LINES]);
    const text = lines.join("\n");
    for (const rule of [
      "sizes and colours are free chips",
      "the only controlled words on this sheet",
      "never inferred, never completed",
      "A phone, a television, a laptop or a tablet keeps its",
      "Blank beats a guess",
      "A catalogue lead files words; an AI never does",
      "do not go past row 151",
    ]) expect(text, rule).toContain(rule);
  });

  it("explains every column on the sheet, listing the values a choice accepts", async () => {
    const rows = tableOf(tab(await build({ makers: MAKERS, fits: FITS }), "Maelekezo"));
    expect(rows.get("Kolumni")).toEqual(["Kolumni", "What it holds", "Allowed values", "Required?"]);
    for (const header of headersOf("vehicles")) {
      expect(rows.has(header), `${header} is explained`).toBe(true);
      expect(rows.get(header)?.[1], `${header} has no meaning`).toBeTruthy();
    }
    expect(rows.get("name")?.[2]).toBe("free text");
    expect(rows.get("brand")?.[2]).toBe("Chapa tab, or blank");
    expect(rows.get("attr_material")).toEqual(["attr_material", expect.any(String), "free text", ""]);
    expect(rows.get("attr_part_number")?.[3]).toBe("");
  });

  it("says where a folded detail's answer belongs instead of leaving it out", async () => {
    const rows = tableOf(tab(await build(), "Maelekezo"), 90);
    expect(rows.get("attr_fitment")?.[1]).toBe("No column: this answer goes in \u201cfits\u201d.");
    expect(rows.get("attr_size")?.[1]).toBe("No column: this answer goes in \u201csizes\u201d.");
    expect(rows.has("attr_weight")).toBe(false);
  });

  it("names the details a wide vertical could not fit, rather than dropping them quietly", async () => {
    const many = [word("Shelf", true,
      Array.from({ length: CATALOG_V2_ATTR_CAP + 3 }, (_, index) =>
        `detail_${String(index).padStart(2, "0")}`))];
    const workbook = await build({ sectionKey: "gadgets", words: many });
    const rows = tableOf(tab(workbook, "Maelekezo"), 90);
    expect(catalogV2Plan("gadgets", many).cut).toEqual(["detail_32", "detail_33", "detail_34"]);
    expect(rows.get("not on this sheet")?.[1]).toContain("detail_32");
    expect(rows.get("not on this sheet")?.[1]).toContain("32 columns");
    expect(rows.has("attr_detail_34")).toBe(false);
  });

  it("writes its own hint tab, and never relies on it", async () => {
    const pairs = tableOf(tab(await build(), "template_info"), 14);
    expect(pairs.get("sheet")?.[1]).toBe("v2");
    expect(pairs.get("section")?.[1]).toBe("vehicles");
    expect(pairs.get("sectionLabel")?.[1]).toBe("Vehicle Parts");
    expect(pairs.get("dataRows")?.[1]).toBe(String(CATALOG_V2_DATA_ROWS));
    expect(pairs.get("attrColumns")?.[1]).toBe("2");
    expect(pairs.get("vocabulary")?.[1]).toBeTruthy();
    expect(pairs.get("note")?.[1]).toContain("A hint only");
  });

  it("writes a file whose header its own set-based check accepts, however the columns came back", async () => {
    const buffer = await (await build({ makers: MAKERS, fits: FITS })).xlsx.writeBuffer();
    const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
    const reloaded = new ExcelJS.Workbook() as unknown as {
      xlsx: { load(buffer: ArrayBuffer): Promise<unknown> };
      getWorksheet(name: string): { getRow(index: number): { values: unknown[] } };
    };
    await reloaded.xlsx.load(buffer);
    const row = reloaded.getWorksheet("Bidhaa").getRow(1);
    const headers = (row.values as unknown[]).slice(1).map((value) => String(value ?? ""));
    expect(headers).toEqual(headersOf("vehicles"));
    expect(isCatalogV2Header(headers)).toBe(true);
    expect(isCatalogV2Header([...headers.slice(1), headers[0]])).toBe(true);
    expect(isCatalogV2Header((reloaded.getWorksheet("Bidhaa").getRow(2).values as unknown[])
      .map((value) => String(value ?? "")))).toBe(false);
  });
});

describe("downloadCatalogTemplate", () => {
  it("names the file for the vertical and the day, so two downloads are tellable apart", async () => {
    const anchor = { href: "", download: "", click() { clicked.push(this.download); }, remove() {} };
    const clicked: string[] = [];
    const types: string[] = [];
    vi.stubGlobal("URL", {
      createObjectURL: (blob: Blob) => { types.push(blob.type); return "blob:katalogu"; },
      revokeObjectURL: () => {},
    });
    const created = vi.spyOn(document, "createElement").mockReturnValue(anchor as unknown as HTMLElement);
    const appended = vi.spyOn(document.body, "appendChild").mockImplementation((node) => node);

    try {
      await downloadCatalogTemplate({ sectionKey: "vehicles", words: VOCAB.vehicles, makers: MAKERS });
    } finally {
      created.mockRestore();
      appended.mockRestore();
      vi.unstubAllGlobals();
    }
    expect(types[0]).toContain("spreadsheetml");
    expect(clicked).toHaveLength(1);
    expect(clicked[0]).toMatch(/^katalogu-v2-vehicles-\d{4}-\d{2}-\d{2}\.xlsx$/);
  });
});
