import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setTokens } from "../api/auth";
import AddCardItemForm from "./AddCardItemForm";

const token = `x.${btoa(JSON.stringify({ uid: 1 }))}.x`;

const bolt = {
  id: "abc", name: "Lightning Bolt", setCode: "m10", collectorNumber: "146",
  imageUri: "", foil: true, nonfoil: true,
  pricesJson: JSON.stringify({ usd: "1.50", usd_foil: "4.25", usd_etched: null }),
};
const shock = { ...bolt, id: "def", name: "Shock", collectorNumber: "155" };

beforeEach(() => {
  localStorage.clear();
  setTokens(token, "r");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/v1/scryfall/search")) return Response.json({ cards: [bolt, shock] });
    if (url === "/v1/collections/5/cards" && init?.method === "POST") return Response.json({ item: {} });
    return new Response("not found", { status: 404 });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function searchBox() {
  return screen.getByLabelText("Card name");
}

async function searchAndPick(name: string) {
  fireEvent.change(searchBox(), { target: { value: "bolt" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(name) }));
}

test("the card name box has focus when the page opens", () => {
  render(<AddCardItemForm collectionId={5} onDone={() => {}} />);
  expect(document.activeElement).toBe(searchBox());
});

test("focus returns to the card name box after adding a card", async () => {
  const onItemAdded = vi.fn();
  render(<AddCardItemForm collectionId={5} onDone={() => {}} onItemAdded={onItemAdded} />);
  await searchAndPick("Lightning Bolt");

  fireEvent.click(screen.getByRole("button", { name: "Add to collection" }));

  expect(await screen.findByRole("status")).toHaveProperty("textContent", "✓ Lightning Bolt added.");
  expect(onItemAdded).toHaveBeenCalled();
  expect(document.activeElement).toBe(searchBox());
});

test("focus returns to the card name box after Change", async () => {
  render(<AddCardItemForm collectionId={5} onDone={() => {}} />);
  await searchAndPick("Shock");

  fireEvent.click(screen.getByRole("button", { name: "Change" }));

  expect(document.activeElement).toBe(searchBox());
});

test("each finish shows its current price", async () => {
  render(<AddCardItemForm collectionId={5} onDone={() => {}} />);
  await searchAndPick("Lightning Bolt");

  expect(screen.getByRole("button", { name: "Non-foil $1.50" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Foil $4.25" })).toBeTruthy();
  // No etched price in Scryfall's data.
  expect(screen.getByRole("button", { name: "Etched —" })).toBeTruthy();
});

test("unavailable finishes show no price", async () => {
  vi.stubGlobal("fetch", vi.fn(async () =>
    Response.json({ cards: [{ ...bolt, foil: false }] })));
  render(<AddCardItemForm collectionId={5} onDone={() => {}} />);
  await searchAndPick("Lightning Bolt");

  expect(screen.getByRole("button", { name: "Foil" })).toHaveProperty("disabled", true);
});

test("a single-digit collector number can be searched; a single letter can't", async () => {
  render(<AddCardItemForm collectionId={5} onDone={() => {}} />);
  const fetchMock = vi.mocked(fetch);
  const searches = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith("/v1/scryfall/search"));

  fireEvent.change(searchBox(), { target: { value: "b" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(searches()).toHaveLength(0);

  fireEvent.change(searchBox(), { target: { value: "7" } });
  fireEvent.change(screen.getByLabelText("Set"), { target: { value: "M10" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  await screen.findByRole("button", { name: /Lightning Bolt/ });
  expect(searches().map(([url]) => url)).toEqual(["/v1/scryfall/search?query=7&setCode=m10"]);
});
