import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setTokens } from "../api/auth";
import { AuthProvider } from "../context/AuthContext";
import CollectionsPage from "./CollectionsPage";

const token = `x.${btoa(JSON.stringify({ uid: 1 }))}.x`;
let listResponse: object;

beforeEach(() => {
  localStorage.clear();
  setTokens(token, "r");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/v1/collections") return Response.json(listResponse);
    return new Response("not found", { status: 404 });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage() {
  render(
    <MemoryRouter>
      <AuthProvider><CollectionsPage /></AuthProvider>
    </MemoryRouter>,
  );
}

const base = { ownerId: "1", description: "", isPublic: false };

test("card collections show their value, and the header shows the total", async () => {
  listResponse = {
    collections: [
      { ...base, id: "1", name: "Binder", type: "COLLECTION_TYPE_MTG_CARDS", totalValueUsd: "1234.5" },
      { ...base, id: "2", name: "Default", type: "COLLECTION_TYPE_MTG_CARDS", isDefault: true, totalValueUsd: "0.00" },
      { ...base, id: "3", name: "Boosters", type: "COLLECTION_TYPE_MTG_SEALED" },
    ],
    totalValueUsd: "1234.50",
  };
  renderPage();

  expect((await screen.findByText(/Total value/)).textContent).toBe("Total value: $1,234.50");
  const tile = (name: string) => screen.getByRole("heading", { name }).closest("a")!;
  expect(tile("Binder").textContent).toContain("$1,234.50");
  expect(tile("Default").textContent).toContain("$0.00");
  // Sealed collections aren't valued.
  expect(tile("Boosters").textContent).not.toContain("$");
});

test("no total without card collections", async () => {
  listResponse = {
    collections: [{ ...base, id: "3", name: "Boosters", type: "COLLECTION_TYPE_MTG_SEALED" }],
  };
  renderPage();

  await screen.findByRole("heading", { name: "Boosters" });
  expect(screen.queryByText(/Total value/)).toBeNull();
});
