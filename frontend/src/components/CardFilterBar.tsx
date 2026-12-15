import { useEffect, useState } from "react";
import { LANGUAGE_OPTIONS } from "../api/types";

// Filters for a card collection's list, as kept in the page's URL. Text
// fields hold what was typed; cardFilterQuery turns them into API params.
export interface CardFilters {
  name: string;
  set: string;
  lang: string;
  min: string;
  max: string;
}

export const EMPTY_CARD_FILTERS: CardFilters = { name: "", set: "", lang: "", min: "", max: "" };

const FILTER_KEYS = Object.keys(EMPTY_CARD_FILTERS) as (keyof CardFilters)[];

// Shortest name search the server accepts.
export const MIN_NAME_QUERY = 2;

// How long typing pauses before a text filter applies.
const DEBOUNCE_MS = 300;

export function cardFiltersFromParams(params: URLSearchParams): CardFilters {
  const f = { ...EMPTY_CARD_FILTERS };
  for (const k of FILTER_KEYS) f[k] = params.get(k) ?? "";
  return f;
}

// The URL params for the filters that are set, in a fixed order.
export function cardFiltersToParams(f: CardFilters): URLSearchParams {
  const p = new URLSearchParams();
  for (const k of FILTER_KEYS) if (f[k].trim()) p.set(k, f[k].trim());
  return p;
}

// "MH2 259", "MH2 #259", "mh2#259" -> set and number; "MH2" -> set only;
// "#259" -> number only.
export function parseSetQuery(s: string): { setCode: string; collectorNumber: string } {
  const t = s.trim();
  if (t.startsWith("#")) return { setCode: "", collectorNumber: t.slice(1).trim() };
  const m = /^(\S+?)(?:\s*#\s*|\s+)(\S+)$/.exec(t);
  if (m) return { setCode: m[1], collectorNumber: m[2] };
  return { setCode: t, collectorNumber: "" };
}

export function isPrice(s: string): boolean {
  return /^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(s.trim());
}

// The ListCardItems params for the filters, leaving out any that can't apply
// yet (a name too short to search, a malformed price). Empty when no filter
// applies.
export function cardFilterQuery(f: CardFilters): string {
  const p = new URLSearchParams();
  const name = f.name.trim();
  if (name.length >= MIN_NAME_QUERY) p.set("nameQuery", name);
  const { setCode, collectorNumber } = parseSetQuery(f.set);
  if (setCode) p.set("setCode", setCode);
  if (collectorNumber) p.set("collectorNumber", collectorNumber);
  if (f.lang) p.set("language", f.lang);
  if (isPrice(f.min)) p.set("minPriceUsd", f.min.trim());
  if (isPrice(f.max)) p.set("maxPriceUsd", f.max.trim());
  return p.toString();
}

interface CardFilterBarProps {
  value: CardFilters;
  onChange: (next: CardFilters) => void;
}

// Name, set/number, language and per-copy price filters. Text fields apply
// once typing pauses; the language applies at once.
export default function CardFilterBar({ value, onChange }: CardFilterBarProps) {
  const [draft, setDraft] = useState(value);
  const valueKey = cardFiltersToParams(value).toString();

  // Follow outside changes, e.g. back/forward through the URL.
  useEffect(() => {
    setDraft(value);
  }, [valueKey]);

  useEffect(() => {
    const draftKey = cardFiltersToParams(draft).toString();
    if (draftKey === valueKey) return;
    const timer = setTimeout(() => onChange(draft), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft]);

  function set(field: keyof CardFilters, v: string) {
    setDraft((d) => ({ ...d, [field]: v }));
  }

  const nameTooShort = draft.name.trim().length > 0 && draft.name.trim().length < MIN_NAME_QUERY;
  const badMin = draft.min.trim() !== "" && !isPrice(draft.min);
  const badMax = draft.max.trim() !== "" && !isPrice(draft.max);
  const any = FILTER_KEYS.some((k) => draft[k].trim() !== "");

  return (
    <div className="card-filter-bar" role="search">
      <div className="field filter-name">
        <label htmlFor="filter-name">Name</label>
        <input
          id="filter-name"
          type="search"
          value={draft.name}
          onChange={(e) => set("name", e.target.value)}
          placeholder="e.g. city of brass"
          autoComplete="off"
        />
      </div>
      <div className="field filter-set">
        <label htmlFor="filter-set">Set / number</label>
        <input
          id="filter-set"
          type="search"
          value={draft.set}
          onChange={(e) => set("set", e.target.value)}
          placeholder="e.g. MH2 259"
          autoComplete="off"
        />
      </div>
      <div className="field filter-lang">
        <label htmlFor="filter-lang">Language</label>
        <select
          id="filter-lang"
          value={draft.lang}
          onChange={(e) => {
            const next = { ...draft, lang: e.target.value };
            setDraft(next);
            onChange(next);
          }}
        >
          <option value="">Any</option>
          {LANGUAGE_OPTIONS.map((l) => (
            <option key={l.code} value={l.code}>{l.label}</option>
          ))}
        </select>
      </div>
      <div className="field filter-price">
        <label htmlFor="filter-min">Min $ / copy</label>
        <input
          id="filter-min"
          inputMode="decimal"
          value={draft.min}
          onChange={(e) => set("min", e.target.value)}
          placeholder="0.00"
          aria-invalid={badMin}
        />
      </div>
      <div className="field filter-price">
        <label htmlFor="filter-max">Max $ / copy</label>
        <input
          id="filter-max"
          inputMode="decimal"
          value={draft.max}
          onChange={(e) => set("max", e.target.value)}
          placeholder="any"
          aria-invalid={badMax}
        />
      </div>
      <button
        type="button"
        className="btn-ghost"
        disabled={!any}
        onClick={() => {
          setDraft(EMPTY_CARD_FILTERS);
          onChange(EMPTY_CARD_FILTERS);
        }}
      >
        Clear filters
      </button>
      {(nameTooShort || badMin || badMax) && (
        <p className="filter-hint" role="status">
          {nameTooShort
            ? `Type at least ${MIN_NAME_QUERY} letters to search by name.`
            : "Prices are dollar amounts, like 1 or 4.99."}
        </p>
      )}
    </div>
  );
}
