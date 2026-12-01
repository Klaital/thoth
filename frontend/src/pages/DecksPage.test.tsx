import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setTokens } from "../api/auth";
import { AuthProvider } from "../context/AuthContext";
import DecksPage from "./DecksPage";

const token = `x.${btoa(JSON.stringify({ uid: 1 }))}.x`;

beforeEach(() => {
  localStorage.clear();
  setTokens(token, "r");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/v1/decks") {
      return Response.json({ decks: [
        { id: "1", ownerId: "1", name: "Atraxa", notes: "", isPublic: false,
          value: { totalValueUsd: "35.00", ownedValueUsd: "12.00", missingValueUsd: "23.00" } },
        { id: "2", ownerId: "1", name: "Empty", notes: "", isPublic: false },
      ] });
    }
    return new Response("not found", { status: 404 });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("deck tiles show the total, owned and to-buy values", async () => {
  render(<MemoryRouter><AuthProvider><DecksPage /></AuthProvider></MemoryRouter>);

  const tile = (await screen.findByRole("heading", { name: "Atraxa" })).closest("a")!;
  expect(tile.textContent).toContain("$35.00");
  expect(tile.textContent).toContain("$12.00 owned");
  expect(tile.textContent).toContain("$23.00 to buy");

  // No value sent (e.g. older server): nothing shown.
  expect(screen.getByRole("heading", { name: "Empty" }).closest("a")!.textContent).not.toContain("$");
});
