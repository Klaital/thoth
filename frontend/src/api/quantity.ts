import { apiFetch } from "./auth";
import { errorMessage } from "./errors";
import { BookDvdItem, CardItem, Collection, SealedItem } from "./types";

export type CollectionItem = CardItem | SealedItem | BookDvdItem;

export function updateEndpoint(type: Collection["type"], itemId: string): string | null {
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

// The update endpoints replace every editable field, so send the item's
// current values back alongside the new quantity (notes would otherwise be
// cleared).
export function buildUpdateBody(
  type: Collection["type"],
  item: CollectionItem,
  quantity: number,
): Record<string, unknown> {
  if (type === "COLLECTION_TYPE_MTG_CARDS") {
    const c = item as CardItem;
    return { quantity, notes: c.notes };
  }
  if (type === "COLLECTION_TYPE_MTG_SEALED") {
    const s = item as SealedItem;
    return { itemType: s.itemType, setCode: s.setCode, name: s.name, quantity, notes: s.notes };
  }
  const b = item as BookDvdItem;
  return { title: b.title, quantity, notes: b.notes };
}

/**
 * Steps an item's quantity by one, never below 1. `apply` merges a patch into
 * the caller's copy of the item: it's called optimistically, again with the
 * server's version on success, and with the old quantity on failure.
 * Resolves to an error message when the server refused the change (e.g. the
 * new quantity is below the copies checked out to decks), otherwise null.
 */
export async function changeItemQuantity(
  type: Collection["type"],
  item: CollectionItem,
  delta: 1 | -1,
  apply: (itemId: string, patch: Partial<CollectionItem>) => void,
): Promise<string | null> {
  const endpoint = updateEndpoint(type, item.id);
  if (!endpoint) return null;
  const quantity = Math.max(1, item.quantity + delta);
  if (quantity === item.quantity) return null;

  apply(item.id, { quantity });
  const resp = await apiFetch(endpoint, {
    method: "PATCH",
    body: JSON.stringify(buildUpdateBody(type, item, quantity)),
  });
  if (!resp.ok) {
    apply(item.id, { quantity: item.quantity });
    return errorMessage(resp, "Failed to update the quantity.");
  }
  const data = await resp.json();
  if (data.item) apply(item.id, data.item);
  return null;
}
