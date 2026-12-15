import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiFetch } from "../api/auth";
import { isMainSetType, loadSets, MtgSet, percent, SetCompletion } from "../api/sets";
import { Collection } from "../api/types";
import AppLayout from "../components/AppLayout";
import { SetIcon } from "../components/SetBadge";

type Sort = "release" | "complete" | "name";

interface Row {
  set: MtgSet;
  completion: SetCompletion;
}

// Filters live in the URL so a filtered view can be bookmarked and survives
// going to a set and back.
function useFilters() {
  const [params, setParams] = useSearchParams();
  const filters = {
    collectionId: params.get("collection") ?? "",
    query: params.get("q") ?? "",
    showEmpty: params.get("empty") === "1",
    allTypes: params.get("all") === "1",
    sort: (params.get("sort") as Sort | null) ?? "release",
  };
  function update(patch: Partial<Record<"collection" | "q" | "empty" | "all" | "sort", string>>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  }
  return { filters, update };
}

export function filterRows(
  rows: Row[],
  f: { query: string; showEmpty: boolean; allTypes: boolean; sort: Sort },
): Row[] {
  const q = f.query.trim().toLowerCase();
  const out = rows.filter(({ set, completion }) => {
    if (set.digital) return false;
    if (!f.showEmpty && !completion.ownedPrintings) return false;
    if (!f.allTypes && !isMainSetType(set.setType)) return false;
    if (q && !set.name.toLowerCase().includes(q) && set.code !== q) return false;
    return true;
  });
  const byRelease = (a: Row, b: Row) => (b.set.releasedAt ?? "").localeCompare(a.set.releasedAt ?? "");
  if (f.sort === "name") out.sort((a, b) => a.set.name.localeCompare(b.set.name));
  else if (f.sort === "complete") {
    out.sort((a, b) =>
      percent(b.completion.ownedBase, b.completion.baseTotal) - percent(a.completion.ownedBase, a.completion.baseTotal)
      || byRelease(a, b));
  } else out.sort(byRelease);
  return out;
}

export default function SetsPage() {
  const { filters, update } = useFilters();
  const [sets, setSets] = useState<Map<string, MtgSet> | null>(null);
  const [completions, setCompletions] = useState<SetCompletion[] | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadSets().then(setSets).catch(() => setError("Couldn't load sets."));
    apiFetch("/v1/collections")
      .then((r) => (r.ok ? r.json() : { collections: [] }))
      .then((data: { collections?: Collection[] }) =>
        setCollections((data.collections ?? []).filter((c) => c.type === "COLLECTION_TYPE_MTG_CARDS")))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setCompletions(null);
    const qs = filters.collectionId ? `?collectionId=${encodeURIComponent(filters.collectionId)}` : "";
    apiFetch(`/v1/sets/completion${qs}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const data: { completions?: SetCompletion[] } = await r.json();
        setCompletions(data.completions ?? []);
      })
      .catch(() => setError("Couldn't load set completion."));
  }, [filters.collectionId]);

  const rows = useMemo(() => {
    if (!sets || !completions) return null;
    const all: Row[] = [];
    for (const c of completions) {
      const set = sets.get(c.setCode);
      if (set) all.push({ set, completion: c });
    }
    return filterRows(all, filters);
  }, [sets, completions, filters.query, filters.showEmpty, filters.allTypes, filters.sort]);

  const scope = filters.collectionId ? `?collection=${encodeURIComponent(filters.collectionId)}` : "";

  return (
    <AppLayout>
      <div className="page">
        <div className="page-header">
          <div>
            <h1>Sets</h1>
            <p className="page-subtitle">How much of each set you own.</p>
          </div>
        </div>

        <div className="set-filters">
          <input
            type="search"
            placeholder="Filter sets by name or code…"
            value={filters.query}
            onChange={(e) => update({ q: e.target.value })}
            aria-label="Filter sets"
          />
          <select
            value={filters.collectionId}
            onChange={(e) => update({ collection: e.target.value })}
            aria-label="Collection"
          >
            <option value="">All collections</option>
            {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={filters.sort} onChange={(e) => update({ sort: e.target.value === "release" ? "" : e.target.value })} aria-label="Sort">
            <option value="release">Newest first</option>
            <option value="complete">Most complete</option>
            <option value="name">Name</option>
          </select>
          <label className="checkbox-label">
            <input type="checkbox" checked={filters.showEmpty} onChange={(e) => update({ empty: e.target.checked ? "1" : "" })} />
            Show sets I own nothing from
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={filters.allTypes} onChange={(e) => update({ all: e.target.checked ? "1" : "" })} />
            Include tokens, promos and other set types
          </label>
        </div>

        {error ? (
          <p className="error-msg">{error}</p>
        ) : rows === null ? (
          <p className="loading">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="empty-state">
            <h2>No sets to show</h2>
            <p>Add cards to a collection, or loosen the filters above.</p>
          </div>
        ) : (
          <div className="set-list">
            {rows.map(({ set, completion: c }) => {
              const pct = percent(c.ownedBase, c.baseTotal);
              return (
                <Link key={set.code} to={`/sets/${set.code}${scope}`} className="set-row">
                  <SetIcon set={set} size={22} />
                  <div className="set-row-name">
                    <strong>{set.name}</strong>
                    <span className="item-meta">{set.code.toUpperCase()}{set.releasedAt && ` · ${set.releasedAt.slice(0, 4)}`}</span>
                  </div>
                  <div className="set-row-progress">
                    <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${set.name} base set`}>
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="item-meta">
                      Base {c.ownedBase ?? 0} / {c.baseTotal ?? 0} ({pct}%)
                      {(c.printingTotal ?? 0) > (c.baseTotal ?? 0) && <> · All printings {c.ownedPrintings ?? 0} / {c.printingTotal}</>}
                    </span>
                  </div>
                  <span className="set-row-copies item-meta">{c.ownedCopies ?? 0} {c.ownedCopies === 1 ? "copy" : "copies"}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
