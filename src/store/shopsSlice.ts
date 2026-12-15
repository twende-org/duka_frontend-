import { createSlice, createAsyncThunk, type PayloadAction } from "@reduxjs/toolkit";
import * as fs from "@/lib/api/domains/shops";
import { getFriendlyError } from "@/lib/errorMapping";
import { logoutUser } from "./authSlice";
import type { Shop } from "@/types";

interface ShopsState {
  shops: Shop[];
  currentShopId: string | null;
  loading: boolean;
  error: string | null;
  /** True once the first shops fetch has settled; AppLayout waits for this so
   *  it never paints a panel before it knows the caller's shops. */
  initialized: boolean;
}

/** The shop the panel opens on. Without this, every reload — or a phone tab
 *  waking up — walks back to shop one, so a rep standing in shop B ends up
 *  filing stock into shop A without being told. */
const SHOP_KEY = "duka.currentShop";

function readStoredShopId(): string | null {
  try {
    return localStorage.getItem(SHOP_KEY) || null;
  } catch {
    return null; // storage disabled: the in-memory pick still works
  }
}

function rememberShopId(id: string | null): void {
  try {
    if (id) localStorage.setItem(SHOP_KEY, id);
    else localStorage.removeItem(SHOP_KEY);
  } catch {
    /* ignore */
  }
}

/** Held only until the first shop list arrives: a stored id may belong to an
 *  account that has since logged out, and must not outrank a switch the caller
 *  made on purpose (an admin previewing a shop, for example). */
let pendingRestore = readStoredShopId();

const initialState: ShopsState = {
  shops: [],
  currentShopId: pendingRestore,
  loading: false,
  error: null,
  initialized: false,
};

export const fetchShops = createAsyncThunk("shops/fetch", async (ownerId: string) => {
  return await fs.getShops(ownerId);
});

export const createShop = createAsyncThunk("shops/create", async (data: Omit<Shop, "id">) => {
  const id = await fs.addShop(data);
  return { ...data, id } as Shop;
});

export const editShop = createAsyncThunk("shops/edit", async ({ id, data }: { id: string; data: Partial<Shop> }) => {
  await fs.updateShop(id, data);
  return { id, data };
});

export const removeShop = createAsyncThunk("shops/remove", async (id: string) => {
  await fs.deleteShop(id);
  return id;
});

const shopsSlice = createSlice({
  name: "shops",
  initialState,
  reducers: {
    setCurrentShop(state, action: PayloadAction<string>) {
      state.currentShopId = action.payload;
      rememberShopId(action.payload);
    },
    clearError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    // Signing out forgets the shop as hard as it forgets the token, so the next
    // person to pick up this phone starts on their own counter.
    builder.addCase(logoutUser.fulfilled, (state) => {
      state.shops = [];
      state.currentShopId = null;
      state.initialized = false;
      pendingRestore = null;
      rememberShopId(null);
    });

    // Fetch
    builder.addCase(fetchShops.pending, (state) => { state.loading = true; state.error = null; });
    builder.addCase(fetchShops.fulfilled, (state, action) => {
      state.loading = false;
      state.shops = action.payload;
      const listed = pendingRestore === state.currentShopId;
      pendingRestore = null;
      if (listed && !action.payload.some((s) => s.id === state.currentShopId)) {
        state.currentShopId = null; // the restored shop is gone or belongs to someone else
      }
      if (!state.currentShopId && action.payload.length > 0) {
        state.currentShopId = action.payload[0].id;
      }
      rememberShopId(state.currentShopId);
      state.error = null;
      state.initialized = true;
    });
    builder.addCase(fetchShops.rejected, (state, action) => {
      state.loading = false;
      state.error = getFriendlyError(action.error);
      state.initialized = true;
    });

    // Create
    builder.addCase(createShop.pending, (state) => { state.loading = true; state.error = null; });
    builder.addCase(createShop.fulfilled, (state, action) => {
      state.loading = false;
      state.shops.push(action.payload);
      if (!state.currentShopId) {
        state.currentShopId = action.payload.id;
        rememberShopId(state.currentShopId);
      }
    });
    builder.addCase(createShop.rejected, (state, action) => {
      state.loading = false;
      state.error = getFriendlyError(action.error);
    });

    // Edit
    builder.addCase(editShop.pending, (state) => { state.loading = true; state.error = null; });
    builder.addCase(editShop.fulfilled, (state, action) => {
      state.loading = false;
      const idx = state.shops.findIndex((s) => s.id === action.payload.id);
      if (idx !== -1) state.shops[idx] = { ...state.shops[idx], ...action.payload.data };
    });
    builder.addCase(editShop.rejected, (state, action) => {
      state.loading = false;
      state.error = getFriendlyError(action.error);
    });

    // Remove
    builder.addCase(removeShop.pending, (state) => { state.loading = true; state.error = null; });
    builder.addCase(removeShop.fulfilled, (state, action) => {
      state.loading = false;
      state.shops = state.shops.filter((s) => s.id !== action.payload);
      if (state.currentShopId === action.payload) {
        state.currentShopId = state.shops[0]?.id || null;
        rememberShopId(state.currentShopId);
      }
    });
    builder.addCase(removeShop.rejected, (state, action) => {
      state.loading = false;
      state.error = getFriendlyError(action.error);
    });
  },
});

export const { setCurrentShop, clearError } = shopsSlice.actions;
export default shopsSlice.reducer;
