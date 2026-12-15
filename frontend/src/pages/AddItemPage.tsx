import { useEffect, useState, useCallback } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { apiFetch } from "../api/auth";
import {
  Collection,
  CardItem,
  SealedItem,
  BookDvdItem,
  FOIL_TREATMENT_LABELS,
  LANGUAGE_OPTIONS,
  BulkImportEntry,
} from "../api/types";
import AppLayout from "../components/AppLayout";
import AddCardItemForm, { Printing } from "../components/AddCardItemForm";
import AddSealedItemForm from "../components/AddSealedItemForm";
import BulkImportForm from "../components/BulkImportForm";
import AddBookDvdItemForm from "../components/AddBookDvdItemForm";
import { MOXFIELD_LINE, isBoardHeader } from "../api/deckText";
import { formatUsd, unitPriceUsd } from "../api/price";
import { changeItemQuantity } from "../api/quantity";
import QuantityStepper from "../components/QuantityStepper";

type AnyItem = CardItem | SealedItem | BookDvdItem;

const RECENT_LIMIT = 20;

// Cards worth more than this each are marked as valuable in the recent list.
const VALUABLE_USD = 1;

const SEALED_BULK_PLACEHOLDER = `Reality Fracture Play Booster Display
Reality Fracture Collector Booster Display
Secret Lair x The Hobbit: Smaug's Spoils Foil Edition`;

const CARD_BULK_PLACEHOLDER = `4 Lightning Bolt (M20) 141
1 Teferi, Hero of Dominaria (DOM) 207
1 Sol Ring (C21) 263 *F*`;

function itemsEndpoint(type: Collection["type"], id: string): string | null {
  switch (type) {
    case "COLLECTION_TYPE_MTG_CARDS":
      return `/v1/collections/${id}/cards`;
    case "COLLECTION_TYPE_MTG_SEALED":
      return `/v1/collections/${id}/sealed`;
    case "COLLECTION_TYPE_BOOKS":
    case "COLLECTION_TYPE_DVDS":
      return `/v1/collections/${id}/items`;
    default:
      return null;
  }
}

function describeCardLine(line: string): { label: string; quantity: number } | null {
  if (isBoardHeader(line)) return null;
  const m = MOXFIELD_LINE.exec(line);
  if (!m) return { label: line, quantity: 1 };
  return { label: `${m[2]} · ${m[3].toUpperCase()} #${m[4]}`, quantity: Number(m[1]) };
}

function sortedNewestFirst(items: AnyItem[]): AnyItem[] {
  return [...items].sort((a, b) => Number(BigInt(b.id) - BigInt(a.id)));
}

// Items added to on this page come first, latest first, so adding a dupe
// brings its existing row to the top; the rest keep their newest-first order.
function addedToFirst(items: AnyItem[], addedIds: string[]): AnyItem[] {
  const rank = new Map(addedIds.map((id, i) => [id, i]));
  const added = items.filter((i) => rank.has(i.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  return [...added, ...items.filter((i) => !rank.has(i.id))];
}

// Whether a recent item is the same printing as the card being added, and the
// same finish once one has been chosen.
function isSamePrinting(item: AnyItem | undefined, printing: Printing | null): boolean {
  if (!item || !printing) return false;
  const c = item as CardItem;
  return c.scryfallCardId === printing.scryfallCardId
    && (printing.foilTreatment === undefined || c.foilTreatment === printing.foilTreatment);
}

function CoinIcon() {
  return (
    <svg className="coin-icon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <circle cx="8" cy="8" r="4.5" fill="none" stroke="var(--surface)" strokeWidth="1.2" />
    </svg>
  );
}

function itemLabel(item: AnyItem, type: Collection["type"]): string {
  if (type === "COLLECTION_TYPE_MTG_CARDS") {
    const c = item as CardItem;
    const lang = c.language && c.language !== "en" ? ` · ${c.language.toUpperCase()}` : "";
    return `${c.cardName} · ${c.setCode.toUpperCase()} #${c.collectorNumber} · ${FOIL_TREATMENT_LABELS[c.foilTreatment]}${lang}`;
  }
  if (type === "COLLECTION_TYPE_MTG_SEALED") {
    const s = item as SealedItem;
    const base = s.name || (s.setCode ? s.setCode.toUpperCase() : "");
    return base || "Sealed item";
  }
  return (item as BookDvdItem).title;
}

// Quantity and, for cards, unit price on the right of a recent row. Card rows
// always show the quantity; other item types only when it's more than one.
// With onQuantityChange, the quantity gets +/- buttons instead.
function RecentAmount({ quantity, item, type, onQuantityChange }: {
  quantity: number;
  item?: AnyItem;
  type: Collection["type"];
  onQuantityChange?: (id: string, delta: 1 | -1) => void;
}) {
  const qty = onQuantityChange && item
    ? <QuantityStepper id={item.id} quantity={quantity} editable onQuantityChange={onQuantityChange} />
    : <span className="recent-qty">×{quantity}</span>;
  if (type !== "COLLECTION_TYPE_MTG_CARDS") {
    return quantity > 1 || onQuantityChange ? qty : null;
  }
  const card = item as CardItem | undefined;
  const unit = card ? unitPriceUsd(card.pricesJson, card.foilTreatment) : null;
  return (
    <span className="recent-amount">
      {qty}
      {unit !== null && (unit > VALUABLE_USD ? (
        <span className="recent-price valuable" title="Valuable card: price per card">
          <CoinIcon />{formatUsd(unit)} ea
        </span>
      ) : (
        <span className="recent-price" title="Price per card">{formatUsd(unit)} ea</span>
      ))}
    </span>
  );
}

export default function AddItemPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [collection, setCollection] = useState<Collection | null>(null);
  const [loading, setLoading] = useState(true);
  const [recentItems, setRecentItems] = useState<AnyItem[]>([]);
  const [addCount, setAddCount] = useState(0);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkLanguage, setBulkLanguage] = useState("en");
  // Lines of the latest bulk import, shown above the other recent items.
  const [bulkEntries, setBulkEntries] = useState<BulkImportEntry[]>([]);
  // Why the last +/- on a recent item was refused.
  const [quantityError, setQuantityError] = useState<string | null>(null);
  // The printing and finish being added in the single-card form; recent rows
  // of the same printing are highlighted so dupes can be shelved together.
  const [addingPrinting, setAddingPrinting] = useState<Printing | null>(null);
  // Ids of items added to on this page, latest first.
  const [addedIds, setAddedIds] = useState<string[]>([]);

  useEffect(() => {
    apiFetch(`/v1/collections/${id}`)
      .then((r) => r.json())
      .then((data) => setCollection(data.collection ?? null))
      .finally(() => setLoading(false));
  }, [id]);

  const fetchRecent = useCallback(async () => {
    if (!collection) return;
    const endpoint = itemsEndpoint(collection.type, id!);
    if (!endpoint) return;
    const r = await apiFetch(endpoint);
    if (!r.ok) return;
    const data = await r.json();
    setRecentItems(sortedNewestFirst(data.items ?? []));
  }, [collection, id]);

  useEffect(() => {
    fetchRecent();
  }, [fetchRecent, addCount]);

  function onSuccess() {
    navigate(`/collections/${id}`);
  }

  function onItemAdded(itemId?: string) {
    if (itemId) setAddedIds((prev) => [itemId, ...prev.filter((i) => i !== itemId)]);
    setAddCount((c) => c + 1);
  }

  async function handleQuantityChange(itemId: string, delta: 1 | -1) {
    const item = recentItems.find((i) => i.id === itemId);
    if (!collection || !item) return;
    const err = await changeItemQuantity(collection.type, item, delta, (id, patch) =>
      setRecentItems((prev) => prev.map((i) => (i.id === id ? ({ ...i, ...patch } as AnyItem) : i))),
    );
    setQuantityError(err);
  }

  if (loading) return <AppLayout><p className="loading">Loading…</p></AppLayout>;
  if (!collection) return <AppLayout><p className="error-page">Collection not found.</p></AppLayout>;

  const collectionId = Number(id);

  // Items from the latest bulk import are already listed via bulkEntries.
  const bulkItemIds = new Set(bulkEntries.flatMap((e) => (e.item ? [(e.item as AnyItem).id] : [])));
  const olderItems = addedToFirst(recentItems, addedIds).filter((i) => !bulkItemIds.has(i.id)).slice(0, RECENT_LIMIT);

  function dupeClass(item: AnyItem | undefined): string {
    return collection!.type === "COLLECTION_TYPE_MTG_CARDS" && isSamePrinting(item, addingPrinting) ? " dupe" : "";
  }

  function switchMode(bulk: boolean) {
    setBulkMode(bulk);
    setBulkEntries([]);
  }

  return (
    <AppLayout>
      <div className="page">
        <Link to={`/collections/${id}`} className="back-link">← Back to {collection.name}</Link>

        <div className="add-item-layout">
          <div className="form-card">
            <h1>Add Item</h1>
            {collection.type !== "COLLECTION_TYPE_BOOKS" && collection.type !== "COLLECTION_TYPE_DVDS" && (
              <div className="mode-toggle" role="group" aria-label="Add mode">
                <button type="button" aria-pressed={!bulkMode} onClick={() => switchMode(false)}>
                  Single item
                </button>
                <button type="button" aria-pressed={bulkMode} onClick={() => switchMode(true)}>
                  Bulk import
                </button>
              </div>
            )}
            {collection.type === "COLLECTION_TYPE_MTG_CARDS" && (
              bulkMode ? (
                <BulkImportForm
                  url={`/v1/collections/${id}/cards/bulk`}
                  extraBody={{ language: bulkLanguage }}
                  extraFields={
                    <div className="field">
                      <label htmlFor="bulk-language">Language of imported cards</label>
                      <select
                        id="bulk-language"
                        value={bulkLanguage}
                        onChange={(e) => setBulkLanguage(e.target.value)}
                      >
                        {LANGUAGE_OPTIONS.map((l) => (
                          <option key={l.code} value={l.code}>{l.label}</option>
                        ))}
                      </select>
                    </div>
                  }
                  placeholder={CARD_BULK_PLACEHOLDER}
                  describeLine={describeCardLine}
                  onProgress={setBulkEntries}
                  help={
                    <>
                      Moxfield format: <em>&lt;qty&gt; &lt;name&gt; (&lt;set&gt;) &lt;number&gt;</em>, with an
                      optional <code>*F*</code> (foil) or <code>*E*</code> (etched) at the end. The set and collector
                      number are required. Deck section headers (<code>Commander</code>, <code>Sideboard</code>, …)
                      are skipped; to build a deck, import into a deck instead.
                    </>
                  }
                  onSuccess={onSuccess}
                  onItemAdded={onItemAdded}
                />
              ) : (
                <AddCardItemForm
                  collectionId={collectionId}
                  onDone={onSuccess}
                  onItemAdded={onItemAdded}
                  onPrintingChange={setAddingPrinting}
                />
              )
            )}
            {collection.type === "COLLECTION_TYPE_MTG_SEALED" && (
              bulkMode ? (
                <BulkImportForm
                  url={`/v1/collections/${id}/sealed/bulk`}
                  placeholder={SEALED_BULK_PLACEHOLDER}
                  onProgress={setBulkEntries}
                  help={
                    <>
                      Lines with "Play Booster" or "Collector Booster" are read as{" "}
                      <em>&lt;set name&gt; &lt;product&gt;</em>. Everything else is added as a Secret Lair.
                      Repeated lines increase the quantity.
                    </>
                  }
                  onSuccess={onSuccess}
                  onItemAdded={onItemAdded}
                />
              ) : (
                <AddSealedItemForm collectionId={collectionId} onSuccess={onSuccess} onItemAdded={onItemAdded} />
              )
            )}
            {(collection.type === "COLLECTION_TYPE_BOOKS" || collection.type === "COLLECTION_TYPE_DVDS") && (
              <AddBookDvdItemForm collectionId={collectionId} onSuccess={onSuccess} onItemAdded={onItemAdded} />
            )}
          </div>

          <div className="recent-items-panel">
            <h2>Recently added</h2>
            {quantityError && <p className="error-msg" role="alert">{quantityError}</p>}
            {bulkEntries.length === 0 && olderItems.length === 0 ? (
              <p className="recent-empty">Nothing yet.</p>
            ) : (
              <ol className="recent-list">
                {bulkEntries.map((e) => (
                  <li
                    key={`bulk-${e.lineNumber}`}
                    className={`recent-row ${e.status}${dupeClass(e.item as AnyItem | undefined)}`}
                  >
                    {e.status === "failed" && <span className="recent-failed-mark" aria-label="Failed">✕</span>}
                    <div className="recent-info">
                      <span>{e.item ? itemLabel(e.item as AnyItem, collection.type) : e.label}</span>
                      {e.error && <span className="recent-error">{e.error}</span>}
                      {e.warning && <span className="recent-warning">{e.warning}</span>}
                    </div>
                    <RecentAmount quantity={e.quantity} item={e.item as AnyItem | undefined} type={collection.type} />
                  </li>
                ))}
                {olderItems.map((item) => (
                  <li key={item.id} className={`recent-row${dupeClass(item)}`}>
                    {itemLabel(item, collection.type)}
                    <RecentAmount quantity={item.quantity} item={item} type={collection.type} onQuantityChange={handleQuantityChange} />
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
