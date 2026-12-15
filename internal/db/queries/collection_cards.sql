-- Owned cards: exact printings stored in a collection (table collection_cards).
-- Query names keep the CardItem prefix used by the API.

-- name: GetCardItemByID :one
SELECT ci.*, sc.name AS card_name, sc.set_code, sc.collector_number, sc.image_uri, sc.scryfall_uri, sc.prices_json
FROM collection_cards ci
JOIN scryfall_cards sc ON sc.id = ci.scryfall_card_id
WHERE ci.id = ? LIMIT 1;

-- name: ListCardItemsByCollection :many
SELECT ci.*, sc.name AS card_name, sc.set_code, sc.collector_number, sc.image_uri, sc.scryfall_uri, sc.prices_json
FROM collection_cards ci
JOIN scryfall_cards sc ON sc.id = ci.scryfall_card_id
WHERE ci.collection_id = ?
ORDER BY sc.name, ci.id;

-- Filters for the two queries below. An empty string or NULL leaves that
-- filter off. name_query matches anywhere in the name (LIKE syntax, so the
-- caller escapes % and _; empty matches every name). The price bounds are
-- inclusive, in whole cents, on the finish-specific USD price of one copy;
-- printings without a price never match a price bound. (Each bound appears
-- once, with an unpriced card coalesced to just outside it, because sqlc
-- splits a repeated argument.)

-- One page of a collection's cards matching the filters, in the same order
-- as ListCardItemsByCollection. The id tie-break keeps rows of the same name
-- from shifting between pages.
-- name: ListCardItemsFiltered :many
SELECT ci.*, sc.name AS card_name, sc.set_code, sc.collector_number, sc.image_uri, sc.scryfall_uri, sc.prices_json
FROM collection_cards ci
JOIN scryfall_cards sc ON sc.id = ci.scryfall_card_id
WHERE ci.collection_id = sqlc.arg('collection_id')
  AND sc.name LIKE CONCAT('%', sqlc.arg('name_query'), '%')
  AND (sqlc.arg('set_code') = '' OR sc.set_code = sqlc.arg('set_code'))
  AND (sqlc.arg('collector_number') = '' OR sc.collector_number = sqlc.arg('collector_number'))
  AND (sqlc.arg('language') = '' OR ci.language = sqlc.arg('language'))
  AND COALESCE(CAST(NULLIF(JSON_UNQUOTE(CASE ci.foil_treatment
         WHEN 'foil'   THEN JSON_EXTRACT(sc.prices_json, '$.usd_foil')
         WHEN 'etched' THEN JSON_EXTRACT(sc.prices_json, '$.usd_etched')
         ELSE               JSON_EXTRACT(sc.prices_json, '$.usd')
       END), 'null') AS DECIMAL(12,2)) * 100, -1)
      >= COALESCE(CAST(sqlc.narg('min_price_cents') AS SIGNED), -1)
  AND COALESCE(CAST(NULLIF(JSON_UNQUOTE(CASE ci.foil_treatment
         WHEN 'foil'   THEN JSON_EXTRACT(sc.prices_json, '$.usd_foil')
         WHEN 'etched' THEN JSON_EXTRACT(sc.prices_json, '$.usd_etched')
         ELSE               JSON_EXTRACT(sc.prices_json, '$.usd')
       END), 'null') AS DECIMAL(12,2)) * 100, 9223372036854775807)
      <= COALESCE(CAST(sqlc.narg('max_price_cents') AS SIGNED), 9223372036854775807)
ORDER BY sc.name, ci.id
LIMIT ? OFFSET ?;

-- name: CountCardItemsFiltered :one
SELECT COUNT(*)
FROM collection_cards ci
JOIN scryfall_cards sc ON sc.id = ci.scryfall_card_id
WHERE ci.collection_id = sqlc.arg('collection_id')
  AND sc.name LIKE CONCAT('%', sqlc.arg('name_query'), '%')
  AND (sqlc.arg('set_code') = '' OR sc.set_code = sqlc.arg('set_code'))
  AND (sqlc.arg('collector_number') = '' OR sc.collector_number = sqlc.arg('collector_number'))
  AND (sqlc.arg('language') = '' OR ci.language = sqlc.arg('language'))
  AND COALESCE(CAST(NULLIF(JSON_UNQUOTE(CASE ci.foil_treatment
         WHEN 'foil'   THEN JSON_EXTRACT(sc.prices_json, '$.usd_foil')
         WHEN 'etched' THEN JSON_EXTRACT(sc.prices_json, '$.usd_etched')
         ELSE               JSON_EXTRACT(sc.prices_json, '$.usd')
       END), 'null') AS DECIMAL(12,2)) * 100, -1)
      >= COALESCE(CAST(sqlc.narg('min_price_cents') AS SIGNED), -1)
  AND COALESCE(CAST(NULLIF(JSON_UNQUOTE(CASE ci.foil_treatment
         WHEN 'foil'   THEN JSON_EXTRACT(sc.prices_json, '$.usd_foil')
         WHEN 'etched' THEN JSON_EXTRACT(sc.prices_json, '$.usd_etched')
         ELSE               JSON_EXTRACT(sc.prices_json, '$.usd')
       END), 'null') AS DECIMAL(12,2)) * 100, 9223372036854775807)
      <= COALESCE(CAST(sqlc.narg('max_price_cents') AS SIGNED), 9223372036854775807);

-- name: UpsertCardItem :execresult
-- Adding to an existing row adds to its quantity. Notes are replaced only
-- when new ones are given: NULL or empty notes keep the row's notes.
INSERT INTO collection_cards (collection_id, scryfall_card_id, foil_treatment, language, quantity, notes)
VALUES (?, ?, ?, ?, ?, ?)
ON DUPLICATE KEY UPDATE
  quantity = quantity + VALUES(quantity),
  notes = COALESCE(NULLIF(VALUES(notes), ''), notes);

-- name: UpdateCardItem :exec
UPDATE collection_cards SET quantity = ?, notes = ?, language = ?
WHERE id = ?;

-- name: FindCardItem :one
SELECT * FROM collection_cards
WHERE collection_id = ? AND scryfall_card_id = ? AND foil_treatment = ? AND language = ?
LIMIT 1;

-- name: DeleteCardItem :exec
DELETE FROM collection_cards WHERE id = ?;

-- name: ListCardItemsByIDs :many
SELECT * FROM collection_cards
WHERE collection_id = ? AND id IN (sqlc.slice('ids'));

-- name: MoveCardItem :exec
UPDATE collection_cards SET collection_id = ? WHERE id = ?;

-- name: DeleteCardItemsByIDs :exec
DELETE FROM collection_cards
WHERE collection_id = ? AND id IN (sqlc.slice('ids'));

-- name: GetCardItemByKey :one
SELECT ci.*, sc.name AS card_name, sc.set_code, sc.collector_number, sc.image_uri, sc.scryfall_uri, sc.prices_json
FROM collection_cards ci
JOIN scryfall_cards sc ON sc.id = ci.scryfall_card_id
WHERE ci.collection_id = ? AND ci.scryfall_card_id = ? AND ci.foil_treatment = ? AND ci.language = ?
LIMIT 1;

-- name: ListCardItemsByCollectionAndCards :many
-- The collection's rows for the given printings, in any finish or language.
SELECT ci.*, sc.name AS card_name, sc.set_code, sc.collector_number, sc.image_uri, sc.scryfall_uri, sc.prices_json
FROM collection_cards ci
JOIN scryfall_cards sc ON sc.id = ci.scryfall_card_id
WHERE ci.collection_id = ? AND ci.scryfall_card_id IN (sqlc.slice('scryfall_card_ids'));

-- name: SearchCardItemsByOwner :many
SELECT ci.*, sc.name AS card_name, sc.set_code, sc.collector_number, sc.image_uri, sc.scryfall_uri, sc.prices_json
FROM collection_cards ci
JOIN scryfall_cards sc ON sc.id = ci.scryfall_card_id
JOIN collections c ON c.id = ci.collection_id
WHERE c.owner_id = ? AND sc.name LIKE CONCAT('%', sqlc.arg('name_query'), '%')
ORDER BY ci.collection_id, sc.name
LIMIT 1000;
