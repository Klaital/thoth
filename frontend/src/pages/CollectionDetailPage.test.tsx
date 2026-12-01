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
    const items = [];
    for (let n = (page - 1) * size + 1; n <= Math.min(page * size, total); n++) items.push(card(n));
    return Response.json({ items, totalCount: total, totalValueUsd: "1234.50" });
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
