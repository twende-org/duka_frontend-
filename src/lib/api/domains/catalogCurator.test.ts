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
  fetchCatalogRows,
  fromApiCatalogRow,
  retireCatalogRow,
} = await import("./catalogCurator");
const { ApiError } = await import("../errors");

describe("catalog curation queries", () => {
  beforeEach(() => {
    probe.requests.length = 0;
    probe.respond = { status: 200, body: { results: [], count: 0 } };
  });

  it("sends the filter names Django actually reads", async () => {
    await fetchCatalogRows({ section: "food", review: "pending", mine: true, search: "sun", page: 2 });
    const url = new URL(probe.requests[0].url);
    expect(url.pathname).toBe("/api/v1/catalog/master-products/");
    expect(url.searchParams.get("section")).toBe("food");
    expect(url.searchParams.get("review_status")).toBe("pending");
    expect(url.searchParams.get("mine")).toBe("1");
    expect(url.searchParams.get("search")).toBe("sun");
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.get("page_size")).toBe("50");
  });

  it("leaves untouched filters out of the query instead of sending blanks", async () => {
    await fetchCatalogRows({ section: "food" });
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
});
