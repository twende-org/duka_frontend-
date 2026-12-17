import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CatalogStagingSheet from "./CatalogStagingSheet";
import type { StagedSelection } from "./TapToAddCatalogDialog";
import { I18nProvider } from "@/lib/i18n";
import type { MasterCatalogProduct } from "@/types";

const master = (over: Partial<MasterCatalogProduct> = {}): MasterCatalogProduct => ({
  id: "m1",
  name: "Ndoo Kubwa",
  brand: "Oraimo",
  categoryName: "Nyumba",
  niche: "nyumba",
  requiresImei: false,
  isVerified: true,
  isActive: true,
  alreadyAdded: false,
  sizes: [],
  colours: [],
  addedSizes: [],
  addedColours: [],
  ...over,
});

const line = (over: Partial<StagedSelection> = {}): StagedSelection => ({
  key: "m1||",
  master: master(),
  buyingPrice: "1250000",
  sellingPrice: "1500",
  quantity: "3",
  devices: [],
  size: "",
  colour: "",
  ...over,
});

function sheet(lines: StagedSelection[] = [line()]) {
  const onUpdate = vi.fn();
  const onRemove = vi.fn();
  const onSubmit = vi.fn().mockResolvedValue({ ok: true, count: lines.length });
  render(
    <I18nProvider>
      <CatalogStagingSheet
        open
        lines={lines}
        submitting={false}
        onClose={() => {}}
        onUpdate={onUpdate}
        onRemove={onRemove}
        onSubmit={onSubmit}
      />
    </I18nProvider>,
  );
  return { onUpdate, onRemove, onSubmit };
}

const lastPatch = (onUpdate: ReturnType<typeof vi.fn>) =>
  onUpdate.mock.calls[onUpdate.mock.calls.length - 1][1] as Partial<StagedSelection>;

/**
 * The sheet used to shove three type="number" boxes across one row, so at phone width the middle
 * price could not be read back. What the migration must never lose: each box is reachable by its own
 * label, the grouping stays on screen only, and a price nobody typed is not turned into zero.
 */
describe("CatalogStagingSheet", () => {
  it("shows a readable price and keeps the plain number for the parent", () => {
    const { onUpdate } = sheet();
    const buying = screen.getByLabelText("Bei Kununua");
    expect(buying).toHaveValue("1,250,000");
    // Reading the box back must not count as editing it.
    fireEvent.blur(buying);
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.input(buying, { target: { value: "1,250,500" } });
    expect(onUpdate).toHaveBeenLastCalledWith("m1||", { buyingPrice: "1250500" });
  });

  it("leaves a price the rep never typed alone instead of writing zero", () => {
    const { onUpdate } = sheet([line({ buyingPrice: "", sellingPrice: "", quantity: "" })]);
    const buying = screen.getByLabelText("Bei Kununua");
    expect(buying).toHaveValue("");
    fireEvent.blur(buying);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("sends the price a rep typed, not the one with separators", () => {
    const { onUpdate, onSubmit } = sheet();
    const selling = screen.getByLabelText("Bei Kuuza");
    fireEvent.input(selling, { target: { value: "1850" } });
    expect(onUpdate).toHaveBeenLastCalledWith("m1||", { sellingPrice: "1850" });
    fireEvent.click(screen.getByRole("button", { name: /Weka Zote/ }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(lastPatch(onUpdate).sellingPrice).toBe("1850");
  });

  it("drops the letters a keyboard slips into a quantity without refusing the rest", () => {
    const { onUpdate } = sheet();
    fireEvent.input(screen.getByLabelText("Idadi"), { target: { value: "12a3" } });
    expect(onUpdate).toHaveBeenLastCalledWith("m1||", { quantity: "123" });
  });

  it("names the line whose scan disagrees before it lets the batch go", () => {
    sheet([line({ master: master({ requiresImei: true }), quantity: "2", devices: [["356789012345678"]] })]);
    expect(screen.getByText(/Kifaa kilichoscaniwa/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Weka Zote/ })).toBeDisabled();
  });

  it("removes a whole line by name, not by an anonymous cross", () => {
    const { onRemove } = sheet();
    fireEvent.click(screen.getByLabelText(/Ondoa Ndoo Kubwa/));
    expect(onRemove).toHaveBeenCalledWith("m1||");
  });
});
