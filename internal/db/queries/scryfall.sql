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
INSERT INTO scryfall_cards (id, name, set_code, collector_number, image_uri, scryfall_uri, foil, nonfoil, prices_json, synced_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
ON DUPLICATE KEY UPDATE
  name             = VALUES(name),
  set_code         = VALUES(set_code),
  collector_number = VALUES(collector_number),
  image_uri        = VALUES(image_uri),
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

