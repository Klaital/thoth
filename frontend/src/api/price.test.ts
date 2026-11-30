import { describe, expect, it } from "vitest";
import { formatUsd, parsePrice, unitPriceUsd } from "./price";

const prices = JSON.stringify({ usd: "1.50", usd_foil: "4.25", usd_etched: null, eur: "1.10" });

describe("unitPriceUsd", () => {
  it("picks the key matching the finish", () => {
    expect(unitPriceUsd(prices, "FOIL_TREATMENT_NONFOIL")).toBe(1.5);
    expect(unitPriceUsd(prices, "FOIL_TREATMENT_FOIL")).toBe(4.25);
  });

  it("returns null for a null price", () => {
    expect(unitPriceUsd(prices, "FOIL_TREATMENT_ETCHED")).toBeNull();
  });

  it("returns null for missing or malformed JSON", () => {
    expect(unitPriceUsd(undefined, "FOIL_TREATMENT_NONFOIL")).toBeNull();
    expect(unitPriceUsd("", "FOIL_TREATMENT_NONFOIL")).toBeNull();
    expect(unitPriceUsd("{not json", "FOIL_TREATMENT_NONFOIL")).toBeNull();
  });
});

describe("parsePrice", () => {
  it("parses decimals and rejects junk", () => {
    expect(parsePrice("0.29")).toBe(0.29);
    expect(parsePrice("abc")).toBeNull();
    expect(parsePrice(undefined)).toBeNull();
    expect(parsePrice("")).toBeNull();
  });
});

describe("formatUsd", () => {
  it("formats as dollars with two decimals and grouping", () => {
    expect(formatUsd(3.2)).toBe("$3.20");
    expect(formatUsd(1234.5)).toBe("$1,234.50");
    expect(formatUsd(0)).toBe("$0.00");
  });
});
