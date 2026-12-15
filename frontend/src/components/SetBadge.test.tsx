import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setTokens } from "../api/auth";
import { resetSetsCache } from "../api/sets";
import SetBadge from "./SetBadge";

const token = `x.${btoa(JSON.stringify({ uid: 1 }))}.x`;

beforeEach(() => {
  localStorage.clear();
  setTokens(token, "r");
  resetSetsCache();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("shows the set's name on hover and links to its checklist", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    sets: [{ code: "aer", name: "Aether Revolt", releasedAt: "2017-01-20", iconSvgUri: "https://svgs/aer.svg" }],
  })));
  render(<MemoryRouter><SetBadge code="AER" showName /></MemoryRouter>);
  const link = await screen.findByTitle("Aether Revolt (2017)");
  expect(link.getAttribute("href")).toBe("/sets/aer");
  expect(link.textContent).toBe("AERAether Revolt");
});

test("falls back to the bare code when sets can't be loaded", async () => {
  const fetchMock = vi.fn(async () => new Response("nope", { status: 500 }));
  vi.stubGlobal("fetch", fetchMock);
  render(<MemoryRouter><SetBadge code="xyz" link={false} /></MemoryRouter>);
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(screen.getByText("XYZ").closest("a")).toBeNull();
});
