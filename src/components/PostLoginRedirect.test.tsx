import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The router only knows one thing that the rest of the app does not: a platform
 * rep signs in with their *own* account, which may also hold admin keys, yet the
 * place their visit happens is the shop they were sent to. These tests pin that
 * precedence, because a rep dropped on the admin panel has to hunt for the shop.
 */
const store = vi.hoisted(() => ({
  auth: { user: null as Record<string, unknown> | null, roles: [] as { shopId: string; role: string }[] },
  shops: { shops: [] as { id: string; setupStatus?: string }[], currentShopId: null as string | null, loading: false },
}));
const flags = vi.hoisted(() => ({ admin: false }));

vi.mock("@/store/hooks", () => ({
  useAppSelector: (select: (state: unknown) => unknown) => select(store),
  useAppDispatch: () => () => ({ unwrap: () => Promise.resolve([]) }),
}));
vi.mock("@/store/shopsSlice", () => ({ fetchShops: () => ({}) }));
vi.mock("@/lib/subscription", () => ({ isSystemAdmin: () => Promise.resolve(flags.admin) }));
vi.mock("@/components/common/Loader", () => ({ FullPageLoader: () => null }));

const { default: PostLoginRedirect } = await import("@/components/PostLoginRedirect");

function landOn(path = "/app") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app" element={<PostLoginRedirect />} />
        <Route path="/dashboard" element={<div>dashibodi</div>} />
        <Route path="/admin" element={<div>paneli ya admin</div>} />
        <Route path="/setup-business" element={<div>wizard</div>} />
        <Route path="/explore" element={<div>explore</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("PostLoginRedirect", () => {
  beforeEach(() => {
    flags.admin = false;
    localStorage.clear();
    store.auth.user = { id: "u1", email: "rep@example.com" };
    store.auth.roles = [];
    store.shops.shops = [{ id: "s1", setupStatus: "completed" }];
    store.shops.currentShopId = "s1";
    store.shops.loading = false;
  });

  it("sends a granted rep to the shop they were sent to set up", async () => {
    store.auth.roles = [{ shopId: "s1", role: "agent" }];
    landOn();
    await waitFor(() => expect(screen.getByText("dashibodi")).toBeInTheDocument());
  });

  it("keeps the rep on the shop even when their account also opens the admin panel", async () => {
    flags.admin = true;
    store.auth.roles = [{ shopId: "s1", role: "agent" }];
    landOn();
    await waitFor(() => expect(screen.getByText("dashibodi")).toBeInTheDocument());
  });

  it("drops a rep into the setup wizard when the shop has not been filled in yet", async () => {
    store.auth.roles = [{ shopId: "s1", role: "agent" }];
    store.shops.shops = [{ id: "s1", setupStatus: "pending" }];
    landOn();
    await waitFor(() => expect(screen.getByText("wizard")).toBeInTheDocument());
  });

  it("still lands a platform admin with no visit grant on the admin panel", async () => {
    flags.admin = true;
    landOn();
    await waitFor(() => expect(screen.getByText("paneli ya admin")).toBeInTheDocument());
  });
});
