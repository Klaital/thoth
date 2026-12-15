import { useEffect, useState } from "react";
import { useParams, Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiFetch, parseUserId } from "../api/auth";
import { errorMessage } from "../api/errors";
import { formatUsd, parsePrice, unitPriceUsd } from "../api/price";
import { changeItemQuantity, CollectionItem } from "../api/quantity";
import {
  Collection,
  COLLECTION_TYPE_LABELS,
  collectionTypeBadgeClass,
  CardItem,
  LANGUAGE_OPTIONS,
  languageLabel,
  SealedItem,
  BookDvdItem,
  FOIL_TREATMENT_LABELS,
  SEALED_ITEM_TYPE_LABELS,
} from "../api/types";
import AppLayout from "../components/AppLayout";
import QuantityStepper from "../components/QuantityStepper";
import CheckoutNote from "../components/CheckoutNote";
import EditableTitle from "../components/EditableTitle";
import { useAuth } from "../context/AuthContext";
import CardImage from "../components/CardImage";
import SetBadge from "../components/SetBadge";
import CardFilterBar, { CardFilters, cardFilterQuery, cardFiltersFromParams, cardFiltersToParams } from "../components/CardFilterBar";

// Card collections are paged by the server; other types are listed whole.
const PAGE_SIZE = 50;

export default function CollectionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { token } = useAuth();
  const navigate = useNavigate();
  const [collection, setCollection] = useState<Collection | null>(null);
  const [items, setItems] = useState<CardItem[] | SealedItem[] | BookDvdItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Why the last item edit was refused (e.g. lowering below checked-out copies).
  const [editError, setEditError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [moveTargets, setMoveTargets] = useState<Collection[]>([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(searchParams.get("page"))) || 1);
  // Card collections only; filtered by the server, so paging still works.
  const filters = cardFiltersFromParams(searchParams);
  const filterQuery = cardFilterQuery(filters);
  const filtering = filterQuery !== "";
  // Across all pages; from the server for card collections.
  const [totalCount, setTotalCount] = useState(0);
  const [totalValue, setTotalValue] = useState<number | null>(null);
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  useEffect(() => {
    apiFetch(`/v1/collections/${id}`).then(async (r) => {
      if (!r.ok) { setError("Collection not found."); setLoading(false); return; }
      const data = await r.json();
      const col: Collection | null = data.collection ?? null;
      setCollection(col);
      if (!col) setLoading(false);
    });
  }, [id]);

  // Keyed on id/type so a rename doesn't refetch the items.
  useEffect(() => {
    if (!collection) return;
    fetchItems(collection).finally(() => setLoading(false));
  }, [collection?.id, collection?.type, page, filterQuery]);

  const userId = token ? parseUserId(token) : null;
  const isOwner = collection && userId !== null && String(userId) === collection.ownerId;

  // The selection outlives paging and filtering, so it can hold rows that
  // aren't shown. Bulk actions apply to all of it; select all and invert
  // only touch the rows shown.
  const allIds = ((items ?? []) as Array<{ id: string }>).map((i) => i.id);
  const selectedIds = [...selected];
  const hiddenSelected = selectedIds.filter((i) => !allIds.includes(i)).length;

  // Other collections of the owner's that can hold this collection's items.
  useEffect(() => {
    if (!collection || !isOwner) return;
    apiFetch("/v1/collections").then(async (r) => {
      if (!r.ok) return;
      const data = await r.json();
      const all: Collection[] = data.collections ?? [];
      setMoveTargets(all.filter((c) => c.id !== collection.id && c.type === collection.type));
    });
  }, [collection?.id, collection?.type, isOwner]);

  // Loads the current page (and the collection's totals).
  async function fetchItems(col: Collection) {
    const endpoint = itemsEndpoint(col.type, id!);
    if (!endpoint) return;
    const paged = col.type === "COLLECTION_TYPE_MTG_CARDS";
    const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) }).toString();
    const url = paged ? `${endpoint}?${query}${filtering ? `&${filterQuery}` : ""}` : endpoint;
    const r = await apiFetch(url);
    if (!r.ok) return;
    const data = await r.json();
    const list = data.items ?? [];
    const total = paged ? Number(data.totalCount ?? 0) : list.length;
    // Past the end, e.g. after removing everything on the last page.
    if (paged && list.length === 0 && total > 0 && page > 1) {
      goToPage(Math.ceil(total / PAGE_SIZE), { replace: true });
      return;
    }
    setItems(list);
    setTotalCount(total);
    setTotalValue(paged ? parsePrice(data.totalValueUsd) : null);
  }

  function goToPage(n: number, opts?: { replace?: boolean }, f: CardFilters = filters) {
    const params = cardFiltersToParams(f);
    if (n > 1) params.set("page", String(n));
    setSearchParams(params, opts);
  }

  // A new filter starts from its first page. Replace, so typing doesn't
  // pile up history entries.
  function handleFiltersChange(f: CardFilters) {
    goToPage(1, { replace: true }, f);
  }

  async function handleDeleteCollection() {
    if (!confirm("Delete this collection? This cannot be undone.")) return;
    setDeleting(true);
    const resp = await apiFetch(`/v1/collections/${id}`, { method: "DELETE" });
    if (resp.ok) {
      navigate("/collections");
    } else {
      setDeleting(false);
    }
  }

  // The update replaces every field, so send the others unchanged.
  async function handleRename(name: string): Promise<string | null> {
    if (!collection) return null;
    const resp = await apiFetch(`/v1/collections/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name, description: collection.description ?? "", isPublic: collection.isPublic }),
    });
    if (!resp.ok) return errorMessage(resp, "Failed to rename the collection.");
    const data = await resp.json();
    if (data.collection) setCollection(data.collection);
    return null;
  }

  async function handleRemoveItem(itemId: string) {
    if (!collection) return;
    const endpoint = removeEndpoint(collection.type, itemId);
    if (!endpoint) return;
    const resp = await apiFetch(endpoint, { method: "DELETE" });
    if (resp.ok) {
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
      // Refetch: the next page's first item moves up and the totals change.
      await fetchItems(collection);
    }
  }

  function handleToggleSelect(itemId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  // Both throw on failure so the toolbar can report it.
  async function handleMoveSelected(targetId: string) {
    if (!collection) return;
    const resp = await apiFetch(`/v1/collections/${id}/move-items`, {
      method: "POST",
      body: JSON.stringify({ itemIds: selectedIds, targetCollectionId: targetId }),
    });
    if (!resp.ok) throw new Error("move failed");
    setSelected(new Set());
    await fetchItems(collection);
  }

  async function handleDeleteSelected() {
    if (!collection) return;
    const n = selectedIds.length;
    if (!confirm(`Remove ${n} item${n === 1 ? "" : "s"} from this collection? This cannot be undone.`)) return;
    const resp = await apiFetch(`/v1/collections/${id}/remove-items`, {
      method: "POST",
      body: JSON.stringify({ itemIds: selectedIds }),
    });
    if (!resp.ok) throw new Error("delete failed");
    setSelected(new Set());
    await fetchItems(collection);
  }

  async function handleQuantityChange(itemId: string, delta: 1 | -1) {
    if (!collection || !items) return;
    const current = (items as CollectionItem[]).find((i) => i.id === itemId);
    if (!current) return;
    const err = await changeItemQuantity(collection.type, current, delta, (id, patch) =>
      setItems((prev) =>
        prev ? (prev as CollectionItem[]).map((i) => (i.id === id ? { ...i, ...patch } : i)) as typeof prev : prev
      )
    );
    setEditError(err);
    // The collection's value is computed by the server.
    if (!err && totalValue !== null) await fetchItems(collection);
  }

  async function handleLanguageChange(itemId: string, language: string) {
    if (!collection || !items) return;
    const item = (items as CardItem[]).find((i) => i.id === itemId);
    if (!item) return;
    const resp = await apiFetch(`/v1/cards/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ quantity: item.quantity, notes: item.notes, language }),
    });
    setEditError(resp.ok ? null : await errorMessage(resp, "Failed to change the language."));
    if (!resp.ok) return;
    // Changing to a language the collection already holds for this printing
    // merges the rows: the selection follows the surviving row. Refetch, as
    // the row may also stop matching the filters.
    const mergedId: string | undefined = (await resp.json()).item?.id;
    if (mergedId && mergedId !== itemId) {
      setSelected((prev) => {
        if (!prev.has(itemId)) return prev;
        const next = new Set(prev);
        next.delete(itemId);
        next.add(mergedId);
        return next;
      });
    }
    await fetchItems(collection);
  }

  if (loading) return <AppLayout><p className="loading">Loading…</p></AppLayout>;
  if (error || !collection) return <AppLayout><p className="error-page">{error ?? "Collection not found."}</p></AppLayout>;

  const isCards = collection.type === "COLLECTION_TYPE_MTG_CARDS";
  const hasItems = items !== null && items.length > 0;

  return (
    <AppLayout>
      <div className="page">
        <Link to="/collections" className="back-link">← All collections</Link>
        {editError && <p className="error-msg" role="alert">{editError}</p>}

        <div className="detail-header">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
            <EditableTitle name={collection.name} editable={!!isOwner} label="collection" onRename={handleRename} />
            {isOwner && !collection.isDefault && (
              <button className="btn-danger" onClick={handleDeleteCollection} disabled={deleting}>
                {deleting ? "Deleting…" : "Delete"}
              </button>
            )}
          </div>
          {collection.description && <p className="desc">{collection.description}</p>}
          <div className="meta">
            <span className={collectionTypeBadgeClass(collection.type)}>
              {COLLECTION_TYPE_LABELS[collection.type]}
            </span>
            {collection.isDefault && <span className="badge" title="Your default card collection">Default</span>}
            {collection.isPublic && <span className="badge badge-public">Public</span>}
          </div>
        </div>

        <div className="page-header" style={{ marginBottom: 16 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
            Items{items !== null ? ` (${totalCount}${filtering ? " matching" : ""})` : ""}
          </h2>
          {isOwner && (
            <Link to={`/collections/${id}/add`}>
              <button className="btn-sm">+ Add item</button>
            </Link>
          )}
        </div>

        {isCards && (hasItems || filtering) && (
          <CardFilterBar value={filters} onChange={handleFiltersChange} />
        )}

        {!hasItems ? (
          <div className="empty-state" style={{ padding: "32px 0" }}>
            {filtering
              ? <p>No cards match these filters.</p>
              : <p>No items yet.{isOwner ? " Add one to get started." : ""}</p>}
          </div>
        ) : (
          <>
            {isOwner && (
              <SelectionToolbar
                selectedCount={selectedIds.length}
                hiddenCount={hiddenSelected}
                selectAllLabel={totalPages > 1 ? "Select all on this page" : filtering ? "Select all shown" : "Select all"}
                moveTargets={moveTargets}
                onSelectAll={() => setSelected((prev) => new Set([...prev, ...allIds]))}
                onInvert={() => setSelected((prev) => {
                  const next = new Set(prev);
                  for (const i of allIds) {
                    if (next.has(i)) next.delete(i);
                    else next.add(i);
                  }
                  return next;
                })}
                onClear={() => setSelected(new Set())}
                onMove={handleMoveSelected}
                onDelete={handleDeleteSelected}
              />
            )}
            {totalValue !== null && (
              <div className="collection-total">
                Collection value: <strong>{formatUsd(totalValue)}</strong>
              </div>
            )}
            <Pager page={page} totalPages={totalPages} onPage={goToPage} />
            <ItemList
              collection={collection}
              items={items}
              isOwner={!!isOwner}
              selected={selected}
              onToggleSelect={handleToggleSelect}
              onRemove={handleRemoveItem}
              onQuantityChange={handleQuantityChange}
              onLanguageChange={handleLanguageChange}
            />
            <Pager page={page} totalPages={totalPages} onPage={goToPage} />
          </>
        )}
      </div>
    </AppLayout>
  );
}

function Pager({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (n: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <nav className="pager" aria-label="Pages">
      <button className="btn-ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Previous</button>
      <span className="pager-status">Page {page} of {totalPages}</span>
      <button className="btn-ghost" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next →</button>
    </nav>
  );
}

interface SelectionToolbarProps {
  selectedCount: number;
  // Selected rows on other pages or hidden by the filters.
  hiddenCount: number;
  selectAllLabel: string;
  moveTargets: Collection[];
  onSelectAll: () => void;
  onInvert: () => void;
  onClear: () => void;
  onMove: (targetId: string) => Promise<void>;
  onDelete: () => Promise<void>;
}

function SelectionToolbar({ selectedCount, hiddenCount, selectAllLabel, moveTargets, onSelectAll, onInvert, onClear, onMove, onDelete }: SelectionToolbarProps) {
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  async function run(action: () => Promise<void>, failMsg: string) {
    setBusy(true);
    setFailed(null);
    try {
      await action();
    } catch {
      setFailed(failMsg);
    }
    setBusy(false);
  }

  const none = selectedCount === 0;
  return (
    <div className="selection-toolbar">
      <button className="btn-ghost" onClick={onSelectAll}>{selectAllLabel}</button>
      <button className="btn-ghost" onClick={onInvert}>Invert selection</button>
      <button className="btn-ghost" onClick={onClear} disabled={selectedCount === 0}>Clear selection</button>
      <span className="selection-count">
        {selectedCount} selected{hiddenCount > 0 && ` (${hiddenCount} not shown)`}
      </span>
      {failed && <span className="selection-error">{failed}</span>}
      <div className="selection-actions">
        <select
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          disabled={moveTargets.length === 0}
          aria-label="Collection to move selected items to"
        >
          <option value="">{moveTargets.length === 0 ? "No other compatible collections" : "Move to…"}</option>
          {moveTargets.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <button
          className="btn-sm"
          disabled={none || !target || busy}
          onClick={() => run(() => onMove(target), "Move failed.")}
        >
          Move
        </button>
        <button
          className="btn-danger"
          disabled={none || busy}
          onClick={() => run(onDelete, "Delete failed.")}
        >
          Delete
        </button>
      </div>
    </div>
  );
}

interface ItemListProps {
  collection: Collection;
  items: CardItem[] | SealedItem[] | BookDvdItem[];
  isOwner: boolean;
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onQuantityChange: (id: string, delta: 1 | -1) => void;
  onLanguageChange: (id: string, language: string) => void;
}

function ItemList({ collection, items, onLanguageChange, ...rowProps }: ItemListProps) {
  const type = collection.type;
  if (type === "COLLECTION_TYPE_MTG_CARDS") {
    return <CardItemList items={items as CardItem[]} onLanguageChange={onLanguageChange} {...rowProps} />;
  }
  if (type === "COLLECTION_TYPE_MTG_SEALED") {
    return <SealedItemList items={items as SealedItem[]} {...rowProps} />;
  }
  return <BookDvdItemList items={items as BookDvdItem[]} {...rowProps} />;
}

interface RowProps {
  isOwner: boolean;
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onQuantityChange: (id: string, delta: 1 | -1) => void;
}

function SelectCheckbox({ id, label, selected, onToggleSelect }: {
  id: string;
  label: string;
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
}) {
  return (
    <input
      type="checkbox"
      className="item-select"
      checked={selected.has(id)}
      onChange={() => onToggleSelect(id)}
      aria-label={`Select ${label}`}
    />
  );
}

function RemoveButton({ onRemove }: { onRemove: () => void }) {
  return (
    <button
      className="btn-ghost"
      onClick={onRemove}
      title="Remove from collection"
      style={{ color: "var(--danger)", flexShrink: 0, padding: "4px 8px", fontSize: 13 }}
    >
      ✕
    </button>
  );
}

function unitPrice(item: CardItem): number | null {
  return unitPriceUsd(item.pricesJson, item.foilTreatment);
}

type CardRowProps = RowProps & { onLanguageChange: (id: string, language: string) => void };

function CardItemList({ items, ...rowProps }: { items: CardItem[] } & CardRowProps) {
  return <CardRows items={items} {...rowProps} />;
}

function CardRows({ items, isOwner, selected, onToggleSelect, onRemove, onQuantityChange, onLanguageChange }: { items: CardItem[] } & CardRowProps) {
  return (
    <div className="item-list">
      {items.map((item) => {
        const unit = unitPrice(item);
        const subtotal = unit !== null ? unit * item.quantity : null;
        return (
          <div key={item.id} className={rowClass(selected, item.id)}>
            {isOwner && <SelectCheckbox id={item.id} label={item.cardName} selected={selected} onToggleSelect={onToggleSelect} />}
            {item.imageUri && (
              <CardImage src={item.imageUri} alt={item.cardName} className="card-thumb" />
            )}
            <div className="item-info">
              <span className="item-name">
                {item.scryfallUri ? (
                  <a href={item.scryfallUri} target="_blank" rel="noopener noreferrer" title="View on Scryfall">
                    {item.cardName}
                  </a>
                ) : item.cardName}
              </span>
              <span className="item-meta">
                <SetBadge code={item.setCode} /> #{item.collectorNumber} &middot; {FOIL_TREATMENT_LABELS[item.foilTreatment]}
                {!isOwner && item.language && item.language !== "en" && <> &middot; {languageLabel(item.language)}</>}
              </span>
              <CheckoutNote checkouts={item.checkouts} />
              {item.notes && <span className="item-notes">{item.notes}</span>}
            </div>
            {unit !== null && (
              <div className="item-price">
                <span className="price-unit">{formatUsd(unit)}</span>
                {item.quantity > 1 && subtotal !== null && (
                  <span className="price-subtotal">{formatUsd(subtotal)}</span>
                )}
              </div>
            )}
            {isOwner && (
              <select
                className="category-select"
                value={item.language || "en"}
                onChange={(e) => onLanguageChange(item.id, e.target.value)}
                aria-label={`Language of ${item.cardName}`}
              >
                {/* Keep an unlisted stored code selectable. */}
                {!LANGUAGE_OPTIONS.some((l) => l.code === (item.language || "en")) && (
                  <option value={item.language}>{languageLabel(item.language)}</option>
                )}
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l.code} value={l.code}>{l.label}</option>
                ))}
              </select>
            )}
            <QuantityStepper id={item.id} quantity={item.quantity} editable={isOwner} onQuantityChange={onQuantityChange} />
            {isOwner && <RemoveButton onRemove={() => onRemove(item.id)} />}
          </div>
        );
      })}
    </div>
  );
}

function SealedItemList({ items, isOwner, selected, onToggleSelect, onRemove, onQuantityChange }: { items: SealedItem[] } & RowProps) {
  return (
    <div className="item-list">
      {items.map((item) => {
        const typeLabel = SEALED_ITEM_TYPE_LABELS[item.itemType] ?? item.itemType;
        const displayName = item.name || (item.setCode ? item.setCode.toUpperCase() : null);
        return (
          <div key={item.id} className={rowClass(selected, item.id)}>
            {isOwner && <SelectCheckbox id={item.id} label={displayName ?? typeLabel} selected={selected} onToggleSelect={onToggleSelect} />}
            <div className="item-info">
              <span className="item-name">{displayName ?? typeLabel}</span>
              <span className="item-meta">
                {typeLabel}
                {item.setCode && <> &middot; <SetBadge code={item.setCode} showName /></>}
              </span>
              {item.notes && <span className="item-notes">{item.notes}</span>}
            </div>
            <QuantityStepper id={item.id} quantity={item.quantity} editable={isOwner} onQuantityChange={onQuantityChange} />
            {isOwner && <RemoveButton onRemove={() => onRemove(item.id)} />}
          </div>
        );
      })}
    </div>
  );
}

function BookDvdItemList({ items, isOwner, selected, onToggleSelect, onRemove, onQuantityChange }: { items: BookDvdItem[] } & RowProps) {
  return (
    <div className="item-list">
      {items.map((item) => (
        <div key={item.id} className={rowClass(selected, item.id)}>
          {isOwner && <SelectCheckbox id={item.id} label={item.title} selected={selected} onToggleSelect={onToggleSelect} />}
          <div className="item-info">
            <span className="item-name">{item.title}</span>
            {item.upc && <span className="item-meta">UPC: {item.upc}</span>}
            {item.notes && <span className="item-notes">{item.notes}</span>}
          </div>
          <QuantityStepper id={item.id} quantity={item.quantity} editable={isOwner} onQuantityChange={onQuantityChange} />
          {isOwner && <RemoveButton onRemove={() => onRemove(item.id)} />}
        </div>
      ))}
    </div>
  );
}

function rowClass(selected: Set<string>, id: string): string {
  return selected.has(id) ? "item-row selected" : "item-row";
}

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

function removeEndpoint(type: Collection["type"], itemId: string): string | null {
  switch (type) {
    case "COLLECTION_TYPE_MTG_CARDS":
      return `/v1/cards/${itemId}`;
    case "COLLECTION_TYPE_MTG_SEALED":
      return `/v1/sealed/${itemId}`;
    case "COLLECTION_TYPE_BOOKS":
    case "COLLECTION_TYPE_DVDS":
      return `/v1/items/${itemId}`;
    default:
      return null;
  }
}

