-- name: GetCollectionByID :one
SELECT * FROM collections WHERE id = ? LIMIT 1;

-- name: ListCollectionsByOwner :many
SELECT * FROM collections WHERE owner_id = ? ORDER BY created_at DESC;

-- name: ListPublicCollectionsByOwner :many
SELECT * FROM collections WHERE owner_id = ? AND is_public = 1 ORDER BY created_at DESC;

-- name: CreateCollection :execresult
INSERT INTO collections (owner_id, name, description, type, is_public)
VALUES (?, ?, ?, ?, ?);

-- name: UpdateCollection :exec
UPDATE collections
SET name = ?, description = ?, is_public = ?, updated_at = CURRENT_TIMESTAMP
WHERE id = ?;

-- name: DeleteCollection :exec
DELETE FROM collections WHERE id = ?;

-- name: GetDefaultCollection :one
SELECT * FROM collections WHERE owner_id = ? AND is_default = 1 LIMIT 1;

-- name: CreateDefaultCollection :execresult
-- INSERT IGNORE: a concurrent request may have created it first (unique
-- uq_collections_default); the caller re-reads with GetDefaultCollection.
INSERT IGNORE INTO collections (owner_id, name, type, is_default)
VALUES (?, 'Default', 'mtg_cards', 1);

-- Market value of the cards in each of an owner's card collections, in whole
-- cents, at the finish-specific USD price from the latest Scryfall sync.
-- Printings without a price count as zero. Collections with no cards have no
-- row. (JSON_EXTRACT rather than JSON_VALUE, which needs MySQL 8.0.21.)
-- name: ListCollectionValuesByOwner :many
SELECT cc.collection_id,
       CAST(ROUND(COALESCE(SUM(cc.quantity * CAST(NULLIF(JSON_UNQUOTE(CASE cc.foil_treatment
             WHEN 'foil'   THEN JSON_EXTRACT(sc.prices_json, '$.usd_foil')
             WHEN 'etched' THEN JSON_EXTRACT(sc.prices_json, '$.usd_etched')
             ELSE               JSON_EXTRACT(sc.prices_json, '$.usd')
           END), 'null') AS DECIMAL(12,2))), 0) * 100) AS SIGNED) AS value_cents
FROM collection_cards cc
JOIN collections c ON c.id = cc.collection_id
JOIN scryfall_cards sc ON sc.id = cc.scryfall_card_id
WHERE c.owner_id = ?
GROUP BY cc.collection_id;

-- name: GetCollectionValue :one
SELECT CAST(ROUND(COALESCE(SUM(cc.quantity * CAST(NULLIF(JSON_UNQUOTE(CASE cc.foil_treatment
             WHEN 'foil'   THEN JSON_EXTRACT(sc.prices_json, '$.usd_foil')
             WHEN 'etched' THEN JSON_EXTRACT(sc.prices_json, '$.usd_etched')
             ELSE               JSON_EXTRACT(sc.prices_json, '$.usd')
           END), 'null') AS DECIMAL(12,2))), 0) * 100) AS SIGNED) AS value_cents
FROM collection_cards cc
JOIN scryfall_cards sc ON sc.id = cc.scryfall_card_id
WHERE cc.collection_id = ?;
