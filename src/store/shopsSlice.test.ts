import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Shop } from "@/types";

const KEY = "duka.currentShop";

function shop(id: string, name: string): Shop {
  return { id, name, ownerId: "owner-1", createdAt: "2026-01-01" } as unknown as Shop;
}

function settled(payload: Shop[]) {
  return { type: "shops/fetch/fulfilled", payload } as never;
}

/** The slice decides once, when the first shop list lands, so each case needs a fresh import. */
async function freshModule() {
  vi.resetModules();
  return import("./shopsSlice");
}

describe("remembering the shop a visit is standing in", () => {
  beforeEach(() => localStorage.clear());

  it("reopens on the shop the last visit ended on", async () => {
    localStorage.setItem(KEY, "shop-b");
    const { default: reducer } = await freshModule();
    const state = reducer(undefined as never, settled([shop("shop-a", "Mama Ntilie"), shop("shop-b", "Kilimo")]));
    expect(state.currentShopId).toBe("shop-b");
  });

  it("drops a remembered shop this account cannot see", async () => {
    localStorage.setItem(KEY, "gone-or-foreign");
    const { default: reducer } = await freshModule();
    const state = reducer(undefined as never, settled([shop("shop-a", "Mama Ntilie")]));
    expect(state.currentShopId).toBe("shop-a");
    expect(localStorage.getItem(KEY)).toBe("shop-a");
  });

  it("leaves a switch made this session alone, even if the list has not caught up", async () => {
    const { default: reducer, setCurrentShop } = await freshModule();
    const previewing = reducer(undefined as never, setCurrentShop("preview-shop") as never);
    const state = reducer(previewing, settled([shop("shop-a", "Mama Ntilie")]));
    expect(state.currentShopId).toBe("preview-shop");
  });

  it("forgets the shop when the session ends", async () => {
    localStorage.setItem(KEY, "shop-a");
    const { default: reducer } = await freshModule();
    const state = reducer({ shops: [shop("shop-a", "A")], currentShopId: "shop-a" } as never, {
      type: "auth/logout/fulfilled",
    } as never);
    expect(state.currentShopId).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
