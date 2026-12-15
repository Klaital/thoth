import { expect, test } from "vitest";
import { cardFilterQuery, EMPTY_CARD_FILTERS, isPrice, parseSetQuery } from "./CardFilterBar";

test("parseSetQuery splits a set code from a collector number", () => {
  expect(parseSetQuery("MH2 259")).toEqual({ setCode: "MH2", collectorNumber: "259" });
  expect(parseSetQuery(" mh2 #259 ")).toEqual({ setCode: "mh2", collectorNumber: "259" });
  expect(parseSetQuery("mh2#259a")).toEqual({ setCode: "mh2", collectorNumber: "259a" });
  expect(parseSetQuery("TRK")).toEqual({ setCode: "TRK", collectorNumber: "" });
  expect(parseSetQuery("#42")).toEqual({ setCode: "", collectorNumber: "42" });
  expect(parseSetQuery("")).toEqual({ setCode: "", collectorNumber: "" });
});

test("isPrice accepts dollar amounts only", () => {
  for (const ok of ["1", "1.", "4.99", ".5", "10.0"]) expect(isPrice(ok)).toBe(true);
  for (const bad of ["", ".", "-1", "1.999", "$1", "abc"]) expect(isPrice(bad)).toBe(false);
});

test("cardFilterQuery leaves out filters that can't apply yet", () => {
  expect(cardFilterQuery(EMPTY_CARD_FILTERS)).toBe("");
  expect(cardFilterQuery({ ...EMPTY_CARD_FILTERS, name: "a", min: "x", max: "2" })).toBe("maxPriceUsd=2");
});
