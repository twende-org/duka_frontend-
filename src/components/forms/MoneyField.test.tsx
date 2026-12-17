import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useState } from "react";
import { I18nProvider } from "@/lib/i18n";
import { MoneyField, NumberField, amountValue, groupNumber, sanitizeAmount } from "./MoneyField";

function Harness({ start = "" }: { start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <I18nProvider>
      <MoneyField id="buy" label="Bei ya kununulia" value={value} onValueChange={setValue} />
      <output data-testid="canonical">{value}</output>
    </I18nProvider>
  );
}

describe("MoneyField", () => {
  it("groups thousands so a seven-figure price can be read back", () => {
    render(<Harness start="1250000" />);
    expect(screen.getByLabelText("Bei ya kununulia")).toHaveValue("1,250,000");
  });

  it("shows what was typed while the box has focus, not a re-flowed number", () => {
    render(<Harness start="1250000" />);
    const box = screen.getByLabelText("Bei ya kununulia");
    fireEvent.focus(box);
    expect(box).toHaveValue("1250000");
    fireEvent.blur(box);
    expect(box).toHaveValue("1,250,000");
  });

  it("keeps an empty box empty instead of writing a zero price into the shop", () => {
    render(<Harness />);
    const box = screen.getByLabelText("Bei ya kununulia");
    fireEvent.change(box, { target: { value: "0" } });
    fireEvent.change(box, { target: { value: "" } });
    expect(screen.getByTestId("canonical")).toHaveTextContent("");
    expect(box).toHaveValue("");
  });

  it("takes a pasted price with commas and stores the plain number", () => {
    render(<Harness />);
    const box = screen.getByLabelText("Bei ya kununulia");
    fireEvent.change(box, { target: { value: "1,250,000" } });
    expect(screen.getByTestId("canonical")).toHaveTextContent("1250000");
  });

  it("drops letters the keyboard sent without refusing the rest of the typing", () => {
    render(<Harness />);
    const box = screen.getByLabelText("Bei ya kununulia");
    fireEvent.change(box, { target: { value: "TZS 25 00" } });
    expect(screen.getByTestId("canonical")).toHaveTextContent("2500");
  });

  it("opens the decimal keypad, not a text one", () => {
    render(<Harness />);
    expect(screen.getByLabelText("Bei ya kununulia")).toHaveAttribute("inputmode", "decimal");
  });

  it("keeps a quantity field ungrouped and whole", () => {
    function Qty() {
      const [value, setValue] = useState("");
      return (
        <I18nProvider>
          <NumberField id="qty" label="Kiasi" value={value} onValueChange={setValue} />
          <output data-testid="v">{value}</output>
        </I18nProvider>
      );
    }
    render(<Qty />);
    const box = screen.getByLabelText("Kiasi");
    fireEvent.change(box, { target: { value: "12.5" } });
    expect(screen.getByTestId("v")).toHaveTextContent("12.5");
    fireEvent.change(box, { target: { value: "abc" } });
    expect(screen.getByTestId("v")).toHaveTextContent("");
  });
});

describe("number helpers", () => {
  it("groups without inventing digits", () => {
    expect(groupNumber("1250000")).toBe("1,250,000");
    expect(groupNumber("1250.2")).toBe("1,250.2");
    expect(groupNumber("")).toBe("");
  });

  it("reads back what it wrote", () => {
    expect(amountValue("1,250.50")).toBe(1250.5);
    expect(amountValue("")).toBe(0);
    expect(amountValue("nonsense")).toBe(0);
  });

  it("sanitises a paste that arrives already formatted", () => {
    expect(sanitizeAmount("TZS 1,250,000")).toBe("1250000");
  });
});
