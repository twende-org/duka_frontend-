import { fireEvent, render, screen, within } from "@testing-library/react";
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

const [volumeMeasure, packChoice] = shaped;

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
    render(
      <CatalogDetailFields
        fields={[
          volumeMeasure,
          { key: "net_weight", sw: "Uzito", en: "Net weight", required: false, type: "number" },
          packChoice,
        ]}
        values={{}}
        onChange={vi.fn()}
        t={t}
      />,
    );

    const volume = screen.getByRole("textbox", { name: /Kiasi/ });
    expect(volume).toHaveAttribute("inputmode", "decimal");
    expect(volume).toHaveAttribute("enterkeyhint", "next");
    // The picker comes last, so "done" belongs on the final box a thumb really types into.
    expect(screen.getByRole("textbox", { name: /Uzito/ })).toHaveAttribute("enterkeyhint", "done");
    expect(screen.queryByRole("textbox", { name: /Aina ya kifurushi/ })).toBeNull();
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

  it("taps a choice into the row the way the shelf spells it", () => {
    const onChange = vi.fn();
    render(<CatalogDetailFields fields={[packChoice]} values={{}} onChange={onChange} t={t} />);

    fireEvent.click(screen.getByRole("button", { name: "Bottle" }));
    expect(onChange).toHaveBeenLastCalledWith({ pack_type: "Bottle" });
    expect(screen.getByRole("button", { name: "Sachet" })).toHaveAttribute("aria-pressed", "false");
  });

  it("takes a choice back off the row when the same chip is tapped again", () => {
    const onChange = vi.fn();
    render(
      <CatalogDetailFields fields={[packChoice]} values={{ pack_type: "Bottle" }} onChange={onChange} t={t} />,
    );

    expect(screen.getByRole("button", { name: "Bottle" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Bottle" }));
    expect(onChange).toHaveBeenLastCalledWith({});
  });

  it("keeps a carton's answer that the shelf never listed", () => {
    const onChange = vi.fn();
    render(<CatalogDetailFields fields={[packChoice]} values={{ pack_type: "Pouch" }} onChange={onChange} t={t} />);

    // A stored value off the list opens the typing box by itself: the row has an answer,
    // and a picker showing nothing selected reads as though it had none.
    const free = screen.getByRole("textbox", { name: /admin.catalogDetailsOther/ });
    expect(free).toHaveValue("Pouch");
    expect(screen.getByRole("button", { name: "Bottle" })).toHaveAttribute("aria-pressed", "false");

    fireEvent.change(free, { target: { value: "Refill pack" } });
    expect(onChange).toHaveBeenLastCalledWith({ pack_type: "Refill pack" });
  });

  it("opens the typing box from a tap when nothing is stored yet", () => {
    render(<CatalogDetailFields fields={[packChoice]} values={{}} onChange={vi.fn()} t={t} />);

    expect(screen.queryByRole("textbox", { name: /admin.catalogDetailsOther/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /admin.catalogDetailsOther/ }));
    expect(screen.getByRole("textbox", { name: /admin.catalogDetailsOther/ })).toHaveFocus();
  });

  it("stores yes/no as the row's own word, not the one on screen", () => {
    const onChange = vi.fn();
    render(
      <CatalogDetailFields
        fields={[{ key: "sealed", sw: "Imefungwa", en: "Sealed", required: false, type: "yesno" }]}
        values={{}} onChange={onChange} t={t}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "admin.catalogDetailsYes" }));
    expect(onChange).toHaveBeenLastCalledWith({ sealed: "yes" });
    fireEvent.click(screen.getByRole("button", { name: "admin.catalogDetailsNo" }));
    expect(onChange).toHaveBeenLastCalledWith({ sealed: "no" });
  });

  it("offers the till's unit list to a unit detail", () => {
    render(
      <CatalogDetailFields
        fields={[{ key: "unit", sw: "Kipimo", en: "Unit", required: false, type: "unit" }]}
        values={{}} onChange={vi.fn()} t={t}
      />,
    );

    const group = screen.getByRole("group", { name: /Kipimo/ });
    expect(within(group).getByRole("button", { name: "litre" })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "ctn" })).toBeInTheDocument();
  });

  it("keeps a measured answer one value, unit and all", () => {
    const onChange = vi.fn();
    render(<CatalogDetailFields fields={[volumeMeasure]} values={{ volume: "5 litre" }} onChange={onChange} t={t} />);

    const box = screen.getByRole("textbox", { name: /Kiasi/ });
    // The word printed beside the box is the word the row already holds, so the box shows
    // only the number — and the number has to leave with the word still attached.
    expect(box).toHaveValue("5");
    fireEvent.change(box, { target: { value: "500" } });
    expect(onChange).toHaveBeenLastCalledWith({ volume: "500 litre" });
  });

  it("does not double a unit the typist typed themselves", () => {
    const onChange = vi.fn();
    render(<CatalogDetailFields fields={[volumeMeasure]} values={{}} onChange={onChange} t={t} />);

    fireEvent.change(screen.getByRole("textbox", { name: /Kiasi/ }), { target: { value: "5 L" } });
    expect(onChange).toHaveBeenLastCalledWith({ volume: "5 L" });
  });

  it("uses the phone's date wheel, unless the row predates it", () => {
    const made = { key: "made_on", sw: "Tarehe", en: "Made", required: false, type: "date" } as CatalogField;
    render(<CatalogDetailFields fields={[made]} values={{ made_on: "2026-06-12" }} onChange={vi.fn()} t={t} />);
    expect(screen.getByLabelText(/Tarehe/)).toHaveValue("2026-06-12");
  });

  it("shows a date the picker cannot read instead of an empty box", () => {
    const made = { key: "made_on", sw: "Tarehe", en: "Made", required: false, type: "date" } as CatalogField;
    render(<CatalogDetailFields fields={[made]} values={{ made_on: "12/06/2026" }} onChange={vi.fn()} t={t} />);

    const box = screen.getByRole("textbox", { name: /Tarehe/ });
    expect(box).not.toHaveAttribute("type", "date");
    expect(box).toHaveValue("12/06/2026");
  });

  it("counts what is filled and puts the thumb on the first box left empty", () => {
    render(
      <CatalogDetailFields
        fields={shaped}
        values={{ pack_type: "Bottle" }}
        onChange={vi.fn()}
        t={t}
        idPrefix="row-detail"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /admin.catalogDetailsMeterLabel 1\/2/ }));
    expect(screen.getByRole("textbox", { name: /Kiasi/ })).toHaveFocus();
  });
});
