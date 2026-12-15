import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setTokens } from "../api/auth";
import { AuthProvider } from "../context/AuthContext";
import CollectionDetailPage from "./CollectionDetailPage";

const token = `x.${btoa(JSON.stringify({ uid: 1 }))}.x`;
const TOTAL = 120; // 3 pages of 50

function card(n: number) {
  return {
    id: String(n), collectionId: "5", scryfallCardId: `sc-${n}`, cardName: `Card ${String(n).padStart(3, "0")}`,
    setCode: "tst", collectorNumber: String(n), foilTreatment: "FOIL_TREATMENT_NONFOIL", language: "en",
    quantity: 1, notes: "", imageUri: "", scryfallUri: "", pricesJson: JSON.stringify({ usd: "1.00" }),
  };
}

// Serves pages of a 120-card collection; `total` can shrink to simulate removals.
let total = TOTAL;
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url === "/v1/collections/5" && init?.method === "PATCH") {
    const body = JSON.parse(String(init.body));
    return Response.json({ collection: { id: "5", ownerId: "1", type: "COLLECTION_TYPE_MTG_CARDS", ...body } });
  }
  if (url === "/v1/collections/5") {
    return Response.json({ collection: { id: "5", ownerId: "1", name: "Binder", type: "COLLECTION_TYPE_MTG_CARDS", description: "", isPublic: false } });
  }
  if (url === "/v1/collections") return Response.json({ collections: [] });
  const m = /^\/v1\/collections\/5\/cards\?(.*)$/.exec(url);
  if (m) {
    const q = new URLSearchParams(m[1]);
    const page = Number(q.get("page")), size = Number(q.get("pageSize"));
    // Only the name filter is modelled.
    const name = (q.get("nameQuery") ?? "").toLowerCase();
    const matching = [];
    for (let n = 1; n <= total; n++) if (card(n).cardName.toLowerCase().includes(name)) matching.push(card(n));
    const items = matching.slice((page - 1) * size, page * size);
    return Response.json({ items, totalCount: matching.length, totalValueUsd: "1234.50" });
  }
  return new Response("not found", { status: 404 });
});

beforeEach(() => {
  localStorage.clear();
  setTokens(token, "r");
  total = TOTAL;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

let location = "";
function LocationSpy() {
  location = useLocation().search;
  return null;
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes><Route path="/collections/:id" element={<><CollectionDetailPage /><LocationSpy /></>} /></Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

function cardsRequested() {
  return fetchMock.mock.calls.map(([url]) => url).filter((u) => u.startsWith("/v1/collections/5/cards"));
}

test("shows the first page with the server's totals", async () => {
  renderAt("/collections/5");

  expect(await screen.findByText("Card 001")).toBeTruthy();
  expect(screen.getByText("Card 050")).toBeTruthy();
  expect(screen.queryByText("Card 051")).toBeNull();
  expect(cardsRequested()).toEqual(["/v1/collections/5/cards?page=1&pageSize=50"]);

  expect(screen.getByRole("heading", { name: "Items (120)" })).toBeTruthy();
  // The whole collection's value, not this page's sum ($50).
  expect(screen.getByText(/Collection value/).textContent).toBe("Collection value: $1,234.50");
  expect(screen.getAllByText("Page 1 of 3")).toHaveLength(2); // above and below the list
  expect(screen.getByRole("button", { name: "Select all on this page" })).toBeTruthy();
});

test("Next and Previous move between pages and update the URL", async () => {
  renderAt("/collections/5");
  await screen.findByText("Card 001");

  fireEvent.click(screen.getAllByRole("button", { name: "Next →" })[0]);
  expect(await screen.findByText("Card 051")).toBeTruthy();
  expect(location).toBe("?page=2");
  expect(screen.getAllByText("Page 2 of 3")).toHaveLength(2);

  fireEvent.click(screen.getAllByRole("button", { name: "Next →" })[0]);
  expect(await screen.findByText("Card 120")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Next →" })[0]).toHaveProperty("disabled", true);

  fireEvent.click(screen.getAllByRole("button", { name: "← Previous" })[0]);
  expect(await screen.findByText("Card 051")).toBeTruthy();
});

test("opening a page from the URL loads that page", async () => {
  renderAt("/collections/5?page=3");

  expect(await screen.findByText("Card 101")).toBeTruthy();
  expect(cardsRequested()).toEqual(["/v1/collections/5/cards?page=3&pageSize=50"]);
});

test("a page past the end goes to the last page", async () => {
  total = 60; // e.g. items were removed since the link was made
  renderAt("/collections/5?page=3");

  expect(await screen.findByText("Card 051")).toBeTruthy();
  await waitFor(() => expect(location).toBe("?page=2"));
});

test("no pager when everything fits on one page", async () => {
  total = 3;
  renderAt("/collections/5");

  await screen.findByText("Card 003");
  expect(screen.queryByText(/Page 1 of/)).toBeNull();
  expect(screen.getByRole("button", { name: "Select all" })).toBeTruthy();
});

test("the owner can rename the collection without reloading its cards", async () => {
  renderAt("/collections/5");
  await screen.findByText("Card 001");
  const cardLoads = cardsRequested().length;

  fireEvent.click(screen.getByRole("button", { name: "Rename collection" }));
  const input = screen.getByRole("textbox", { name: "Collection name" });
  expect((input as HTMLInputElement).value).toBe("Binder");
  fireEvent.change(input, { target: { value: "  Trade Binder " } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  expect(await screen.findByRole("heading", { name: "Trade Binder" })).toBeTruthy();
  const patch = fetchMock.mock.calls.find(([url, init]) => url === "/v1/collections/5" && init?.method === "PATCH");
  expect(JSON.parse(String(patch![1]!.body))).toEqual({ name: "Trade Binder", description: "", isPublic: false });
  expect(cardsRequested().length).toBe(cardLoads);
});

test("cancelling a rename keeps the old name", async () => {
  renderAt("/collections/5");
  await screen.findByText("Card 001");
  fireEvent.click(screen.getByRole("button", { name: "Rename collection" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Collection name" }), { target: { value: "Nope" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("heading", { name: "Binder" })).toBeTruthy();
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
});

function filterByName(value: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: "Name" }), { target: { value } });
}

test("a name filter is sent to the server, kept in the URL and starts from page 1", async () => {
  renderAt("/collections/5?page=2");
  await screen.findByText("Card 051");

  filterByName("card 1"); // Card 100-120
  expect(await screen.findByRole("heading", { name: "Items (21 matching)" })).toBeTruthy();
  expect(location).toBe("?name=card+1");
  expect(cardsRequested().slice(-1)[0]).toBe("/v1/collections/5/cards?page=1&pageSize=50&nameQuery=card+1");
  // The collection's value doesn't change with the filter.
  expect(screen.getByText(/Collection value/).textContent).toBe("Collection value: $1,234.50");

  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByRole("heading", { name: "Items (120)" })).toBeTruthy();
  expect(location).toBe("");
});

test("filters from the URL apply on load, with paging", async () => {
  renderAt("/collections/5?name=card&set=TST+%2342&lang=ja&min=1&max=5&page=2");

  await screen.findByText("Card 051");
  expect(cardsRequested()).toEqual([
    "/v1/collections/5/cards?page=2&pageSize=50&nameQuery=card&setCode=TST&collectorNumber=42&language=ja&minPriceUsd=1&maxPriceUsd=5",
  ]);
  fireEvent.click(screen.getAllByRole("button", { name: "Next →" })[0]);
  await screen.findByText("Card 101");
  expect(location).toBe("?name=card&set=TST+%2342&lang=ja&min=1&max=5&page=3");
});

test("a one-letter name search waits for more", async () => {
  renderAt("/collections/5");
  await screen.findByText("Card 001");
  const loads = cardsRequested().length;

  filterByName("c");
  expect(await screen.findByText(/at least 2 letters/)).toBeTruthy();
  await new Promise((r) => setTimeout(r, 400));
  // The URL keeps what was typed, but the query is unchanged.
  expect(location).toBe("?name=c");
  expect(cardsRequested().length).toBe(loads);
});

test("no matches keeps the filters on screen", async () => {
  renderAt("/collections/5?name=nothing");
  expect(await screen.findByText("No cards match these filters.")).toBeTruthy();
  expect(screen.getByRole("searchbox", { name: "Name" })).toHaveProperty("value", "nothing");
});

test("select all and invert act on the rows shown; the selection survives filtering", async () => {
  total = 20;
  renderAt("/collections/5");
  await screen.findByText("Card 020");

  fireEvent.click(screen.getByRole("checkbox", { name: "Select Card 002" }));
  filterByName("card 01"); // Card 010-019
  await screen.findByRole("heading", { name: "Items (10 matching)" });
  expect(screen.getByText("1 selected (1 not shown)")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Select all shown" }));
  expect(screen.getByText("11 selected (1 not shown)")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Card 015" }));
  fireEvent.click(screen.getByRole("button", { name: "Invert selection" }));
  expect(screen.getByText("2 selected (1 not shown)")).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Select Card 015" })).toHaveProperty("checked", true);

  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  await screen.findByRole("heading", { name: "Items (20)" });
  expect(screen.getByText("2 selected")).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Select Card 002" })).toHaveProperty("checked", true);
});

test("the selection survives paging", async () => {
  renderAt("/collections/5");
  await screen.findByText("Card 001");
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Card 001" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Next →" })[0]);
  await screen.findByText("Card 051");
  expect(screen.getByText("1 selected (1 not shown)")).toBeTruthy();
});
