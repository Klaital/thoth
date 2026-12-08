-- TH-37: fields card identification needs. illustration_id groups printings
-- that share art (the camera can't tell those apart); image_uri_back keeps the
-- second face of double-faced cards, which image_uri drops.
ALTER TABLE scryfall_cards
    ADD COLUMN oracle_id       VARCHAR(36) NULL AFTER collector_number,
    ADD COLUMN illustration_id VARCHAR(36) NULL AFTER oracle_id,
    ADD COLUMN image_uri_back  TEXT        NULL AFTER image_uri,
    ADD KEY idx_scryfall_cards_illustration (illustration_id);
