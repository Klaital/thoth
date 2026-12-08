// Card identification API (Jira epic TH-36). The camera UI that calls this is
// planned in docs/plans/TH-36-card-vision.md ("Camera interaction plan").
import { apiFetch } from "./auth";
import { errorMessage } from "./errors";

// A catalog printing as the identify endpoints return it (proto ScryfallCard).
export interface CatalogCard {
  id: string;
  name: string;
  setCode: string;
  collectorNumber: string;
  imageUri: string;
  imageUriBack?: string;
  illustrationId?: string;
  pricesJson: string;
  foil: boolean;
  nonfoil: boolean;
}

export interface CardCandidate {
  card: CatalogCard;
  // Which face matched: 0 = front, 1 = back.
  face: number;
  // Embedding similarity (~0..1); only comparable within one model.
  score: number;
  // Geometric keypoint matches; `verified` when above the service threshold.
  inliers: number;
  verified: boolean;
  // Other printings with the same art, newest first.
  alternates: CatalogCard[];
}

export interface ImagePoint {
  x: number;
  y: number;
}

export interface IdentifyCardResponse {
  candidates: CardCandidate[];
  // Top candidate's card corners (TL, TR, BR, BL) in the sent image's pixels.
  quad: ImagePoint[];
  model: string;
  indexSize: number;
}

export class IdentifyError extends Error {
  // "unavailable" (service down / no index yet), "bad_image", or "error".
  constructor(
    message: string,
    readonly kind: "unavailable" | "bad_image" | "error"
  ) {
    super(message);
  }
}

// bytes is base64 in the gRPC-gateway's JSON mapping.
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string; // "data:<type>;base64,<data>"
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function kindFor(status: number): IdentifyError["kind"] {
  if (status === 503) return "unavailable";
  if (status === 400) return "bad_image";
  return "error";
}

export async function identifyCard(image: Blob, maxCandidates = 5): Promise<IdentifyCardResponse> {
  const resp = await apiFetch("/v1/cards/identify", {
    method: "POST",
    body: JSON.stringify({ image: await blobToBase64(image), maxCandidates }),
  });
  if (!resp.ok) {
    throw new IdentifyError(
      await errorMessage(resp, "Card identification failed"),
      kindFor(resp.status)
    );
  }
  const data = await resp.json();
  return {
    candidates: (data.candidates ?? []).map((c: CardCandidate) => ({
      ...c,
      face: c.face ?? 0,
      score: c.score ?? 0,
      inliers: c.inliers ?? 0,
      verified: c.verified ?? false,
      alternates: c.alternates ?? [],
    })),
    quad: data.quad ?? [],
    model: data.model ?? "",
    indexSize: data.indexSize ?? 0,
  };
}

// Store a labelled sample for accuracy evaluation (opt-in in the UI).
export async function saveIdentificationSample(
  image: Blob,
  scryfallCardId: string,
  face: number,
  suggestedScryfallCardId: string
): Promise<void> {
  const resp = await apiFetch("/v1/cards/identify/samples", {
    method: "POST",
    body: JSON.stringify({
      image: await blobToBase64(image),
      scryfallCardId,
      face,
      suggestedScryfallCardId,
    }),
  });
  if (!resp.ok) {
    throw new IdentifyError(
      await errorMessage(resp, "Saving the sample failed"),
      kindFor(resp.status)
    );
  }
}
