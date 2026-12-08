import { afterEach, describe, expect, test, vi } from "vitest";
import { blobToBase64, identifyCard, IdentifyError, saveIdentificationSample } from "./identify";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(status: number, body: unknown) {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("identifyCard", () => {
  test("posts base64 image and fills gateway-omitted defaults", async () => {
    const fetch = stubFetch(200, {
      candidates: [
        { card: { id: "a", name: "Sol Ring" }, score: 0.9, verified: true, inliers: 30 },
      ],
      model: "clip-vit-b32",
    });
    const res = await identifyCard(new Blob([new Uint8Array([0xff, 0xd8, 0xff])]), 3);
    const [path, init] = fetch.mock.calls[0];
    expect(path).toBe("/v1/cards/identify");
    expect(JSON.parse(init.body)).toEqual({ image: "/9j/", maxCandidates: 3 });
    expect(res.candidates[0]).toMatchObject({ face: 0, alternates: [], verified: true });
    expect(res.quad).toEqual([]);
    expect(res.indexSize).toBe(0);
  });

  test("maps 503 to an unavailable error", async () => {
    stubFetch(503, { message: "card identification is temporarily unavailable" });
    await expect(identifyCard(new Blob(["x"]))).rejects.toMatchObject({
      kind: "unavailable",
      message: "card identification is temporarily unavailable",
    });
  });
});

test("saveIdentificationSample sends the label", async () => {
  const fetch = stubFetch(200, {});
  await saveIdentificationSample(new Blob(["x"]), "chosen", 1, "suggested");
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
    scryfallCardId: "chosen",
    face: 1,
    suggestedScryfallCardId: "suggested",
  });
});

test("IdentifyError carries its kind", () => {
  expect(new IdentifyError("x", "bad_image").kind).toBe("bad_image");
});

test("blobToBase64 handles large blobs", async () => {
  const bytes = new Uint8Array(100_000).map((_, i) => i % 256);
  const b64 = await blobToBase64(new Blob([bytes]));
  expect(atob(b64).length).toBe(100_000);
});
