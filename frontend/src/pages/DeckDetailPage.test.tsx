import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setTokens } from "../api/auth";
import { DeckOwnership } from "../api/types";
import { AuthProvider } from "../context/AuthContext";
import DeckDetailPage from "./DeckDetailPage";

// A token for user 1; only the payload is read client-side.
const token = `x.${btoa(JSON.stringify({ uid: 1 }))}.x`;
let ownership: DeckOwnership;

beforeEach(() => {
  localStorage.clear();
  setTokens(token, "r");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/v1/decks/7" && init?.method === "PATCH") {
      return Response.json({ deck: { id: "7", ownerId: "1", ...JSON.parse(String(init.body)) } });
    }
    if (url === "/v1/decks/7") return Response.json({ deck: { id: "7", ownerId: "1", name: "Atraxa", notes: "", isPublic: false } });
    if (url === "/v1/decks/7/cards") {
      return Response.json({ cards: [{ id: "1", deckId: "7", cardName: "City of Brass", board: "DECK_BOARD_MAIN", quantity: 1 }] });
    }
    if (url === "/v1/decks/7/ownership") return Response.json(ownership);
    return new Response("not found", { status: 404 });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderDeck() {
  render(
    <MemoryRouter initialEntries={["/decks/7"]}>
      <AuthProvider>
        <Routes><Route path="/decks/:id" element={<DeckDetailPage />} /></Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

test("the badge follows a single copy through check-out and return", async () => {
  // Owned, still in its box (also the state after returning it).
  ownership = { cards: [{ cardName: "City of Brass", needed: 1, free: 1, checkedOutHere: 0, missing: 0 }], totalMissing: 0, totalCheckedOut: 0 };
  renderDeck();
  // A shortcut into the check-out wizard for just this card.
  expect((await screen.findByText("0/1 checked out")).closest("a")?.getAttribute("href"))
    .toBe("/decks/7/checkout?card=City%20of%20Brass");
  cleanup();

  // Checked out to the deck.
  ownership = { cards: [{ cardName: "City of Brass", needed: 1, free: 0, checkedOutHere: 1, missing: 0 }], totalMissing: 0, totalCheckedOut: 1 };
  renderDeck();
  // Fully checked out: the shortcut starts a return instead.
  expect((await screen.findByText("1/1 checked out")).closest("a")?.getAttribute("href"))
    .toBe("/decks/7/return?card=City%20of%20Brass");
});

test("a card you don't own says how many are missing", async () => {
  ownership = { cards: [{ cardName: "City of Brass", needed: 1, missing: 1 }], totalMissing: 1 };
  renderDeck();
  const badge = await screen.findByTitle("0 checked out, 1 missing");
  expect(badge.textContent).toBe("0/1 checked out · 1 missing");
  // Nothing to check out or return, so it isn't a link.
  expect(badge.tagName).toBe("SPAN");
});

test("renaming a deck keeps unsaved notes and sends the saved ones", async () => {
  ownership = { cards: [], totalMissing: 0, totalCheckedOut: 0 };
  renderDeck();
  await screen.findByRole("heading", { name: "Atraxa" });

  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "draft notes" } });
  fireEvent.click(screen.getByRole("button", { name: "Rename deck" }));
  const input = screen.getByRole("textbox", { name: "Deck name" });
  fireEvent.change(input, { target: { value: "Atraxa Superfriends" } });
  // The notes form has its own Save, so submit the rename form directly.
  fireEvent.submit(input.closest("form")!);

  expect(await screen.findByRole("heading", { name: "Atraxa Superfriends" })).toBeTruthy();
  const fetchMock = vi.mocked(fetch);
  const patch = fetchMock.mock.calls.find(([url, init]) => url === "/v1/decks/7" && init?.method === "PATCH");
  expect(JSON.parse(String(patch![1]!.body))).toEqual({ name: "Atraxa Superfriends", notes: "", isPublic: false });
  expect((screen.getByLabelText("Notes") as HTMLTextAreaElement).value).toBe("draft notes");
});

test("the deck's value is split into owned and to buy, with a price per card", async () => {
  ownership = {
    cards: [{ cardName: "City of Brass", needed: 1, missing: 1, referencePriceUsd: "3.5" }],
    totalMissing: 1,
    value: { totalValueUsd: "1234.50", ownedValueUsd: "1231.00", missingValueUsd: "3.50" },
  };
  renderDeck();

  expect((await screen.findByText(/^Value/)).textContent).toBe("Value $1,234.50");
  expect(screen.getByText("$1,231.00 owned")).toBeTruthy();
  expect(screen.getByText("$3.50 to buy").className).toBe("deck-value-missing");

  const row = screen.getByText("City of Brass").closest(".item-row")!;
  expect(row.textContent).toContain("$3.50");
  // Short of copies, so the row is marked.
  expect(row.classList.contains("deck-row-short")).toBe(true);
});

test("a fully owned card isn't marked, and no price shows without one", async () => {
  ownership = {
    cards: [{ cardName: "City of Brass", needed: 1, free: 1, missing: 0 }],
    totalMissing: 0,
    value: { totalValueUsd: "0.00", ownedValueUsd: "0.00", missingValueUsd: "0.00" },
  };
  renderDeck();

  // Ownership loads after the card list, so wait for it before checking the row.
  expect((await screen.findByText("$0.00 to buy")).className).toBe("deck-value-owned");
  const row = screen.getByText("City of Brass").closest(".item-row")!;
  expect(row.classList.contains("deck-row-short")).toBe(false);
  expect(row.textContent).not.toContain("$");
});

test("the deck can be searched by card name", async () => {
  ownership = { cards: [], totalMissing: 0, totalCheckedOut: 0 };
  renderDeck();
  await screen.findByText("City of Brass");
  const search = screen.getByRole("searchbox", { name: "Find in deck" });

  fireEvent.change(search, { target: { value: "b" } }); // too short to apply
  expect(screen.getByText("City of Brass")).toBeTruthy();
  expect(screen.getByText(/at least 2 letters/)).toBeTruthy();

  fireEvent.change(search, { target: { value: "BRASS" } });
  expect(screen.getByText("City of Brass")).toBeTruthy();

  fireEvent.change(search, { target: { value: "sol ring" } });
  expect(screen.queryByText("City of Brass")).toBeNull();
  expect(screen.getByText("No cards match.")).toBeTruthy();
});
