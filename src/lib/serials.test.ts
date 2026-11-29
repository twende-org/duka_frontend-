import { describe, expect, it } from "vitest";
import type { ProductSerial } from "@/types";
import { parseImeiGroups, quantityAfterDeviceScan, serialCodes, serialImeis, toSerialItems } from "./serials";

const dualSim: ProductSerial = {
  id: "unit-1",
  shopId: "shop-1",
  productId: "product-1",
  imeiNumber: "356938035643809",
  additionalImeiNumbers: ["490154203237518", "356938035643809"],
  serialNumber: "SN-42",
  status: "in_stock",
};

describe("physical device identifiers", () => {
  it("keeps every IMEI on one phone without counting duplicates", () => {
    expect(serialImeis(dualSim)).toEqual(["356938035643809", "490154203237518"]);
    expect(serialCodes(dualSim)).toEqual(["356938035643809", "490154203237518", "SN-42"]);
  });

  it("turns each IMEI group into one stock item", () => {
    expect(toSerialItems([
      ["356938035643809", "490154203237518"],
      ["356938035643810"],
    ])).toEqual([
      {
        imeiNumber: "356938035643809",
        additionalImeiNumbers: ["490154203237518"],
      },
      { imeiNumber: "356938035643810" },
    ]);
  });

  it("reads one pasted line as one phone", () => {
    const groups = parseImeiGroups(
      "356938035643809 490154203237518\r\n\r\n356938035643810, 490154203237519"
    );
    expect(groups).toEqual([
      ["356938035643809", "490154203237518"],
      ["356938035643810", "490154203237519"],
    ]);
    expect(groups).toHaveLength(2);
  });

  it("drops blank and repeated codes without merging phones", () => {
    expect(parseImeiGroups("11111111 11111111 ;\n22222222\n")).toEqual([
      ["11111111"],
      ["22222222"],
    ]);
  });

  it("fills unassigned cart slots before increasing quantity", () => {
    expect(quantityAfterDeviceScan(2, 0)).toBe(2);
    expect(quantityAfterDeviceScan(2, 1)).toBe(2);
    expect(quantityAfterDeviceScan(2, 2)).toBe(3);
  });
});
