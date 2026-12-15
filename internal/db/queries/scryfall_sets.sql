-- name: UpsertScryfallSet :exec
INSERT INTO scryfall_sets (code, name, released_at, set_type, digital, printed_size, card_count, parent_set_code, icon_svg_uri, synced_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
ON DUPLICATE KEY UPDATE
  name            = VALUES(name),
  released_at     = VALUES(released_at),
  set_type        = VALUES(set_type),
  digital         = VALUES(digital),
  printed_size    = VALUES(printed_size),
  card_count      = VALUES(card_count),
  parent_set_code = VALUES(parent_set_code),
  icon_svg_uri    = VALUES(icon_svg_uri),
  synced_at       = VALUES(synced_at);

-- name: RefreshSetPrintingTotals :exec
-- Recounts the distinct printings we hold per set. Run after each card load.
UPDATE scryfall_sets s
LEFT JOIN (
  SELECT set_code, COUNT(DISTINCT collector_number) AS n
  FROM scryfall_cards
  GROUP BY set_code
) t ON t.set_code = s.code
SET s.printing_total = COALESCE(t.n, 0);

-- name: LookupSetCodeByName :one
SELECT code FROM scryfall_sets WHERE name = ? LIMIT 1;

-- name: ListSets :many
SELECT code, name, released_at, set_type, digital, printed_size, card_count, parent_set_code, printing_total, icon_svg_uri
FROM scryfall_sets
ORDER BY released_at DESC, code;

-- name: GetSet :one
SELECT code, name, released_at, set_type, digital, printed_size, card_count, parent_set_code, printing_total, icon_svg_uri
FROM scryfall_sets
WHERE code = ?;

-- Set completion for an owner's card collections, or one of them when
-- collection_id is non-zero. Only sets with at least one owned card appear.
-- A printing counts once whatever its finish, language or copy count. The base
-- set is the numbered collector numbers up to Scryfall's printed_size (all of
-- them when the set has no printed_size).
-- name: ListSetCompletion :many
SELECT sc.set_code,
       CAST(COUNT(DISTINCT sc.collector_number) AS SIGNED) AS owned_printings,
       CAST(COUNT(DISTINCT CASE
         WHEN s.printed_size IS NULL
           OR (sc.collector_number REGEXP '^[0-9]+$'
               AND CAST(sc.collector_number AS UNSIGNED) <= s.printed_size)
         THEN sc.collector_number END) AS SIGNED) AS owned_base,
       CAST(SUM(ci.quantity) AS SIGNED) AS owned_copies
FROM collection_cards ci
JOIN collections c     ON c.id = ci.collection_id
JOIN scryfall_cards sc ON sc.id = ci.scryfall_card_id
LEFT JOIN scryfall_sets s ON s.code = sc.set_code
WHERE c.owner_id = sqlc.arg('owner_id')
  AND (sqlc.arg('collection_id') = 0 OR c.id = sqlc.arg('collection_id'))
GROUP BY sc.set_code;

-- Every printing in a set with the owner's total copies of it (0 if none),
-- across their card collections or one of them when collection_id is non-zero.
-- name: ListSetChecklist :many
SELECT sc.id, sc.name, sc.collector_number, sc.image_uri, sc.scryfall_uri,
       CAST(COALESCE(o.qty, 0) AS SIGNED) AS owned_quantity
FROM scryfall_cards sc
LEFT JOIN (
  SELECT ci.scryfall_card_id, SUM(ci.quantity) AS qty
  FROM collection_cards ci
  JOIN collections c ON c.id = ci.collection_id
  JOIN scryfall_cards x ON x.id = ci.scryfall_card_id
  WHERE c.owner_id = sqlc.arg('owner_id')
    AND (sqlc.arg('collection_id') = 0 OR c.id = sqlc.arg('collection_id'))
    AND x.set_code = sqlc.arg('set_code')
  GROUP BY ci.scryfall_card_id
) o ON o.scryfall_card_id = sc.id
WHERE sc.set_code = sqlc.arg('set_code')
ORDER BY CAST(sc.collector_number AS UNSIGNED), sc.collector_number, sc.id;
