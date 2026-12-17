import { describe, expect, it } from "vitest";
import { ApiError } from "./errors";
import { fieldErrorsOf, generalErrorOf } from "./fieldErrors";

/**
 * DRF is inconsistent about where it puts a refusal, and the forms used to show whichever shape they
 * happened to expect. These two readers are the only channel a server error travels through now.
 */
describe("fieldErrorsOf", () => {
  it("reads per-field messages into the field's own channel", () => {
    const err = new ApiError("Conflict", { status: 400, data: { selling_price: ["Must be greater than cost."], name: "" } });
    expect(fieldErrorsOf(err)).toEqual({ selling_price: "Must be greater than cost." });
  });

  it("keeps the first message when a field has several", () => {
    const err = new ApiError("Bad", { status: 400, data: { barcode: ["Already used by this shop.", "Too short."] } });
    expect(fieldErrorsOf(err).barcode).toBe("Already used by this shop.");
  });

  it("leaves the whole-body message out of the field map", () => {
    const err = new ApiError("Bad", { status: 400, data: { detail: "Neno hili liko tayari kwenye duka hili." } });
    expect(fieldErrorsOf(err)).toEqual({});
    expect(generalErrorOf(err)).toBe("Neno hili liko tayari kwenye duka hili.");
  });

  it("says nothing rather than crashing on a non-field failure", () => {
    expect(fieldErrorsOf(new Error("network"))).toEqual({});
    expect(fieldErrorsOf(undefined)).toEqual({});
    expect(generalErrorOf(new Error("network"))).toBe("");
  });
});
