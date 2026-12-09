import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  // Focus moves in an effect, which can run just after the status text appears.
  await waitFor(() => expect(document.activeElement).toBe(searchBox()));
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
  // The only match, so it's selected without picking.
  fireEvent.change(searchBox(), { target: { value: "bolt" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  await screen.findByRole("button", { name: "Add to collection" });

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

test("a search with a single match goes straight to the add form", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ cards: [bolt] })));
  render(<AddCardItemForm collectionId={5} onDone={() => {}} />);

  fireEvent.change(searchBox(), { target: { value: "146" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));

  // No pick list: the selected card and the add form are shown, with the
  // cursor in Quantity so Enter adds the card.
  expect(await screen.findByRole("button", { name: "Add to collection" })).toBeTruthy();
  expect(screen.getByText("Lightning Bolt")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByLabelText("Quantity"));

  // Change goes back to the search, which still lists the match.
  fireEvent.click(screen.getByRole("button", { name: "Change" }));
  expect(screen.getByRole("button", { name: /Lightning Bolt/ })).toBeTruthy();
  expect(document.activeElement).toBe(searchBox());
});

test("several matches still show the pick list", async () => {
  render(<AddCardItemForm collectionId={5} onDone={() => {}} />);

  fireEvent.change(searchBox(), { target: { value: "bolt" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));

  expect(await screen.findByRole("button", { name: /Shock/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add to collection" })).toBeNull();
});

test("each result and the picked card link to that printing on Scryfall", async () => {
  const withUri = { ...bolt, scryfallUri: "https://scryfall.com/card/m10/146/lightning-bolt?utm_source=api" };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ cards: [withUri, shock] })));
  render(<AddCardItemForm collectionId={5} onDone={() => {}} />);
  fireEvent.change(searchBox(), { target: { value: "bolt" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));

  const boltLink = await screen.findByRole("link", { name: "View Lightning Bolt (M10 #146) on Scryfall" });
  expect(boltLink.getAttribute("href")).toBe(withUri.scryfallUri);
  expect(boltLink.getAttribute("target")).toBe("_blank");
  // Without a stored link, Scryfall's set/number address for the printing.
  expect(screen.getByRole("link", { name: "View Shock (M10 #155) on Scryfall" }).getAttribute("href"))
    .toBe("https://scryfall.com/card/m10/155");

  // The link isn't part of the tile, so following it doesn't pick the card.
  fireEvent.click(boltLink);
  expect(screen.queryByRole("button", { name: "Add to collection" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: /Lightning Bolt/ }));
  expect(screen.getByRole("link", { name: /Lightning Bolt.*on Scryfall/ }).getAttribute("href")).toBe(withUri.scryfallUri);
});
