import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setTokens } from "../api/auth";
import { AuthProvider } from "../context/AuthContext";
import AddItemPage from "./AddItemPage";

const token = `x.${btoa(JSON.stringify({ uid: 1 }))}.x`;

function cardItem(id: string, cardName: string, quantity: number, foilTreatment: string, prices: object) {
  return {
    id, collectionId: "5", scryfallCardId: `sc-${id}`, cardName, setCode: "m10", collectorNumber: id,
    foilTreatment, language: "en", quantity, notes: "", imageUri: "", scryfallUri: "",
    pricesJson: JSON.stringify(prices),
  };
}

beforeEach(() => {
  localStorage.clear();
  setTokens(token, "r");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/v1/collections/5") {
      return Response.json({ collection: { id: "5", ownerId: "1", name: "Binder", type: "COLLECTION_TYPE_MTG_CARDS" } });
    }
    if (url === "/v1/collections/5/cards") {
      return Response.json({ items: [
        cardItem("10", "Lightning Bolt", 3, "FOIL_TREATMENT_FOIL", { usd: "1.50", usd_foil: "4.25" }),
        cardItem("11", "Shock", 1, "FOIL_TREATMENT_NONFOIL", { usd: null }),
      ] });
    }
    return new Response("not found", { status: 404 });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("recently added rows show quantity and the price per card", async () => {
  render(
    <MemoryRouter initialEntries={["/collections/5/add"]}>
      <AuthProvider>
        <Routes><Route path="/collections/:id/add" element={<AddItemPage />} /></Routes>
      </AuthProvider>
    </MemoryRouter>,
  );

  const bolt = (await screen.findByText(/Lightning Bolt/)).closest("li")!;
  expect(within(bolt).getByText("×3")).toBeTruthy();
  // Priced at the foil price, since that's the finish that was added.
  expect(within(bolt).getByText("$4.25 ea")).toBeTruthy();

  // Quantity 1 is still shown; no price when Scryfall has none.
  const shock = screen.getByText(/Shock/).closest("li")!;
  expect(within(shock).getByText("×1")).toBeTruthy();
  expect(within(shock).queryByText(/\$/)).toBeNull();
});
