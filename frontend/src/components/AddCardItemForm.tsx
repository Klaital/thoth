import { useLayoutEffect, useRef, useState } from "react";
import { apiFetch } from "../api/auth";
import { formatUsd, unitPriceUsd } from "../api/price";
import { FoilTreatment, LANGUAGE_OPTIONS } from "../api/types";

interface Props {
  collectionId: number;
  onDone: () => void;
  onItemAdded?: () => void;
}

interface ScryfallCard {
  id: string;
  name: string;
  setCode: string;
  collectorNumber: string;
  imageUri: string;
  pricesJson?: string;
  foil: boolean;
  nonfoil: boolean;
}

const FOIL_OPTIONS: { value: FoilTreatment; label: string; available: (c: ScryfallCard) => boolean }[] = [
  { value: "FOIL_TREATMENT_NONFOIL", label: "Non-foil", available: (c: ScryfallCard) => c.nonfoil },
  { value: "FOIL_TREATMENT_FOIL",    label: "Foil",     available: (c: ScryfallCard) => c.foil },
  { value: "FOIL_TREATMENT_ETCHED",  label: "Etched",   available: (c: ScryfallCard) => c.foil },
];

function defaultFoilTreatment(card: ScryfallCard): string {
  if (card.nonfoil) return "FOIL_TREATMENT_NONFOIL";
  if (card.foil)    return "FOIL_TREATMENT_FOIL";
  return "";
}

export default function AddCardItemForm({ collectionId, onDone, onItemAdded }: Props) {
  const [query, setQuery] = useState("");
  const [setCode, setSetCode] = useState("");
  const [results, setResults] = useState<ScryfallCard[]>([]);
  const [selected, setSelected] = useState<ScryfallCard | null>(null);
  const [foil, setFoil] = useState("FOIL_TREATMENT_NONFOIL");
  const [quantity, setQuantity] = useState(1);
  const [language, setLanguage] = useState("en");
  const [notes, setNotes] = useState("");
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);

  // Keep the cursor where the next keystroke goes: the search box on first
  // render, after a card is added and after "Change"; the quantity once a card
  // is picked, so Enter adds it. A layout effect moves focus in the same commit
  // that shows the input, so it's never briefly elsewhere.
  useLayoutEffect(() => {
    if (selected) {
      quantityRef.current?.focus();
      quantityRef.current?.select();
    } else {
      searchRef.current?.focus();
    }
  }, [selected]);

  function selectCard(card: ScryfallCard) {
    setSelected(card);
    setFoil(defaultFoilTreatment(card));
    setLastAdded(null);
  }

  async function handleSearch() {
    // Names need two characters; a collector number can be a single digit.
    const q = query.trim();
    if (q.length < 2 && !/^\d+$/.test(q)) return;
    setLastAdded(null);
    setSearching(true);
    setResults([]);
    try {
      const params = new URLSearchParams({ query });
      if (setCode.trim()) params.set("setCode", setCode.trim().toLowerCase());
      const resp = await apiFetch(`/v1/scryfall/search?${params}`);
      const data = await resp.json();
      const cards: ScryfallCard[] = data.cards ?? [];
      setResults(cards);
      // Only one match: skip the pick list. "Change" goes back to it.
      if (cards.length === 1) selectCard(cards[0]);
    } finally {
      setSearching(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setError(null);
    setSubmitting(true);
    try {
      const resp = await apiFetch(`/v1/collections/${collectionId}/cards`, {
        method: "POST",
        body: JSON.stringify({
          collectionId,
          scryfallCardId: selected.id,
          foilTreatment: foil,
          language,
          quantity,
          notes,
        }),
      });
      if (!resp.ok) {
        setError("Failed to add card.");
        return;
      }
      // Stay on the page; reset to search but keep set code and language, and show confirmation.
      const addedName = selected.name;
      setSelected(null);
      setResults([]);
      setQuery("");
      setFoil("FOIL_TREATMENT_NONFOIL");
      setQuantity(1);
      setNotes("");
      setLastAdded(addedName);
      onItemAdded?.();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      {lastAdded && (
        <div className="success-banner" role="status">
          ✓ {lastAdded} added.
        </div>
      )}

      {!selected ? (
        <>
          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            <div className="field" style={{ flex: "0 0 80px", marginBottom: 0 }}>
              <label htmlFor="set-filter">Set</label>
              <input
                id="set-filter"
                value={setCode}
                onChange={(e) => setSetCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleSearch())}
                placeholder="e.g. mh3"
                maxLength={8}
                style={{ textTransform: "lowercase" }}
              />
            </div>
            <div className="field" style={{ flex: 1, marginBottom: 0 }}>
              <label htmlFor="card-search">Card name</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  id="card-search"
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleSearch())}
                  placeholder="Name or collector #…"
                />
                <button type="button" className="btn-sm" onClick={handleSearch} disabled={searching} style={{ flexShrink: 0 }}>
                  {searching ? "…" : "Search"}
                </button>
              </div>
            </div>
          </div>

          {results.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
              {results.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  className="type-option"
                  onClick={() => selectCard(card)}
                  style={{ display: "flex", alignItems: "center", gap: 12 }}
                >
                  {card.imageUri && (
                    <img src={card.imageUri} alt={card.name} style={{ width: 36, borderRadius: 4 }} />
                  )}
                  <span>
                    <strong>{card.name}</strong>
                    <span style={{ color: "var(--text-muted)", marginLeft: 8 }}>
                      {card.setCode.toUpperCase()} #{card.collectorNumber}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {results.length === 0 && query && !searching && (
            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>No results. Try running a Scryfall sync first.</p>
          )}

          <button type="button" className="btn-ghost" onClick={onDone} style={{ marginTop: 8 }}>
            ← Done adding cards
          </button>
        </>
      ) : (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, padding: "12px", background: "var(--bg)", borderRadius: "var(--radius)", border: "1px solid var(--border)" }}>
            {selected.imageUri && (
              <img src={selected.imageUri} alt={selected.name} style={{ width: 44, borderRadius: 4 }} />
            )}
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{selected.name}</div>
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>{selected.setCode.toUpperCase()} #{selected.collectorNumber}</div>
            </div>
            <button type="button" className="btn-ghost" onClick={() => setSelected(null)} style={{ fontSize: 12 }}>Change</button>
          </div>

          <div className="field">
            <label>Foil treatment</label>
            {selected && !selected.foil && !selected.nonfoil ? (
              <p className="error-msg" role="alert">
                This card has no valid foil/nonfoil configuration in Scryfall data.
              </p>
            ) : (
              <div style={{ display: "flex", gap: 8 }}>
                {FOIL_OPTIONS.map((o) => {
                  const enabled = selected ? o.available(selected) : true;
                  const price = unitPriceUsd(selected.pricesJson, o.value);
                  return (
                    <button
                      key={o.value}
                      type="button"
                      className={`type-option${foil === o.value ? " selected" : ""}${!enabled ? " disabled" : ""}`}
                      onClick={() => enabled && setFoil(o.value)}
                      disabled={!enabled}
                      style={{ flex: 1 }}
                    >
                      <span className="finish-label">{o.label}</span>
                      {enabled && " "}
                      {enabled && (
                        <span className="finish-price">{price !== null ? formatUsd(price) : "—"}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="field">
            <label htmlFor="language">Language</label>
            <select id="language" value={language} onChange={(e) => setLanguage(e.target.value)}>
              {LANGUAGE_OPTIONS.map((l) => (
                <option key={l.code} value={l.code}>{l.label}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="quantity">Quantity</label>
            <input
              id="quantity"
              ref={quantityRef}
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
            />
          </div>

          <div className="field">
            <label htmlFor="notes">Notes <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(optional)</span></label>
            <textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} style={{ resize: "vertical" }} />
          </div>

          {error && <p className="error-msg" role="alert">{error}</p>}

          <button type="submit" className="btn-primary" disabled={submitting || !foil || (!!selected && !selected.foil && !selected.nonfoil)}>
            {submitting ? "Adding…" : "Add to collection"}
          </button>
        </>
      )}
    </form>
  );
}
