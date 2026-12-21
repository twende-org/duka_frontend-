import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CatalogWordForm } from "./CatalogWordForm";

/**
 * Naming a shelf is the one act in curation that changes every merchant's shop, so the
 * control has to make the two-name rule impossible to miss.
 *
 * The pair is not decoration: the Swahili string is the pill a merchant reads, the English
 * one is the key their own shelf row is filed under when staff tap a product in. This file
 * pins the three ways a lead could still get it wrong — filing half a pair, mistaking Enter
 * for "file the product", and reading a refusal that landed somewhere other than the box
 * that caused it.
 */
vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, lang: "sw" }),
}));

function renderForm(overrides = {}) {
  const props = {
    value: { name: "", nameSw: "" },
    errors: {},
    onChange: vi.fn(),
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
  render(<CatalogWordForm {...props} />);
  return props;
}

const add = () => screen.getByRole("button", { name: "admin.catalogAddWordSave" });

describe("CatalogWordForm", () => {
  it("refuses to file a word holding only one of its two names", () => {
    const { rerender } = render(<CatalogWordForm value={{ name: "Vehicle Parts", nameSw: "" }}
      onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(add()).toBeDisabled();

    rerender(<CatalogWordForm value={{ name: "", nameSw: "Vipuri vya Gari" }}
      onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(add()).toBeDisabled();

    rerender(<CatalogWordForm value={{ name: "  ", nameSw: "   " }}
      onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(add()).toBeDisabled();

    rerender(<CatalogWordForm value={{ name: "Vehicle Parts", nameSw: "Vipuri vya Gari" }}
      onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(add()).not.toBeDisabled();
  });

  it("shows the pill exactly as a merchant will read it", () => {
    const { container } = render(
      <CatalogWordForm value={{ name: "Vehicle Parts", nameSw: "Vipuri vya Gari" }}
        onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(container.textContent).toContain("Vipuri vya Gari (Vehicle Parts)");
  });

  it("leaves the missing half visible instead of hiding it", () => {
    // A preview that quietly drops the parentheses reads as finished work. The gap is the
    // thing that makes a lead type the English key before pressing the button.
    const { rerender, container } = render(
      <CatalogWordForm value={{ name: "", nameSw: "Vipuri vya Gari" }}
        onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(container.textContent).toContain("Vipuri vya Gari (—)");

    rerender(<CatalogWordForm value={{ name: "Vehicle Parts", nameSw: "" }}
      onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(container.textContent).toContain("Vehicle Parts");
    expect(container.textContent).not.toContain("()");
  });

  it("files the word on Enter without submitting the product row around it", () => {
    const rowSubmitted = vi.fn();
    const onSubmit = vi.fn();
    render(
      <form onSubmit={rowSubmitted}>
        <CatalogWordForm value={{ name: "Vehicle Parts", nameSw: "Vipuri vya Gari" }}
          onChange={vi.fn()} onSubmit={onSubmit} onCancel={vi.fn()} />
      </form>,
    );

    fireEvent.keyDown(screen.getByLabelText("admin.catalogAddWordSw"), { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(rowSubmitted).not.toHaveBeenCalled();
  });

  it("holds Enter when the pair is unfinished", () => {
    const onSubmit = vi.fn();
    render(<CatalogWordForm value={{ name: "Vehicle Parts", nameSw: "" }}
      onChange={vi.fn()} onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.keyDown(screen.getByLabelText("admin.catalogAddWordEn"), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("returns a refusal to the box that caused it", () => {
    renderForm({ errors: { nameSw: "needs its Swahili label" } });
    const swahili = screen.getByLabelText("admin.catalogAddWordSw");
    expect(swahili.parentElement?.textContent).toContain("needs its Swahili label");
    expect(screen.getByLabelText("admin.catalogAddWordEn").parentElement?.textContent)
      .not.toContain("needs its Swahili label");
  });

  it("stops asking while the word is being filed", () => {
    renderForm({ busy: true, value: { name: "Vehicle Parts", nameSw: "Vipuri vya Gari" } });
    expect(screen.getByLabelText("admin.catalogAddWordSw")).toBeDisabled();
    expect(add()).toBeDisabled();
  });

  it("asks for both names while either box is empty", () => {
    const { container, rerender } = render(
      <CatalogWordForm value={{ name: "Vehicle Parts", nameSw: "" }}
        onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(container.textContent).toContain("admin.catalogAddWordNeedsBoth");

    rerender(<CatalogWordForm value={{ name: "Vehicle Parts", nameSw: "Vipuri vya Gari" }}
      onChange={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(container.textContent).not.toContain("admin.catalogAddWordNeedsBoth");
  });

  it("hands cancel back to the page instead of clearing itself", () => {
    const props = renderForm();
    fireEvent.click(screen.getByRole("button", { name: "admin.catalogCancel" }));
    expect(props.onCancel).toHaveBeenCalledTimes(1);
  });
});
