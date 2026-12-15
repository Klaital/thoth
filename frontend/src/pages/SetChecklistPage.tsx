import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { apiFetch } from "../api/auth";
import { MtgSet, percent, SetChecklistCard, SetCompletion } from "../api/sets";
import { Collection } from "../api/types";
import AppLayout from "../components/AppLayout";
import CardImage from "../components/CardImage";
import { SetIcon } from "../components/SetBadge";

interface Checklist {
  set: MtgSet;
  completion: SetCompletion;
  cards: SetChecklistCard[];
}

export default function SetChecklistPage() {
  const { code = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const collectionId = params.get("collection") ?? "";
  const missingOnly = params.get("missing") === "1";

  const [data, setData] = useState<Checklist | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  useEffect(() => {
    apiFetch("/v1/collections")
      .then((r) => (r.ok ? r.json() : { collections: [] }))
      .then((d: { collections?: Collection[] }) =>
        setCollections((d.collections ?? []).filter((c) => c.type === "COLLECTION_TYPE_MTG_CARDS")))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setData(null);
    setError(null);
    const qs = collectionId ? `?collectionId=${encodeURIComponent(collectionId)}` : "";
    apiFetch(`/v1/sets/${encodeURIComponent(code)}/checklist${qs}`)
      .then(async (r) => {
        if (r.status === 404) throw new Error("Set not found.");
        if (!r.ok) throw new Error("Couldn't load this set.");
        const d = await r.json();
        setData({ set: d.set, completion: d.completion ?? { setCode: code }, cards: d.cards ?? [] });
      })
      .catch((e: Error) => setError(e.message));
  }, [code, collectionId]);

  const c = data?.completion;
  const visible = (data?.cards ?? []).filter((card) => !missingOnly || !card.ownedQuantity);
  const base = visible.filter((card) => card.inBaseSet);
  const extras = visible.filter((card) => !card.inBaseSet);
  const back = collectionId ? `/sets?collection=${encodeURIComponent(collectionId)}` : "/sets";

  return (
    <AppLayout>
      <div className="page">
        <Link to={back} className="back-link">← All sets</Link>
        {error ? (
          <p className="error-msg">{error}</p>
        ) : !data || !c ? (
          <p className="loading">Loading…</p>
        ) : (
          <>
            <div className="page-header">
              <div>
                <h1 className="set-title"><SetIcon set={data.set} size={28} /> {data.set.name}</h1>
                <p className="page-subtitle">
                  {data.set.code.toUpperCase()}
                  {data.set.releasedAt && ` · released ${data.set.releasedAt}`}
                  {" · "}Base set {c.ownedBase ?? 0} / {c.baseTotal ?? 0} ({percent(c.ownedBase, c.baseTotal)}%)
                  {(c.printingTotal ?? 0) > (c.baseTotal ?? 0) && <> · All printings {c.ownedPrintings ?? 0} / {c.printingTotal}</>}
                  {" · "}{c.ownedCopies ?? 0} {c.ownedCopies === 1 ? "copy" : "copies"}
                </p>
              </div>
            </div>

            <div className="set-filters">
              <select value={collectionId} onChange={(e) => setParam("collection", e.target.value)} aria-label="Collection">
                <option value="">All collections</option>
                {collections.map((col) => <option key={col.id} value={col.id}>{col.name}</option>)}
              </select>
              <label className="checkbox-label">
                <input type="checkbox" checked={missingOnly} onChange={(e) => setParam("missing", e.target.checked ? "1" : "")} />
                Missing only
              </label>
            </div>

            {visible.length === 0 ? (
              <p className="loading">{missingOnly ? "Nothing missing. Set complete!" : "No cards in this set yet. Try a Scryfall sync."}</p>
            ) : (
              <>
                <ChecklistGrid cards={base} />
                {extras.length > 0 && (
                  <>
                    <h3 className="checklist-divider">Extras and variants</h3>
                    <ChecklistGrid cards={extras} />
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}

function ChecklistGrid({ cards }: { cards: SetChecklistCard[] }) {
  return (
    <div className="checklist-grid">
      {cards.map((card) => {
        const owned = card.ownedQuantity ?? 0;
        return (
          <a
            key={card.scryfallCardId}
            href={card.scryfallUri || undefined}
            target="_blank"
            rel="noopener noreferrer"
            className={`checklist-card${owned ? " checklist-owned" : " checklist-missing"}`}
            title={`${card.name} #${card.collectorNumber}${owned ? ` — own ${owned}` : " — missing"}`}
          >
            {card.imageUri ? <CardImage src={card.imageUri} alt={card.name} /> : <div className="checklist-noimage">{card.name}</div>}
            <span className="checklist-number">#{card.collectorNumber}</span>
            {owned > 0 && <span className="checklist-qty">×{owned}</span>}
          </a>
        );
      })}
    </div>
  );
}
