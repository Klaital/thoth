import { expect, test } from "vitest";
import { filterRows } from "./SetsPage";

const row = (code: string, setType: string, owned: number, base: number, releasedAt: string, digital = false) => ({
  set: { code, name: code.toUpperCase() + " Set", setType, releasedAt, digital },
  completion: { setCode: code, ownedBase: owned, baseTotal: base, ownedPrintings: owned },
});

const rows = [
  row("old", "expansion", 10, 100, "2001-01-01"),
  row("new", "core", 50, 100, "2024-01-01"),
  row("emp", "expansion", 0, 100, "2023-01-01"),
  row("tok", "token", 3, 10, "2024-01-01"),
  row("art", "alchemy", 5, 10, "2022-01-01", true),
  row("unk", "", 1, 0, "2000-01-01"), // not synced yet: type unknown
];
const base = { query: "", showEmpty: false, allTypes: false, sort: "release" as const };
const codes = (f: Parameters<typeof filterRows>[1]) => filterRows(rows, f).map((r) => r.set.code);

test("by default hides empty sets, non-main set types and digital sets, newest first", () => {
  expect(codes(base)).toEqual(["new", "old", "unk"]);
});

test("toggles reveal empty sets and other set types, never digital ones", () => {
  expect(codes({ ...base, showEmpty: true, allTypes: true })).toEqual(["new", "tok", "emp", "old", "unk"]);
});

test("sorts by completion and filters by name or code", () => {
  expect(codes({ ...base, allTypes: true, sort: "complete" })).toEqual(["new", "tok", "old", "unk"]);
  expect(codes({ ...base, query: "old set" })).toEqual(["old"]);
  expect(codes({ ...base, query: "new" })).toEqual(["new"]);
});
