import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CatalogDetailFields, CatalogWordFieldsEditor, VariantChips, type TFunction,
} from "./CatalogDetailFields";
import type { CatalogField } from "@/lib/api/domains/catalogCurator";

/**
 * The chip rail asks the catalogue what it already files, so only that read is stood in for. The
 * rest of the module stays real: FIELD_TYPES and the bounds the editor checks itself are part of what
 * these tests are about.
 */
const rail = vi.hoisted(() => ({
  offered: [] as { value: string; count: number }[],
  reads: [] as string[],
  kinds: [] as string[],
  sections: [] as (string | undefined)[],
  error: false,
}));

vi.mock("@/lib/api/domains/catalogCurator", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/domains/catalogCurator")>()),
  fetchCatalogVariants: vi.fn(async (input: { kind: string; q?: string; section?: string }) => {
    rail.reads.push(input.q ?? "");
    rail.kinds.push(input.kind);
    rail.sections.push(input.section);
    if (rail.error) throw new Error("offline");
    return rail.offered;
  }),
}));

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

/** A question no one has shaped yet — the state every shelf on production is in today. */
const originText: CatalogField = { key: "origin", sw: "Chimbuko", en: "Origin", required: false };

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

  it("hands the shelf the shape a lead taps, with a keyboard a phone can use", () => {
    const onSave = vi.fn();
    render(
      <CatalogWordFieldsEditor
        wordName="Cooking Oil" initial={[packChoice]} ownFields
        onSave={onSave} onReset={vi.fn()} onCancel={vi.fn()} t={t}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^admin.catalogWordFieldsShape/ }));
    fireEvent.click(screen.getByRole("button", { name: "admin.catalogWordTypeDate" }));
    fireEvent.click(screen.getByText("admin.catalogWordFieldsSave"));

    // The date shape buys the phone's wheel and needs no list of its own.
    expect(onSave).toHaveBeenCalledWith([
      expect.objectContaining({ key: "pack_type", type: "date" }),
    ]);
  });

  it("drops the keys a new shape cannot use", () => {
    const onSave = vi.fn();
    render(
      <CatalogWordFieldsEditor
        wordName="Cooking Oil" initial={shaped} ownFields
        onSave={onSave} onReset={vi.fn()} onCancel={vi.fn()} t={t}
      />,
    );
    const [volumeRow, packRow] = screen.getAllByRole("button", { name: /^admin.catalogWordFieldsShape/ });

    fireEvent.click(volumeRow);
    fireEvent.click(screen.getByRole("button", { name: "admin.catalogWordTypeChoice" }));
    fireEvent.click(packRow);
    fireEvent.click(screen.getByRole("button", { name: "admin.catalogWordTypeMeasure" }));
    fireEvent.click(screen.getByText("admin.catalogWordFieldsSave"));

    const saved = onSave.mock.calls[0][0] as CatalogField[];
    // "litre" was printed because the shape was a measure, and the two words were a choice's
    // list. Left on the row they wake up again the next time the question is set back to that
    // shape, so a shelf ends up answering a question nobody asked.
    expect(saved[0]).toMatchObject({ key: "volume", type: "choice", unit: "" });
    expect(saved[0].options ?? []).toEqual([]);
    expect(saved[1]).toMatchObject({ key: "pack_type", type: "measure", options: [] });
  });

  it("lets a lead move a measure only onto the units the till already knows", () => {
    const onSave = vi.fn();
    render(
      <CatalogWordFieldsEditor
        wordName="Cooking Oil" initial={shaped} ownFields
        onSave={onSave} onReset={vi.fn()} onCancel={vi.fn()} t={t}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /^admin.catalogWordFieldsShape/ })[0]);
    // A unit a lead could type is a unit the merchant's form renders as a blank dropdown.
    expect(screen.queryByRole("textbox", { name: /admin.catalogWordFieldsUnit/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ctn" }));
    fireEvent.click(screen.getByText("admin.catalogWordFieldsSave"));

    const [volume] = onSave.mock.calls[0][0] as CatalogField[];
    expect(volume).toMatchObject({ type: "measure", unit: "ctn" });
  });

  it("will not add a choice word the shelf already says", () => {
    render(
      <CatalogWordFieldsEditor
        wordName="Cooking Oil" initial={[packChoice]} ownFields
        onSave={vi.fn()} onReset={vi.fn()} onCancel={vi.fn()} t={t}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^admin.catalogWordFieldsShape/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "admin.catalogWordFieldsOptionNew" }), {
      target: { value: "bottle" },
    });

    // Two spellings of one word is how a shelf ends up with a picker nobody can match.
    expect(screen.getByRole("button", { name: "admin.catalogWordFieldsAddOption" })).toBeDisabled();
  });

  it("says so when two questions share one name", () => {
    render(
      <CatalogWordFieldsEditor
        wordName="Cooking Oil"
        initial={[packChoice, { ...packChoice, sw: "Kifurushi" }]}
        ownFields onSave={vi.fn()} onReset={vi.fn()} onCancel={vi.fn()} t={t}
      />,
    );
    expect(screen.getByText(/admin.catalogWordFieldsDupeKeys/)).toBeInTheDocument();
  });

  it("opens the shape panel on a question a lead has just added", () => {
    render(
      <CatalogWordFieldsEditor
        wordName="Cooking Oil" initial={[packChoice]} ownFields
        onSave={vi.fn()} onReset={vi.fn()} onCancel={vi.fn()} t={t}
      />,
    );
    fireEvent.click(screen.getByText("admin.catalogWordFieldsAdd"));
    expect(screen.getAllByRole("button", { name: /^admin.catalogWordFieldsShape/ })[1])
      .toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "admin.catalogWordTypeMeasure" })).toBeInTheDocument();
  });

  it("carries a lead's example down to the typist's box", () => {
    const onSave = vi.fn();
    const editor = render(
      <CatalogWordFieldsEditor
        wordName="Cooking Oil" initial={[originText]} ownFields
        onSave={onSave} onReset={vi.fn()} onCancel={vi.fn()} t={t}
      />,
    );
    // Untouched, an unshaped question reads as plain text rather than a half-set shape.
    expect(screen.getByRole("button", { name: /^admin.catalogWordFieldsShape/ }))
      .toHaveTextContent("admin.catalogWordTypeText");

    fireEvent.click(screen.getByRole("button", { name: /^admin.catalogWordFieldsShape/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "admin.catalogWordFieldsHint" }), {
      target: { value: "kartoni: 24 x 500ml" },
    });
    fireEvent.click(screen.getByText("admin.catalogWordFieldsSave"));
    const fields = onSave.mock.calls[0][0] as CatalogField[];
    editor.unmount();

    render(<CatalogDetailFields fields={fields} values={{}} onChange={vi.fn()} t={t} />);
    expect(screen.getByRole("textbox", { name: /Chimbuko/ }))
      .toHaveAttribute("placeholder", "kartoni: 24 x 500ml");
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

describe("VariantChips", () => {
  /**
   * The chips are the door the whole rule hangs on: a typist who cannot type three sizes
   * onto one row goes back to filing three rows, and every shop inherits the split.
   */
  it("turns a pasted run out of a price list into one chip per size", () => {
    const onChange = vi.fn();
    render(<VariantChips kind="size" values={[]} onChange={onChange} t={t} />);
    fireEvent.change(screen.getByRole("textbox", { name: "admin.catalogVariantAddSize" }), {
      target: { value: " 20L, 30L · 50L " },
    });
    fireEvent.click(screen.getByRole("button", { name: "admin.catalogVariantAddSize" }));
    expect(onChange).toHaveBeenCalledWith([
      { value: "20L", barcode: "" }, { value: "30L", barcode: "" }, { value: "50L", barcode: "" },
    ]);
  });

  it("keeps a size already on the row from being typed twice", () => {
    const onChange = vi.fn();
    render(
      <VariantChips kind="size" values={[{ value: "20L", barcode: "" }]} onChange={onChange} t={t} />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "admin.catalogVariantAddSize" }), {
      target: { value: "20l" },
    });
    expect(screen.getByRole("button", { name: "admin.catalogVariantAddSize" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "admin.catalogVariantAddSize" }),
      { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("takes a size back off the row when its chip is tapped", () => {
    const onChange = vi.fn();
    render(
      <VariantChips kind="size"
        values={[{ value: "20L", barcode: "" }, { value: "30L", barcode: "" }]}
        onChange={onChange} t={t} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "admin.catalogVariantDrop: 30L" }));
    expect(onChange).toHaveBeenCalledWith([{ value: "20L", barcode: "" }]);
  });

  it("hangs a code on the size that carries it, and opens on its own when one exists", () => {
    const onChange = vi.fn();
    render(
      <VariantChips kind="size"
        values={[{ value: "20L", barcode: "6001234567899" }, { value: "30L", barcode: "" }]}
        onChange={onChange} t={t} />,
    );
    // A row filed with codes shows them without another tap, or the lead cannot check them.
    expect(screen.getByRole("textbox", { name: "20L — admin.catalogVariantCodes" }))
      .toHaveValue("6001234567899");
    fireEvent.change(screen.getByRole("textbox", { name: "30L — admin.catalogVariantCodes" }), {
      target: { value: "6001234567900" },
    });
    expect(onChange).toHaveBeenCalledWith([
      { value: "20L", barcode: "6001234567899" }, { value: "30L", barcode: "6001234567900" },
    ]);
  });

  it("stops at the server's twelve and says so", () => {
    const twelve = Array.from({ length: 12 }, (_, i) => ({ value: `${i + 1}L`, barcode: "" }));
    render(<VariantChips kind="size" values={twelve} onChange={vi.fn()} t={t} />);
    expect(screen.getByRole("textbox", { name: "admin.catalogVariantAddSize" })).toBeDisabled();
    expect(screen.getByText("admin.catalogVariantMax")).toBeInTheDocument();
  });
});

describe("VariantChips taps the sizes this vertical already files", () => {
  /**
   * A size written four ways is four stock lines in every shop that tapped the row in, so the box
   * shows what is filed — but only while it is open. A desk card holding twelve of these must not fire
   * twelve reads nobody is looking at, and a rail that hid the typed box would be worse than none.
   */
  beforeEach(() => {
    rail.offered = [];
    rail.reads = [];
    rail.kinds = [];
    rail.sections = [];
    rail.error = false;
  });

  it("offers a filed size once the box is open and puts it on the row", async () => {
    rail.offered = [{ value: "30L", count: 4 }, { value: "50L", count: 1 }];
    const onChange = vi.fn();
    render(<VariantChips kind="size" values={[]} onChange={onChange} t={t} section="food" />);

    fireEvent.focus(screen.getByRole("textbox", { name: "admin.catalogVariantAddSize" }));
    fireEvent.click(await screen.findByRole("button", { name: "30L" }));

    expect(onChange).toHaveBeenCalledWith([{ value: "30L", barcode: "" }]);
    expect(rail.sections).toContain("food");
    expect(screen.getByText("admin.catalogVariantSuggestSizes")).toBeInTheDocument();
  });

  it("asks for colours when the colour box is the one open", async () => {
    rail.offered = [{ value: "Blue", count: 2 }];
    render(<VariantChips kind="colour" values={[]} onChange={vi.fn()} t={t} />);

    fireEvent.focus(screen.getByRole("textbox", { name: "admin.catalogVariantAddColour" }));
    await screen.findByRole("button", { name: "Blue" });

    expect(rail.kinds).toEqual(["colour"]);
    expect(screen.getByText("admin.catalogVariantSuggestColours")).toBeInTheDocument();
  });

  it("keeps a size already on the row out of the rail", async () => {
    rail.offered = [{ value: "20L", count: 9 }, { value: "50L", count: 1 }];
    render(
      <VariantChips kind="size" values={[{ value: "20L", barcode: "" }]} onChange={vi.fn()} t={t} />,
    );

    fireEvent.focus(screen.getByRole("textbox", { name: "admin.catalogVariantAddSize" }));
    await screen.findByRole("button", { name: "50L" });

    // The chip itself is not a tap target, so a second 20L would have to come from this rail.
    expect(screen.queryByRole("button", { name: "20L" })).toBeNull();
  });

  it("narrows with the letters typed, so the rail keeps up with a thumb", async () => {
    rail.offered = [{ value: "60L", count: 1 }];
    render(<VariantChips kind="size" values={[]} onChange={vi.fn()} t={t} />);

    const box = screen.getByRole("textbox", { name: "admin.catalogVariantAddSize" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "6" } });

    await waitFor(() => expect(rail.reads[rail.reads.length - 1]).toBe("6"));
  });

  it("stays quiet until a box is open", async () => {
    render(<VariantChips kind="size" values={[]} onChange={vi.fn()} t={t} />);
    // A shelf dialog mounts a pair of these per photo, so a read on mount is a request per card
    // before anybody has looked at it. Longer than either delay the effect can be waiting on.
    await new Promise((next) => { setTimeout(next, 350); });
    expect(rail.reads).toEqual([]);
  });

  it("leaves the typed box working when the read fails", async () => {
    rail.error = true;
    const onChange = vi.fn();
    render(<VariantChips kind="size" values={[]} onChange={onChange} t={t} />);

    const box = screen.getByRole("textbox", { name: "admin.catalogVariantAddSize" });
    fireEvent.focus(box);
    await waitFor(() => expect(rail.reads.length).toBeGreaterThan(0));
    expect(screen.queryByText("admin.catalogVariantSuggestSizes")).toBeNull();

    fireEvent.change(box, { target: { value: "40L" } });
    fireEvent.click(screen.getByRole("button", { name: "admin.catalogVariantAddSize" }));
    expect(onChange).toHaveBeenCalledWith([{ value: "40L", barcode: "" }]);
  });
});
