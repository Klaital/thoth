ALTER TABLE scryfall_cards
    DROP KEY idx_scryfall_cards_illustration,
    DROP COLUMN image_uri_back,
    DROP COLUMN illustration_id,
    DROP COLUMN oracle_id;
