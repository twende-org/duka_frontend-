import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The curation bridge is tested where it is easiest to get wrong: the query keys
 * must be snake_case (Django filters on them), the row must survive the
 * camelCase/snake_case split the serializers use, and a rejected write must reach
 * the caller as field errors rather than a single opaque message.
 *
 * `getApiClient` is mocked at the module the domain imports, so every assertion
 * below runs through the real query builder and error normalizer.
 */
const probe = vi.hoisted(() => ({
  requests: [] as { url: string; method: string; body?: string }[],
  respond: { status: 200, body: {} as unknown },
}));

vi.mock("@/lib/api/index", async () => {
  const { createApiClient } = await import("@/lib/api/client");
  return {
    getApiClient: () =>
      createApiClient({
        baseUrl: "http://api.test",
        getAccessToken: async () => "token",
        fetchImpl: (async (input: RequestInfo, init?: RequestInit) => {
          probe.requests.push({
            url: String(input),
            method: init?.method ?? "GET",
            body: typeof init?.body === "string" ? init.body : undefined,
          });
          return new Response(probe.respond.status === 204 ? null : JSON.stringify(probe.respond.body), {
            status: probe.respond.status,
            headers: { "Content-Type": "application/json" },
          });
        }) as typeof fetch,
      }),
  };
});

const {
  addCatalogWord,
  createCatalogRow,
  draftCatalogRows,
  fetchCatalogAsks,
  fetchCatalogClash,
  fetchCatalogCoverage,
  fetchCatalogRows,
  fetchCatalogWords,
  fetchMyCatalogAsks,
  fetchMyPayoutTally,
  fetchPayoutBoard,
  fromApiCatalogRow,
  photoDraftToRowInput,
  resolveCatalogAsks,
  retireCatalogRow,
  updateCatalogWord,
} = await import("./catalogCurator");
// The option parser lives with the picker's reader, so both doors share one shape.
const { variantsOf } = await import("./catalog");
const { ApiError } = await import("../errors");
// Type-only, so it is erased before runtime and cannot bypass the mock above.
type CatalogPhotoDraft = import("./catalogCurator").CatalogPhotoDraft;

describe("catalog curation queries", () => {
  beforeEach(() => {
    probe.requests.length = 0;
    probe.respond = { status: 200, body: { results: [], count: 0 } };
  });

  it("sends the filter names Django actually reads", async () => {
    await fetchCatalogRows({ section: "food", category: "w-1", review: "pending", mine: true, search: "sun", page: 2 });
    const url = new URL(probe.requests[0].url);
    expect(url.pathname).toBe("/api/v1/catalog/master-products/");
    expect(url.searchParams.get("section")).toBe("food");
    // The desk tree's second level: a shelf word id, read by the server's own name match.
    expect(url.searchParams.get("category")).toBe("w-1");
    expect(url.searchParams.get("review_status")).toBe("pending");
    expect(url.searchParams.get("mine")).toBe("1");
    expect(url.searchParams.get("search")).toBe("sun");
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.get("page_size")).toBe("50");
  });

  it("leaves untouched filters out of the query instead of sending blanks", async () => {
    await fetchCatalogRows({ section: "food", category: "" });
    expect(probe.requests[0].url).not.toContain("category");
    expect(probe.requests[0].url).not.toContain("review_status");
    expect(probe.requests[0].url).not.toContain("mine");
    expect(probe.requests[0].url).not.toContain("search=");
  });

  it("reads a DRF page into rows plus the whole-catalogue count", async () => {
    probe.respond = {
      status: 200,
      body: { count: 186, next: "http://api.test/x?page=2", results: [{ id: "p1", name: "Sunco 5L" }] },
    };
    const page = await fetchCatalogRows({});
    expect(page.total).toBe(186);
    expect(page.rows).toHaveLength(1);
  });

  it("files a row with a category word id, never a typed word", async () => {
    await createCatalogRow({ name: "Sunco 5L", brand: "Sunco", category: "word-9", requiresImei: false });
    expect(probe.requests[0].method).toBe("POST");
    expect(JSON.parse(probe.requests[0].body!)).toEqual({
      name: "Sunco 5L",
      brand: "Sunco",
      category: "word-9",
      requiresImei: false,
    });
  });

  it("files a row's sizes on that row, not as rows of their own", async () => {
    await createCatalogRow({
      name: "Ndoo", brand: "Dawid", category: "word-4",
      sizeOptions: [{ value: "20L", barcode: "" }, { value: "30L", barcode: "6001234567899" }],
      colourOptions: [],
    });
    expect(JSON.parse(probe.requests[0].body!)).toMatchObject({
      sizeOptions: [{ value: "20L", barcode: "" }, { value: "30L", barcode: "6001234567899" }],
      colourOptions: [],
    });
  });

  it("surfaces the server's reason against the field that caused it", async () => {
    probe.respond = {
      status: 400,
      body: { category: ["\"Cooking fat\" is not listed for food. A lead adds shelf words."] },
    };
    const error = await createCatalogRow({ name: "X", category: "nope" }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as InstanceType<typeof ApiError>).data).toMatchObject({
      category: [expect.stringContaining("not listed")],
    });
  });

  it("accepts an empty body when a row is switched off", async () => {
    probe.respond = { status: 204, body: null };
    await expect(retireCatalogRow("p 1")).resolves.toBeUndefined();
    expect(probe.requests[0].url).toBe("http://api.test/api/v1/catalog/master-products/p%201/");
    expect(probe.requests[0].method).toBe("DELETE");
  });

  it("adds a word to a section by its key", async () => {
    probe.respond = { status: 201, body: { id: "w1", name: "Oil", nameSw: "Mafuta", rows: 0 } };
    const word = await addCatalogWord({ section: "food", name: "Oil", nameSw: "Mafuta" });
    expect(JSON.parse(probe.requests[0].body!)).toEqual({ section: "food", name: "Oil", nameSw: "Mafuta" });
    expect(word.label).toBe("Mafuta (Oil)");
  });
});

describe("catalog row shape", () => {
  it("keeps the word id for the form and the labels for the table", () => {
    const row = fromApiCatalogRow({
      id: "legacy-1",
      uuid: "server-1",
      name: "Spark 20",
      brand: "tecno",
      categoryId: "w-3",
      categoryName: "Phones",
      categorySw: "Simu",
      niche: "electronics",
      reviewStatus: "pending",
      isActive: false,
      submittedByEmail: "typist@twendeduka.co.tz",
    });
    expect(row.id).toBe("legacy-1");
    expect(row.categoryId).toBe("w-3");
    expect(row.categorySw).toBe("Simu");
    expect(row.sectionKey).toBe("electronics");
    expect(row.isActive).toBe(false);
  });

  it("treats an unrecognised review state as pending, never as live", () => {
    expect(fromApiCatalogRow({ reviewStatus: "under_review", isActive: true }).reviewStatus).toBe("pending");
    expect(fromApiCatalogRow({}).isActive).toBe(false);
    expect(fromApiCatalogRow({}).categoryId).toBe("");
  });

  it("keeps a numeric detail as the text a form field needs", () => {
    // A weight read off a pack arrives as a number; attributes are stored as strings,
    // and a nested or boolean answer is not an answer at all.
    const row = fromApiCatalogRow({ attributes: { weight: 750, pack: null, tuned: true, note: "  " } });
    expect(row.attributes).toEqual({ weight: "750" });
  });

  it("reads a row's sizes and colours as the lists the picker will tap", () => {
    const row = fromApiCatalogRow({
      sizeOptions: [{ value: "20L", barcode: "6001234567899" }, { value: "30L" }, "50L", { value: " " }],
      colour_options: ["nyekundu", "bluu"],
    });
    expect(row.sizes).toEqual([
      { value: "20L", barcode: "6001234567899" },
      { value: "30L", barcode: "" },
      { value: "50L", barcode: "" },
    ]);
    expect(row.colours.map((option) => option.value)).toEqual(["nyekundu", "bluu"]);
  });

  it("reads a row filed before variants as an empty list, not a missing one", () => {
    // The column is nullable on a row written before options existed, and a picker that
    // maps over it cannot be the place a NULL turns into a blank screen.
    for (const raw of [{}, { sizeOptions: null, colourOptions: null }]) {
      const row = fromApiCatalogRow(raw);
      expect(row.sizes).toEqual([]);
      expect(row.colours).toEqual([]);
    }
  });

  it("drops a size typed twice in a row, keeping the spelling first seen", () => {
    expect(variantsOf([{ value: "20L", barcode: "1" }, { value: "20l", barcode: "2" }]))
      .toEqual([{ value: "20L", barcode: "1" }]);
  });
});

describe("shelf words and their details", () => {
  beforeEach(() => {
    probe.requests.length = 0;
    probe.respond = { status: 200, body: {} };
  });

  it("reads the details a word asks for, and whether they are the word's own", async () => {
    probe.respond = {
      status: 200,
      body: {
        categories: [{
          id: "w-1", name: "Cooking Oil", nameSw: "Mafuta ya Kupikia", rows: 12, pending: 3,
          ownFields: true, tracksSerials: true,
          fields: [{ key: "volume", sw: "Kiasi (ml/l)", en: "Volume", required: true }],
        }],
      },
    };
    const [word] = await fetchCatalogWords("food");
    expect(probe.requests[0].url).toContain("/api/v1/catalog/categories/?section=food");
    // Two different numbers, and the tree prints both: live shelves and rows a lead still owes.
    expect(word).toMatchObject({ rows: 12, pending: 3 });
    expect(word.label).toBe("Mafuta ya Kupikia (Cooking Oil)");
    expect(word.fields).toEqual([{ key: "volume", sw: "Kiasi (ml/l)", en: "Volume", required: true, value: "" }]);
    expect(word.ownFields).toBe(true);
    expect(word.tracksSerials).toBe(true);
  });

  it("treats a word that says nothing about serials as untracked", async () => {
    probe.respond = {
      status: 200,
      body: { categories: [{ id: "w-1", name: "Fertilizers", nameSw: "Mbolea", rows: 0 }] },
    };
    const [word] = await fetchCatalogWords("agriculture");
    expect(word.tracksSerials).toBe(false);
    // A server that has not shipped the waiting count reads as nothing waiting, not as unknown.
    expect(word.pending).toBe(0);
  });

  it("keeps the shape each detail was given, and ignores one it does not know", async () => {
    probe.respond = {
      status: 200,
      body: {
        categories: [{
          id: "w-1", name: "Cooking Oil", nameSw: "Mafuta ya Kupikia", rows: 12, ownFields: true,
          fields: [
            { key: "volume", sw: "Kiasi", en: "Volume", required: true, type: "measure",
              unit: "litre", hint: "bottle says 5L" },
            { key: "pack_type", en: "Pack", type: "choice", options: ["Bottle", "Sachet"] },
            { key: "refill", en: "Refill", type: "currency", options: [] },
          ],
        }],
      },
    };
    const [word] = await fetchCatalogWords("food");
    expect(word.fields[0]).toMatchObject({ type: "measure", unit: "litre", hint: "bottle says 5L" });
    expect(word.fields[1]).toMatchObject({ type: "choice", options: ["Bottle", "Sachet"] });
    // A shape this app cannot render is left off entirely, so the form falls back to text
    // instead of trying to honour a word from a newer server.
    expect(word.fields[2].type).toBeUndefined();
    expect(word.fields[2].options).toBeUndefined();
  });

  it("retunes a word without sending a value for its details", async () => {
    probe.respond = {
      status: 200,
      body: { id: "w-1", name: "Phones", nameSw: "Simu", fields: [{ key: "storage", en: "Storage" }] },
    };
    await updateCatalogWord("w 1", {
      nameSw: "Simu Mpya",
      fields: [{ key: "storage", sw: "Hifadhi", en: "Storage", required: true, value: "128GB" }],
    });
    expect(probe.requests[0].method).toBe("PATCH");
    expect(probe.requests[0].url).toBe("http://api.test/api/v1/catalog/categories/w%201/");
    const sent = JSON.parse(probe.requests[0].body!);
    expect(sent.nameSw).toBe("Simu Mpya");
    // `value` is a draft's answer, never part of a template — it must not be stored.
    expect(sent.fields).toEqual([{ key: "storage", sw: "Hifadhi", en: "Storage", required: true }]);
  });

  it("sends a detail's shape back when only its label was edited", async () => {
    probe.respond = { status: 200, body: { id: "w-1", name: "Phones", fields: [] } };
    await updateCatalogWord("w-1", {
      fields: [{ key: "storage", sw: "Hifadhi", en: "Storage", required: true,
        type: "text", hint: "e.g. 128 GB", value: "128GB" }],
    });
    const sent = JSON.parse(probe.requests[0].body!);
    // Retyping a label must not quietly return the shelf to shapeless boxes, while the
    // draft's answer still stays out of the template.
    expect(sent.fields).toEqual([
      { key: "storage", sw: "Hifadhi", en: "Storage", required: true, type: "text",
        hint: "e.g. 128 GB" },
    ]);
  });

  it("sends nothing for a shape key the lead took back off", async () => {
    probe.respond = { status: 200, body: { id: "w-1", name: "Cooking Oil", fields: [] } };
    // Switching a question off `measure` clears the unit to "" in the desk's own state; the
    // wire has to carry no unit at all, or the shelf keeps one nothing displays.
    await updateCatalogWord("w-1", {
      fields: [{ key: "volume", sw: "Kiasi", en: "Volume", required: false,
        type: "choice", unit: "", options: [], hint: "" }],
    });
    expect(JSON.parse(probe.requests[0].body!).fields).toEqual([
      { key: "volume", sw: "Kiasi", en: "Volume", required: false, type: "choice" },
    ]);
  });

  it("sends an empty list as the way to fall back to the vertical", async () => {
    await updateCatalogWord("w-1", { fields: [] });
    expect(JSON.parse(probe.requests[0].body!)).toEqual({ fields: [] });
  });
});

describe("photo drafts", () => {
  const oilDraft = (overrides: Partial<CatalogPhotoDraft> = {}): CatalogPhotoDraft => ({
    name: "Sunco Cooking Oil",
    brand: "Sunco",
    barcode: "6001234567890",
    warranty: "",
    categoryId: "w-oil",
    categoryName: "Cooking Oil",
    categorySw: "Mafuta ya Kupikia",
    sectionKey: "food",
    fields: [
      { key: "volume", sw: "Kiasi (ml/l)", en: "Volume", required: true, value: "5L" },
      { key: "pack_type", sw: "Aina ya Kifurushi", en: "Pack type", required: false, value: "" },
      { key: "shelf_life", sw: "Muda wa Kuhifadhi", en: "Shelf life", required: true, value: "18 months" },
    ],
    other: { origin: "Tanzania" },
    missing: ["pack_type"],
    already: null,
    requiresImei: false,
    unplacedCategory: "",
    ...overrides,
  });

  beforeEach(() => {
    probe.requests.length = 0;
    probe.respond = { status: 200, body: {} };
  });

  it("posts the compressed photo and maps what the model read", async () => {
    probe.respond = {
      status: 200,
      body: {
        drafts: [oilDraft(), { name: "Puma 2L", categoryId: "", unplacedCategory: "Cooking fat" }],
        words: [{ id: "w-oil", name: "Cooking Oil", nameSw: "Mafuta" }],
        readNothing: false,
      },
    };
    const result = await draftCatalogRows({ image: "data:image/jpeg;base64,AAA", section: "food" });
    expect(probe.requests[0].method).toBe("POST");
    expect(JSON.parse(probe.requests[0].body!)).toEqual({ image: "data:image/jpeg;base64,AAA", section: "food" });
    expect(result.drafts).toHaveLength(2);
    expect(result.words[0].label).toBe("Mafuta (Cooking Oil)");
    expect(result.readNothing).toBe(false);
    // A missing field list and a missing clash both read as empty, not as undefined.
    expect(result.drafts[1].fields).toEqual([]);
    expect(result.drafts[1].already).toBeNull();
    expect(result.drafts[1].unplacedCategory).toBe("Cooking fat");
  });

  it("says nothing was read even when the model answered with junk", async () => {
    probe.respond = { status: 200, body: { drafts: [] } };
    const result = await draftCatalogRows({ image: "data:image/jpeg;base64,AAA" });
    expect(result.readNothing).toBe(true);
    expect(JSON.parse(probe.requests[0].body!).section).toBe("");
  });

  it("carries a clash through so the typist sees the row before filing a twin", async () => {
    probe.respond = {
      status: 200,
      body: { drafts: [oilDraft({ already: { reason: "barcode", rowId: "r-1", rowName: "Sunco 5L", reviewStatus: "approved" } })] },
    };
    const [draft] = (await draftCatalogRows({ image: "data:image/jpeg;base64,AAA" })).drafts;
    expect(draft.already).toEqual({ reason: "barcode", rowId: "r-1", rowName: "Sunco 5L", reviewStatus: "approved" });
  });

  it("files a draft through the same body as typed row, details and all", () => {
    const input = photoDraftToRowInput(oilDraft());
    expect(input).toEqual({
      name: "Sunco Cooking Oil",
      brand: "Sunco",
      // The word's id, never its name — a typed word would create a shelf in every shop.
      category: "w-oil",
      barcode: "6001234567890",
      imageUrl: "",
      defaultWarranty: "",
      requiresImei: false,
      attributes: { origin: "Tanzania", volume: "5L", shelf_life: "18 months" },
      // The row is worth half of a typed one, because the platform paid for the read.
      viaAi: true,
    });
    // A blank answer is not an answer: it stays out instead of storing "".
    expect(input.attributes).not.toHaveProperty("pack_type");
  });

  it("carries the sizes a typist tapped onto the row a photo files", () => {
    // One carton is all a shelf photo can show, so the run beside it comes from the taps. A batch that
    // dropped them would file one row per size — the split every shop inherits — without anybody choosing it.
    const input = photoDraftToRowInput(oilDraft(), {
      sizeOptions: [{ value: "5L", barcode: "6001234567890" }, { value: "20L", barcode: "" }],
      colourOptions: [{ value: "Bluu", barcode: "" }],
    });
    expect(input.sizeOptions).toEqual([
      { value: "5L", barcode: "6001234567890" }, { value: "20L", barcode: "" },
    ]);
    expect(input.colourOptions).toEqual([{ value: "Bluu", barcode: "" }]);
  });

  it("files no variants at all when the typist tapped none", () => {
    // Sending empty lists would read as "clear this row's sizes" on the edit path, which is a
    // different claim from "this photo batch never mentioned any".
    const input = photoDraftToRowInput(oilDraft());
    expect(input).not.toHaveProperty("sizeOptions");
    expect(input).not.toHaveProperty("colourOptions");
  });

  it("lets the typist's own edit beat what the model guessed", () => {
    const input = photoDraftToRowInput(oilDraft(), {
      name: "Sunco 5L (karathini)",
      category: "w-other",
      attributes: { volume: "5L x 4" },
    });
    expect(input.name).toBe("Sunco 5L (karathini)");
    expect(input.category).toBe("w-other");
    expect(input.attributes.volume).toBe("5L x 4");
    expect(input.attributes.origin).toBe("Tanzania");
  });

  it("asks the duplicate guard about the row being typed, blank keys and all", async () => {
    probe.respond = {
      status: 200,
      body: {
        name: { reason: "name", rowId: "r-1", rowName: "Sunco 5L", reviewStatus: "pending" },
        barcode: null,
      },
    };

    const clash = await fetchCatalogClash({ name: "Sunco  5l", brand: "Sunco", barcode: "", exclude: "r-9" });

    const url = new URL(probe.requests[0].url);
    expect(url.pathname).toBe("/api/v1/catalog/master-products/clash/");
    expect(url.searchParams.get("name")).toBe("Sunco  5l");
    expect(url.searchParams.get("exclude")).toBe("r-9");
    // An empty barcode is no question to ask: sending "" invites a match on every
    // row that has never carried a code.
    expect(url.searchParams.has("barcode")).toBe(false);
    expect(clash).toEqual({
      name: { reason: "name", rowId: "r-1", rowName: "Sunco 5L", reviewStatus: "pending" },
      barcode: null,
    });
  });

  it("reads a clear probe as no collision, not as a probe that failed", async () => {
    probe.respond = { status: 200, body: { name: null, barcode: null } };
    expect(await fetchCatalogClash({ name: "A row nobody has filed" })).toEqual({
      name: null,
      barcode: null,
    });
  });

  it("carries the sizes a family row offers, so the desk names the list to fix", async () => {
    // A second size beside a row that lists its own is refused for a different reason than
    // a repeated name: the answer the typist needs is which values are already offered.
    probe.respond = {
      status: 200,
      body: {
        name: {
          reason: "name", rowId: "r-2", rowName: "Dawid Ndoo", reviewStatus: "approved",
          stockedIn: ["20L", "30L"], offering: ["50L"],
          message: '"Ndoo 50L" is the same product twice.',
        },
        barcode: null,
      },
    };
    const clash = await fetchCatalogClash({ name: "Ndoo 50L", brand: "Dawid" });
    expect(clash.name?.stockedIn).toEqual(["20L", "30L"]);
    expect(clash.name?.offering).toEqual(["50L"]);
    expect(clash.name?.message).toContain("same product twice");
    expect(clash.name?.sameSpelling).toBeUndefined();
  });
});

describe("payouts at two rates", () => {
  beforeEach(() => {
    probe.requests.length = 0;
    probe.respond = { status: 200, body: {} };
  });

  it("reads both prices off the server rather than assuming typing is the only one", async () => {
    probe.respond = {
      status: 200,
      body: {
        people: [], credits: [],
        rate: { bundleRows: 100, bundleAmount: 10000, rowValue: 100, aiBundleAmount: 5000, aiRowValue: 50 },
      },
    };
    const { rate } = await fetchPayoutBoard({});
    expect(rate).toEqual({
      bundleRows: 100, bundleAmount: 10000, rowValue: 100,
      aiBundleAmount: 5000, aiRowValue: 50, currency: "TZS",
    });
  });

  it("splits one person's unpaid rows by the rate that priced them", async () => {
    probe.respond = {
      status: 200,
      body: {
        people: [{ earner: "u1", filed: 40, filedAi: 25, open: 30, openAi: 20, openManual: 10, openAmount: 2000 }],
        credits: [],
      },
    };
    const [person] = (await fetchPayoutBoard({})).people;
    expect([person.filed, person.filedAi, person.open, person.openAi, person.openManual]).toEqual([40, 25, 30, 20, 10]);
    // 20 rows off a photo plus 10 typed rows come to less than 30 × 100, which is why
    // the money is read off the server instead of counted out from one rate.
    expect(person.openAmount).toBe(2000);
  });

  it("says which statement rows came off a photo", async () => {
    probe.respond = {
      status: 200,
      body: {
        me: { earner: "u1", open: 2 },
        credits: [
          { id: "c1", rowName: "Sunco 5L", amount: 50, status: "open", viaAi: true },
          { id: "c2", rowName: "Puma 2L", amount: 100, status: "open" },
        ],
      },
    };
    const tally = await fetchMyPayoutTally();
    expect(tally.credits.map((credit) => [credit.rowName, credit.viaAi, credit.amount])).toEqual([
      ["Sunco 5L", true, 50],
      ["Puma 2L", false, 100],
    ]);
  });

  it("tells the server a row came off a photo without ever naming a price", async () => {
    await createCatalogRow({ name: "Sunco 5L", brand: "Sunco", category: "w-oil", viaAi: true });
    const body = JSON.parse(probe.requests[0].body!);
    expect(body).toEqual({ name: "Sunco 5L", brand: "Sunco", category: "w-oil", viaAi: true });
    expect(body).not.toHaveProperty("amount");
    expect(body).not.toHaveProperty("filedViaAi");
  });
});

describe("the answer desk", () => {
  beforeEach(() => {
    probe.requests.length = 0;
    probe.respond = { status: 200, body: { asks: [], sections: [] } };
  });

  it("reads the scoreboard figures the server counted, and the rows that fit no vertical", async () => {
    probe.respond = {
      status: 200,
      body: {
        sections: [{
          key: "food", name: "Food", nameSw: "Chakula", live: 20, pending: 3, canWrite: true,
          rows: 27, tapped: 9, shops: 4, coded: 12, sized: 2,
          wordsFiled: 6, wordsUnused: 1, asksOpen: 3,
        }],
        unfiled: { rows: 2, live: 1, keys: ["marine", ""] },
      },
    };
    const coverage = await fetchCatalogCoverage();
    expect(coverage.sections[0]).toMatchObject({
      rows: 27, tapped: 9, shops: 4, coded: 12, sized: 2,
      wordsFiled: 6, wordsUnused: 1, asksOpen: 3,
    });
    // A blank lane name is not a lane: the desk prints the list as words.
    expect(coverage.unfiled).toEqual({ rows: 2, live: 1, keys: ["marine"] });
  });

  it("reads a figure the server never sent as zero, not as an empty cell", async () => {
    probe.respond = { status: 200, body: { sections: [{ key: "food", name: "Food" }] } };
    const [section] = (await fetchCatalogCoverage()).sections;
    expect([section.rows, section.tapped, section.asksOpen]).toEqual([0, 0, 0]);
    expect((await fetchCatalogCoverage()).unfiled).toEqual({ rows: 0, live: 0, keys: [] });
  });

  it("asks the queue with the filter names the door reads", async () => {
    probe.respond = { status: 200, body: { asks: [] } };
    await fetchCatalogAsks({ status: "refused", row: "row-1" });
    const url = new URL(probe.requests[0].url);
    expect(url.pathname).toBe("/api/v1/catalog/asks/");
    expect(url.searchParams.get("status")).toBe("refused");
    expect(url.searchParams.get("row")).toBe("row-1");
  });

  it("sends no filter at all when the desk wants the open queue", async () => {
    // The door's own default is `open`, and `?status=` (blank) is a 400: an empty string sent as
    // "no preference" would make the desk the one screen that cannot load.
    await fetchCatalogAsks({ status: "" });
    expect(new URL(probe.requests[0].url).search).toBe("");
  });

  it("keeps a shop's own spelling and every ask folded under one line", async () => {
    probe.respond = {
      status: 200,
      body: {
        asks: [{
          rowId: "r-1", rowName: "Ndoo", sectionKey: "food", kind: "size", value: " lita 60 ",
          shops: 3, shopNames: ["Duka la Ndoo", "Duka la Pili"], askIds: ["a-1", "a-2", "a-3"],
          askedAt: "2026-12-01T10:00:00Z", status: "open",
        }],
      },
    };
    const [ask] = await fetchCatalogAsks();
    // The value arrives verbatim because how merchants named a thing is the evidence a filing is
    // made from; the desk folds nothing on its own.
    expect(ask.value).toBe(" lita 60 ");
    expect(ask.askIds).toEqual(["a-1", "a-2", "a-3"]);
    expect(ask.shops).toBe(3);
    expect(ask.status).toBe("open");
  });

  it("treats a line with no state as one still waiting", async () => {
    probe.respond = { status: 200, body: { asks: [{ rowId: "r-1", value: "20L" }] } };
    const [ask] = await fetchCatalogAsks();
    expect([ask.status, ask.kind, ask.shops, ask.note]).toEqual(["open", "size", 1, ""]);
    // A merged shout that named no shop is still one shop asking, not a line reading "0 shops".
    expect(ask.shopNames).toEqual([]);
  });

  it("sends the desk line, not the row, when a lead decides", async () => {
    probe.respond = { status: 200, body: { resolved: [{ kind: "size", value: "60L", state: "refused" }], skipped: [], decision: "refused" } };
    const answer = await resolveCatalogAsks({ askIds: ["a-1", "a-2"], decision: "refused", note:  " one bucket is enough " });
    expect(JSON.parse(probe.requests[0].body!)).toEqual({
      askIds: ["a-1", "a-2"], decision: "refused", note: "one bucket is enough",
    });
    expect(answer.resolved[0].state).toBe("refused");
    expect(answer.skipped).toEqual([]);
  });

  it("reports the ids somebody else got to first", async () => {
    probe.respond = {
      status: 200,
      body: { resolved: [], skipped: ["a-9"], decision: "answered" },
    };
    const answer = await resolveCatalogAsks({ askIds: ["a-9"], decision: "answered" });
    // An empty `resolved` with a skipped id is how a second lead's answer is noticed; a desk that
    // read it as success would tell the queue the line closed while it is still open.
    expect(answer).toEqual({ decision: "answered", resolved: [], skipped: ["a-9"] });
  });

  it("asks the shop's own door for nothing but itself", async () => {
    // No shop parameter exists to forge: the server answers about the shops whoever is signed in
    // belongs to, so a caller that could name another duka could read its refusals.
    probe.respond = { status: 200, body: { asks: [] } };
    await fetchMyCatalogAsks();
    const url = new URL(probe.requests[0].url);
    expect(url.pathname).toBe("/api/v1/catalog/asks/mine/");
    expect(url.search).toBe("");
  });

  it("carries the spellings and shop ids a shelf needs to find its own line", async () => {
    probe.respond = {
      status: 200,
      body: {
        asks: [{
          rowId: "r-1", value: "60L", spellings: ["60L", "lita 60"], shopIds: ["s-1", "s-2"],
          status: "refused", note: "Tunaujaza 20L tu.", resolvedAt: "2026-12-02T10:00:00Z",
        }],
      },
    };
    const [ask] = await fetchMyCatalogAsks();
    // The desk serves the first spelling the shops used; the chip on this shelf may carry a later one.
    expect(ask.spellings).toEqual(["60L", "lita 60"]);
    expect(ask.shopIds).toEqual(["s-1", "s-2"]);
    expect([ask.status, ask.note, ask.resolvedAt]).toEqual(["refused", "Tunaujaza 20L tu.", "2026-12-02T10:00:00Z"]);
  });

  it("reads a line with no spellings as the one the server served", async () => {
    probe.respond = { status: 200, body: { asks: [{ rowId: "r-1", value: "20L" }] } };
    const [ask] = await fetchMyCatalogAsks();
    // Without the fallback a chip would match nothing and a real refusal would read as a plain size.
    expect([ask.spellings, ask.shopIds]).toEqual([["20L"], []]);
  });
});
