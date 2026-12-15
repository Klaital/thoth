import { useEffect, useState } from "react";
import { apiFetch } from "./auth";

export interface MtgSet {
  code: string;
  name: string;
  releasedAt?: string;
  setType?: string;
  digital?: boolean;
  printedSize?: number;
  printingTotal?: number;
  parentSetCode?: string;
  iconSvgUri?: string;
}

export interface SetCompletion {
  setCode: string;
  ownedBase?: number;
  baseTotal?: number;
  ownedPrintings?: number;
  printingTotal?: number;
  ownedCopies?: number;
}

export interface SetChecklistCard {
  scryfallCardId: string;
  name: string;
  collectorNumber: string;
  imageUri?: string;
  scryfallUri?: string;
  inBaseSet?: boolean;
  ownedQuantity?: number;
}

// Set types shown by default on the Sets page: the ones people collect as
// sets. Tokens, promos, art series and the like appear behind a toggle.
export const MAIN_SET_TYPES = new Set([
  "core", "expansion", "masters", "draft_innovation", "commander", "starter",
  "funny", "duel_deck", "from_the_vault", "premium_deck", "spellbook", "arsenal",
  "planechase", "archenemy", "box", "masterpiece", "alchemy",
]);

// A set whose type we don't know yet (no Scryfall sync since the column was
// added) is shown rather than hidden.
export function isMainSetType(t: string | undefined): boolean {
  return !t || MAIN_SET_TYPES.has(t);
}

// The catalog changes only on a Scryfall sync, so it is fetched once per page
// load and shared. A failed fetch is retried by the next caller.
let cache: Promise<Map<string, MtgSet>> | null = null;

export function loadSets(): Promise<Map<string, MtgSet>> {
  if (!cache) {
    cache = apiFetch("/v1/sets")
      .then(async (r) => {
        if (!r.ok) throw new Error(`sets: ${r.status}`);
        const data: { sets?: MtgSet[] } = await r.json();
        return new Map((data.sets ?? []).map((s) => [s.code, s]));
      })
      .catch((e) => {
        cache = null;
        throw e;
      });
  }
  return cache;
}

// For tests.
export function resetSetsCache() {
  cache = null;
}

// The set catalog keyed by code; empty until it loads (or if it can't).
export function useSets(): Map<string, MtgSet> {
  const [sets, setSets] = useState<Map<string, MtgSet>>(new Map());
  useEffect(() => {
    let live = true;
    loadSets().then((m) => { if (live) setSets(m); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return sets;
}

export function percent(owned: number | undefined, total: number | undefined): number {
  if (!total) return 0;
  return Math.floor(((owned ?? 0) / total) * 100);
}
