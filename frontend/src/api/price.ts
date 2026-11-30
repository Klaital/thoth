import { FoilTreatment } from "./types";

const PRICE_KEY: Record<FoilTreatment, string> = {
  FOIL_TREATMENT_NONFOIL: "usd",
  FOIL_TREATMENT_FOIL: "usd_foil",
  FOIL_TREATMENT_ETCHED: "usd_etched",
};

/** Parses a decimal price string; returns null for missing or non-numeric values. */
export function parsePrice(v: string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

/**
 * USD unit price for a printing in a given finish, read from Scryfall's
 * prices map (scryfall_cards.prices_json). Mirrors model.UnitPriceUSD in Go.
 */
export function unitPriceUsd(
  pricesJson: string | null | undefined,
  finish: FoilTreatment,
): number | null {
  if (!pricesJson) return null;
  try {
    const p: Record<string, string | null> = JSON.parse(pricesJson);
    return parsePrice(p[PRICE_KEY[finish]]);
  } catch {
    return null;
  }
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function formatUsd(n: number): string {
  return usd.format(n);
}
