import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useState } from "react";
import { I18nProvider } from "@/lib/i18n";
import { Field, FieldGrid, FormSection } from "./Field";

const withI18n = (ui: React.ReactElement) => render(<I18nProvider>{ui}</I18nProvider>);

describe("Field", () => {
  it("ties the label to the control so tapping the name focuses the box", () => {
    withI18n(
      <Field id="product-name" label="Jina la bidhaa">
        <input data-testid="ctl" />
      </Field>,
    );
    expect(screen.getByLabelText("Jina la bidhaa")).toHaveAttribute("data-testid", "ctl");
  });

  it("points the control at its own error and says it is invalid", () => {
    withI18n(
      <Field id="selling" label="Bei ya kuuza" error="Weka bei ya kuuza kubwa kuliko sifuri">
        <input data-testid="ctl" />
      </Field>,
    );
    const ctl = screen.getByTestId("ctl");
    expect(ctl).toHaveAttribute("aria-invalid", "true");
    expect(ctl).toHaveAttribute("aria-describedby", "selling-error");
    expect(screen.getByRole("status")).toHaveTextContent("Weka bei ya kuuza");
  });

  it("keeps the error line mounted while clean so a message cannot shove the next field down", () => {
    withI18n(
      <form>
        <Field id="a" label="A">
          <input data-testid="first" />
        </Field>
        <input data-testid="second" />
      </form>,
    );
    const before = screen.getByRole("status");
    expect(before).toBeInTheDocument();
    expect(screen.getByTestId("second")).toBeInTheDocument();
  });

  it("reads the hint out loud instead of leaving it as small print nobody finds", () => {
    withI18n(
      <Field id="moq" label="Kiwango cha chini" hint="Rejareja huanzia hapa">
        <input data-testid="ctl" />
      </Field>,
    );
    expect(screen.getByTestId("ctl")).toHaveAttribute("aria-describedby", "moq-hint");
  });

  it("marks a required field in words, not only with an asterisk", () => {
    withI18n(
      <Field id="name" label="Jina" required>
        <input />
      </Field>,
    );
    expect(screen.getByText("(inahitajika)")).toBeInTheDocument();
    expect(screen.getByLabelText(/Jina/)).toBeInTheDocument();
  });

  it("leaves a control the caller already wired alone", () => {
    withI18n(
      <Field id="unit" label="Kipimo" wire={false}>
        <button id="unit" data-testid="trigger">
          Kipande
        </button>
      </Field>,
    );
    expect(screen.getByTestId("trigger")).toHaveAttribute("id", "unit");
  });
});

describe("FieldGrid", () => {
  it("stacks two-up fields on a phone instead of cutting prices in half", () => {
    const { container } = withI18n(
      <FieldGrid cols={2}>
        <input aria-label="a" />
        <input aria-label="b" />
      </FieldGrid>,
    );
    const grid = container.firstElementChild as HTMLElement;
    expect(grid.className).toContain("grid-cols-1");
    expect(grid.className).toContain("sm:grid-cols-[repeat(2,minmax(0,1fr))]");
  });

  it("never puts three number fields side by side below a tablet", () => {
    const { container } = withI18n(
      <FieldGrid cols={3}>
        <input aria-label="a" />
      </FieldGrid>,
    );
    const grid = container.firstElementChild as HTMLElement;
    expect(grid.className).toContain("lg:grid-cols-[repeat(3,minmax(0,1fr))]");
    expect(grid.className).not.toMatch(/(^|\s)grid-cols-3/);
  });
});

describe("FormSection", () => {
  function Section(props: Partial<React.ComponentProps<typeof FormSection>> = {}) {
    return (
      <FormSection id="extra" title="Ziada" collapsible defaultOpen={false} {...props}>
        <input aria-label="SKU" />
      </FormSection>
    );
  }

  it("opens an optional section on request", () => {
    withI18n(<Section />);
    expect(screen.queryByLabelText("SKU")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByLabelText("SKU")).toBeInTheDocument();
    expect(screen.getByRole("button", { expanded: true })).toBeInTheDocument();
  });

  it("forces itself open when the field it is hiding fails validation", () => {
    const { rerender } = render(
      <I18nProvider>
        <Section errorCount={0} />
      </I18nProvider>,
    );
    expect(screen.queryByLabelText("SKU")).not.toBeInTheDocument();
    rerender(
      <I18nProvider>
        <Section errorCount={1} />
      </I18nProvider>,
    );
    expect(screen.getByLabelText("SKU")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
  });

  it("stays open when it holds something the rep must fill", () => {
    withI18n(
      <FormSection id="prices" title="Bei & Stoo">
        <input aria-label="Bei" />
      </FormSection>,
    );
    expect(screen.getByLabelText("Bei")).toBeInTheDocument();
    expect(screen.queryByRole("button", { expanded: true })).not.toBeInTheDocument();
  });
});

describe("Field with state", () => {
  function Typed() {
    const [value, setValue] = useState("");
    return (
      <Field id="brand" label="Brand" error={value.length > 20 ? "Ndefu" : undefined}>
        <input value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
    );
  }

  it("keeps typing free and only reports afterwards", () => {
    withI18n(<Typed />);
    const box = screen.getByLabelText("Brand");
    fireEvent.change(box, { target: { value: "Moto g30 power plus x" } });
    expect((box as HTMLInputElement).value).toBe("Moto g30 power plus x");
    expect(screen.getByRole("status")).toHaveTextContent("Ndefu");
  });
});
