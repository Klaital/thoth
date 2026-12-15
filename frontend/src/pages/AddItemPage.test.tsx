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

// The printing of recent item 10 (Lightning Bolt, added as foil), and of item 11.
const boltPrinting = {
  id: "sc-10", name: "Lightning Bolt", setCode: "m10", collectorNumber: "10", imageUri: "",
  foil: true, nonfoil: true, pricesJson: JSON.stringify({ usd: "1.50", usd_foil: "4.25" }),
};
const shockPrinting = { ...boltPrinting, id: "sc-11", name: "Shock", collectorNumber: "11" };
// What the scryfall search returns; tests swap it out.
let searchCards: object[];

// Server's response to PATCH /v1/cards/:id; tests swap it out.
let patchResponse: (body: { quantity: number; notes: string }) => Response;
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url === "/v1/collections/5") {
    return Response.json({ collection: { id: "5", ownerId: "1", name: "Binder", type: "COLLECTION_TYPE_MTG_CARDS" } });
  }
  if (url === "/v1/collections/5/cards" && init?.method === "POST") {
    // Shock is already in the collection: the server adds to its item.
    return Response.json({ item: cardItem("11", "Shock", 2, "FOIL_TREATMENT_NONFOIL", { usd: null }) });
  }
  if (url === "/v1/collections/5/cards") {
    return Response.json({ items: [
      cardItem("10", "Lightning Bolt", 3, "FOIL_TREATMENT_FOIL", { usd: "1.50", usd_foil: "4.25" }),
      cardItem("11", "Shock", 1, "FOIL_TREATMENT_NONFOIL", { usd: null }),
      cardItem("12", "Opt", 2, "FOIL_TREATMENT_NONFOIL", { usd: "1.00" }),
    ] });
  }
  if (url.startsWith("/v1/scryfall/search")) {
    return Response.json({ cards: searchCards });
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
  searchCards = [boltPrinting];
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

test("cards worth more than $1.00 each are marked valuable", async () => {
  const row = await renderPage();

  const boltPrice = within(row("Lightning Bolt")).getByText("$4.25 ea");
  expect(boltPrice.classList.contains("valuable")).toBe(true);
  expect(boltPrice.querySelector("svg.coin-icon")).not.toBeNull();

  // Exactly $1.00 isn't more than $1.00.
  const optPrice = within(row("Opt")).getByText("$1.00 ea");
  expect(optPrice.classList.contains("valuable")).toBe(false);
  expect(optPrice.querySelector("svg")).toBeNull();
});

test("recent rows of the printing and finish being added are highlighted", async () => {
  await renderPage();
  const recent = () => within(screen.getByRole("heading", { name: "Recently added" }).parentElement!);
  const boltRow = () => recent().getByText(/Lightning Bolt/).closest("li")!;
  const highlighted = () => document.querySelectorAll(".recent-row.dupe").length;

  fireEvent.change(screen.getByLabelText("Card name"), { target: { value: "bolt" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  // Single match is picked straight away, as non-foil: the foil copy isn't a dupe.
  await screen.findByRole("button", { name: "Add to collection" });
  expect(highlighted()).toBe(0);

  fireEvent.click(screen.getByRole("button", { name: /^Foil/ }));
  await waitFor(() => expect(boltRow().classList.contains("dupe")).toBe(true));
  expect(highlighted()).toBe(1);

  // Going back to the search clears it.
  fireEvent.click(screen.getByRole("button", { name: "Change" }));
  await waitFor(() => expect(highlighted()).toBe(0));
});

test("hovering a search result highlights that printing in any finish", async () => {
  searchCards = [boltPrinting, shockPrinting];
  await renderPage();
  const recentRow = (name: string) =>
    within(screen.getByRole("heading", { name: "Recently added" }).parentElement!).getByText(new RegExp(name)).closest("li")!;
  const highlighted = () => document.querySelectorAll(".recent-row.dupe").length;

  fireEvent.change(screen.getByLabelText("Card name"), { target: { value: "light" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  const boltResult = await screen.findByRole("button", { name: /Lightning Bolt/ });

  // Bolt was added as foil; hovering its printing still finds it.
  fireEvent.mouseEnter(boltResult);
  await waitFor(() => expect(recentRow("Lightning Bolt").classList.contains("dupe")).toBe(true));
  expect(highlighted()).toBe(1);

  fireEvent.mouseLeave(boltResult);
  await waitFor(() => expect(highlighted()).toBe(0));

  fireEvent.mouseEnter(screen.getByRole("button", { name: /Shock/ }));
  await waitFor(() => expect(recentRow("Shock").classList.contains("dupe")).toBe(true));

  // Picking a card drops the hover; the picked finish (non-foil) decides.
  fireEvent.click(screen.getByRole("button", { name: /Shock/ }));
  await screen.findByRole("button", { name: "Add to collection" });
  expect(recentRow("Shock").classList.contains("dupe")).toBe(true);
  expect(highlighted()).toBe(1);
});

test("adding a dupe moves its existing row to the top", async () => {
  searchCards = [shockPrinting];
  await renderPage();
  const recentNames = () =>
    Array.from(document.querySelectorAll(".recent-list > li")).map((li) => li.textContent!.split(" · ")[0]);
  expect(recentNames()).toEqual(["Opt", "Shock", "Lightning Bolt"]);

  fireEvent.change(screen.getByLabelText("Card name"), { target: { value: "shock" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(await screen.findByRole("button", { name: "Add to collection" }));

  await screen.findByText(/Shock added/);
  await waitFor(() => expect(recentNames()).toEqual(["Shock", "Opt", "Lightning Bolt"]));
});
