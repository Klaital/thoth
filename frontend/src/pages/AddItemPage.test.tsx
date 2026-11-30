import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setTokens } from "../api/auth";
import { AuthProvider } from "../context/AuthContext";
import AddItemPage from "./AddItemPage";

const token = `x.${btoa(JSON.stringify({ uid: 1 }))}.x`;

function cardItem(id: string, cardName: string, quantity: number, foilTreatment: string, prices: object) {
  return {
    id, collectionId: "5", scryfallCardId: `sc-${id}`, cardName, setCode: "m10", collectorNumber: id,
    foilTreatment, language: "en", quantity, notes: "binder 2", imageUri: "", scryfallUri: "",
    pricesJson: JSON.stringify(prices),
  };
}

// Server's response to PATCH /v1/cards/:id; tests swap it out.
let patchResponse: (body: { quantity: number; notes: string }) => Response;
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url === "/v1/collections/5") {
    return Response.json({ collection: { id: "5", ownerId: "1", name: "Binder", type: "COLLECTION_TYPE_MTG_CARDS" } });
  }
  if (url === "/v1/collections/5/cards") {
    return Response.json({ items: [
      cardItem("10", "Lightning Bolt", 3, "FOIL_TREATMENT_FOIL", { usd: "1.50", usd_foil: "4.25" }),
      cardItem("11", "Shock", 1, "FOIL_TREATMENT_NONFOIL", { usd: null }),
    ] });
  }
  if (url.startsWith("/v1/cards/") && init?.method === "PATCH") {
    return patchResponse(JSON.parse(init.body as string));
  }
  return new Response("not found", { status: 404 });
});

beforeEach(() => {
  localStorage.clear();
  setTokens(token, "r");
  fetchMock.mockClear();
  patchResponse = (body) =>
    Response.json({ item: cardItem("10", "Lightning Bolt", body.quantity, "FOIL_TREATMENT_FOIL", { usd_foil: "4.25" }) });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderPage() {
  render(
    <MemoryRouter initialEntries={["/collections/5/add"]}>
      <AuthProvider>
        <Routes><Route path="/collections/:id/add" element={<AddItemPage />} /></Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
  const row = (name: string) => screen.getByText(new RegExp(name)).closest("li")!;
  await screen.findByText(/Lightning Bolt/);
  return row;
}

function patchCalls() {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");
}

test("recently added rows show quantity and the price per card", async () => {
  const row = await renderPage();

  const bolt = row("Lightning Bolt");
  expect(within(bolt).getByText("3")).toBeTruthy();
  // Priced at the foil price, since that's the finish that was added.
  expect(within(bolt).getByText("$4.25 ea")).toBeTruthy();

  // No price when Scryfall has none.
  const shock = row("Shock");
  expect(within(shock).getByText("1")).toBeTruthy();
  expect(within(shock).queryByText(/\$/)).toBeNull();
});

test("+ increments the quantity, keeping the item's notes", async () => {
  const row = await renderPage();

  fireEvent.click(within(row("Lightning Bolt")).getByRole("button", { name: "Increase quantity" }));

  await waitFor(() => expect(within(row("Lightning Bolt")).getByText("4")).toBeTruthy());
  const [[url, init]] = patchCalls();
  expect(url).toBe("/v1/cards/10");
  expect(JSON.parse(init!.body as string)).toEqual({ quantity: 4, notes: "binder 2" });
});

test("− decrements, but never to zero", async () => {
  const row = await renderPage();

  fireEvent.click(within(row("Lightning Bolt")).getByRole("button", { name: "Decrease quantity" }));
  await waitFor(() => expect(within(row("Lightning Bolt")).getByText("2")).toBeTruthy());

  const shockMinus = within(row("Shock")).getByRole("button", { name: "Decrease quantity" });
  expect(shockMinus).toHaveProperty("disabled", true);
});

test("a refused change is rolled back and explained", async () => {
  patchResponse = () => Response.json(
    { code: 9, message: "2 copies are checked out to decks" }, { status: 400 });
  const row = await renderPage();

  fireEvent.click(within(row("Lightning Bolt")).getByRole("button", { name: "Decrease quantity" }));

  expect((await screen.findByRole("alert")).textContent).toMatch(/checked out/);
  expect(within(row("Lightning Bolt")).getByText("3")).toBeTruthy();
});
