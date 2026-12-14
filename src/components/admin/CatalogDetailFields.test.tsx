import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  CatalogDetailFields, CatalogWordFieldsEditor, type TFunction,
} from "./CatalogDetailFields";
import type { CatalogField } from "@/lib/api/domains/catalogCurator";

/**
 * The shape a lead gave a detail has to survive both halves of this file.
 *
 * Nothing renders a picker yet, so the risk is not a missing widget — it is the
 * round trip. The editor keeps its rows in local state and sends that state back on
 * save, and an editor that rebuilt a row from `{key, sw, en, required}` would delete a
 * shelf's shapes the first time a lead corrected a spelling of one label. The typist's
 * form is the mirror case: a keyboard hint is the whole benefit today, and it has to
 * reach the input rather than the wrapper.
 */
const t = ((key: string) => key) as TFunction;

const shaped: CatalogField[] = [
  { key: "volume", sw: "Kiasi", en: "Volume", required: true, type: "measure",
    unit: "litre", hint: "bottle says 5L" },
  { key: "pack_type", sw: "Aina ya kifurushi", en: "Pack type", required: false,
    type: "choice", options: ["Bottle", "Sachet"] },
];

describe("CatalogWordFieldsEditor", () => {
  it("sends the shape back untouched when a lead edits only the labels", () => {
    const onSave = vi.fn();
    render(
      <CatalogWordFieldsEditor
        wordName="Cooking Oil" initial={shaped} ownFields
        onSave={onSave} onReset={vi.fn()} onCancel={vi.fn()} t={t}
      />,
    );
    // Every row's Swahili box carries the same aria-label, so the first one is volume's.
    fireEvent.change(screen.getAllByLabelText("admin.catalogWordFieldsSw")[0], {
      target: { value: "Kiasi (l)" },
    });
    fireEvent.click(screen.getByText("admin.catalogWordFieldsSave"));

    expect(onSave).toHaveBeenCalledWith([
      expect.objectContaining({ key: "volume", sw: "Kiasi (l)", type: "measure",
        unit: "litre", hint: "bottle says 5L" }),
      expect.objectContaining({ key: "pack_type", type: "choice",
        options: ["Bottle", "Sachet"] }),
    ]);
  });
});

describe("CatalogDetailFields", () => {
  it("offers the keyboard the shape asks for and moves on with one tap", () => {
    render(<CatalogDetailFields fields={shaped} values={{}} onChange={vi.fn()} t={t} />);

    const volume = screen.getByRole("textbox", { name: /Kiasi/ });
    expect(volume).toHaveAttribute("inputmode", "decimal");
    expect(volume).toHaveAttribute("enterkeyhint", "next");
    const last = screen.getByRole("textbox", { name: /Aina ya kifurushi/ });
    expect(last).toHaveAttribute("enterkeyhint", "done");
  });

  it("leaves an unshaped detail on the normal keyboard", () => {
    render(
      <CatalogDetailFields
        fields={[{ key: "origin", sw: "Chimbuko", en: "Origin", required: false }]}
        values={{}} onChange={vi.fn()} t={t}
      />,
    );
    const origin = screen.getByRole("textbox", { name: /Chimbuko/ });
    expect(origin).toHaveAttribute("inputmode", "text");
    expect(origin).toHaveAttribute("enterkeyhint", "done");
  });
});
