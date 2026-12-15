-- TH-31: set metadata for the set-completion views. printing_total is the
-- number of distinct collector numbers we hold for the set in scryfall_cards;
-- the sync recomputes it after each card load so completion queries never
-- have to count the catalog.
ALTER TABLE scryfall_sets
    ADD COLUMN set_type        VARCHAR(32) NULL AFTER released_at,
    ADD COLUMN digital         TINYINT(1)  NOT NULL DEFAULT 0 AFTER set_type,
    ADD COLUMN printed_size    INT         NULL AFTER digital,
    ADD COLUMN card_count      INT         NULL AFTER printed_size,
    ADD COLUMN parent_set_code VARCHAR(16) NULL AFTER card_count,
    ADD COLUMN printing_total  INT         NOT NULL DEFAULT 0 AFTER parent_set_code;

-- Fill printing_total from the catalog we already have, so totals are right
-- before the next sync. (Same as the RefreshSetPrintingTotals query.)
UPDATE scryfall_sets s
JOIN (
    SELECT set_code, COUNT(DISTINCT collector_number) AS n
    FROM scryfall_cards
    GROUP BY set_code
) t ON t.set_code = s.code
SET s.printing_total = t.n;
