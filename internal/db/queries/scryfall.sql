-- name: SearchScryfallCards :many
SELECT * FROM scryfall_cards
WHERE name LIKE CONCAT('%', ?, '%')
ORDER BY name
LIMIT 20;

-- name: SearchScryfallCardsBySet :many
SELECT * FROM scryfall_cards
WHERE name LIKE CONCAT('%', ?, '%')
  AND set_code = ?
ORDER BY name
LIMIT 20;

-- A numeric search matches collector numbers exactly and names containing
-- the number (some card names are numeric); collector-number hits sort first.
-- name: SearchScryfallCardsByNumberOrName :many
SELECT * FROM scryfall_cards
WHERE collector_number = sqlc.arg('number')
   OR name LIKE CONCAT('%', sqlc.arg('number'), '%')
ORDER BY (collector_number = sqlc.arg('number')) DESC, name, set_code
LIMIT 20;

-- name: SearchScryfallCardsByNumberOrNameInSet :many
SELECT * FROM scryfall_cards
WHERE set_code = sqlc.arg('set_code')
  AND (collector_number = sqlc.arg('number')
       OR name LIKE CONCAT('%', sqlc.arg('number'), '%'))
ORDER BY (collector_number = sqlc.arg('number')) DESC, name
LIMIT 20;

-- name: GetScryfallCardByID :one
SELECT * FROM scryfall_cards WHERE id = ? LIMIT 1;

-- name: ListScryfallSetCodes :many
SELECT DISTINCT set_code FROM scryfall_cards ORDER BY set_code;

-- name: UpsertScryfallCard :exec
INSERT INTO scryfall_cards (id, name, set_code, collector_number, oracle_id, illustration_id, image_uri, image_uri_back, scryfall_uri, foil, nonfoil, prices_json, synced_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
ON DUPLICATE KEY UPDATE
  name             = VALUES(name),
  set_code         = VALUES(set_code),
  collector_number = VALUES(collector_number),
  oracle_id        = VALUES(oracle_id),
  illustration_id  = VALUES(illustration_id),
  image_uri        = VALUES(image_uri),
  image_uri_back   = VALUES(image_uri_back),
  scryfall_uri     = VALUES(scryfall_uri),
  foil             = VALUES(foil),
  nonfoil          = VALUES(nonfoil),
  prices_json      = VALUES(prices_json),
  synced_at        = VALUES(synced_at);

-- name: ListScryfallCardsBySetsAndNumbers :many
-- Batch printing lookup. Returns every card in any of the sets with any of the
-- numbers, a superset of the wanted pairs; callers pick out the exact pairs.
SELECT id, name, set_code, collector_number FROM scryfall_cards
WHERE set_code IN (sqlc.slice('set_codes')) AND collector_number IN (sqlc.slice('collector_numbers'))
ORDER BY id;


-- name: ListPrintingsByIllustration :many
-- Every printing that shares an illustration (same art), newest set first.
SELECT sc.* FROM scryfall_cards sc
LEFT JOIN scryfall_sets ss ON ss.code = sc.set_code
WHERE sc.illustration_id = ?
ORDER BY ss.released_at DESC, sc.set_code, sc.collector_number;

-- name: ListScryfallCardsByIDs :many
SELECT * FROM scryfall_cards WHERE id IN (sqlc.slice('ids'));

-- name: ListPrintingsByIllustrations :many
-- The printings of several illustrations at once, newest set first within
-- each. Used to list the alternate printings of identification candidates.
SELECT sc.*, ss.released_at AS set_released_at FROM scryfall_cards sc
LEFT JOIN scryfall_sets ss ON ss.code = sc.set_code
WHERE sc.illustration_id IN (sqlc.slice('illustration_ids'))
ORDER BY sc.illustration_id, ss.released_at DESC, sc.set_code, sc.collector_number;
