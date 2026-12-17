import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { BarcodeField } from "./BarcodeField";

function withClipboard(readText?: () => Promise<string>) {
  Object.defineProperty(navigator, "clipboard", {
    value: readText ? { readText } : undefined,
    configurable: true,
  });
}

afterEach(() => {
  withClipboard(undefined);
  vi.restoreAllMocks();
});

describe("BarcodeField", () => {
  it("puts scan and paste on the same line as the box", () => {
    withClipboard(async () => "123");
    render(
      <I18nProvider>
        <BarcodeField id="code" label="Barcode" value="" onValueChange={() => {}} onScan={() => {}} />
      </I18nProvider>,
    );
    const row = screen.getByLabelText("Barcode").parentElement as HTMLElement;
    expect(row).toContainElement(screen.getByRole("button", { name: "Scan kode" }));
    expect(row).toContainElement(screen.getByRole("button", { name: "Bandika" }));
  });

  it("counts an EAN-13 as it is typed without refusing the code", () => {
    const seen: string[] = [];
    const { rerender } = render(
      <I18nProvider>
        <BarcodeField
          id="code"
          label="Barcode"
          value="600123"
          expectedLength={13}
          onValueChange={(v) => seen.push(v)}
        />
      </I18nProvider>,
    );
    expect(screen.getByLabelText("Barcode")).toHaveAttribute("aria-describedby", "code-hint");
    expect(screen.getByText("6/13")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Barcode"), { target: { value: "XYZ 6001234567890" } });
    expect(seen).toEqual(["XYZ 6001234567890"]);
    rerender(
      <I18nProvider>
        <BarcodeField id="code" label="Barcode" value="XYZ 6001234567890" expectedLength={13} onValueChange={() => {}} />
      </I18nProvider>,
    );
    expect(screen.getByText("13/13")).toBeInTheDocument();
  });

  it("opens the numeric keypad", () => {
    render(
      <I18nProvider>
        <BarcodeField id="code" label="Barcode" value="" onValueChange={() => {}} />
      </I18nProvider>,
    );
    expect(screen.getByLabelText("Barcode")).toHaveAttribute("inputmode", "numeric");
  });

  it("fills the box from a paste", async () => {
    const seen: string[] = [];
    withClipboard(async () => " 6001234567892\n");
    render(
      <I18nProvider>
        <BarcodeField id="code" label="Barcode" value="" onValueChange={(v) => seen.push(v)} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Bandika" }));
    await waitFor(() => expect(seen).toEqual(["6001234567892"]));
  });

  it("says out loud when the browser refuses a paste, and leaves the box to type in", async () => {
    withClipboard(async () => {
      throw new Error("denied");
    });
    render(
      <I18nProvider>
        <BarcodeField id="code" label="Barcode" value="" onValueChange={() => {}} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Bandika" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Browser imezuia kubandika"),
    );
    expect(screen.getByLabelText("Barcode")).toBeEnabled();
  });

  it("offers no paste button where the browser has no clipboard", () => {
    render(
      <I18nProvider>
        <BarcodeField id="code" label="Barcode" value="" onValueChange={() => {}} />
      </I18nProvider>,
    );
    expect(screen.queryByRole("button", { name: "Bandika" })).not.toBeInTheDocument();
  });
});
