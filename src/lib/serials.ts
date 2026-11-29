import type { ProductSerial } from "@/types";

export interface SerialDeviceInput {
  imeiNumber: string;
  additionalImeiNumbers?: string[];
  serialNumber?: string;
  notes?: string;
}

export function serialImeis(unit: Pick<ProductSerial, "imeiNumber" | "additionalImeiNumbers">): string[] {
  const seen = new Set<string>();
  for (const value of [unit.imeiNumber, ...(unit.additionalImeiNumbers || [])]) {
    const code = value.trim();
    if (code) seen.add(code);
  }
  return [...seen];
}

export function serialCodes(unit: ProductSerial): string[] {
  const seen = new Set(serialImeis(unit));
  if (unit.serialNumber.trim()) seen.add(unit.serialNumber.trim());
  return [...seen];
}

export function quantityAfterDeviceScan(quantity: number, assignedDevices: number): number {
  return assignedDevices < quantity ? quantity : quantity + 1;
}

export function toSerialItems(groups: string[][]): SerialDeviceInput[] {
  return groups.map((group) => {
    const imeis = [...new Set(group.map((value) => value.trim()).filter(Boolean))];
    return {
      imeiNumber: imeis[0] || "",
      ...(imeis.length > 1 ? { additionalImeiNumbers: imeis.slice(1) } : {}),
    };
  });
}

export function parseImeiGroups(raw: string): string[][] {
  return raw.split(/\r?\n/).map((line) => {
    const seen = new Set<string>();
    return line.split(/[\s,;]+/).map((value) => value.trim()).filter((value) => {
      if (!value || seen.has(value)) return false;
      seen.add(value);
      return true;
    });
  }).filter((group) => group.length > 0);
}
