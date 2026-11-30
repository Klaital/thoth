//go:build integration

package handler

import (
	"testing"

	thothv1 "github.com/klaital/thoth/internal/gen/thoth/v1"
)

func TestCollectionValueIntegration(t *testing.T) {
	sqlDB, q := fixture(t)
	for _, stmt := range []string{
		`INSERT INTO scryfall_cards (id, name, set_code, collector_number, image_uri, prices_json) VALUES
			('p1', 'Priced One', 'tst', '1', '', '{"usd": "1.50", "usd_foil": "4.25", "usd_etched": null}'),
			('p2', 'Priced Two', 'tst', '2', '', '{"usd": "0.10"}'),
			('p3', 'Unpriced', 'tst', '3', '', '{}')`,
		`INSERT INTO collections (id, owner_id, name, type, is_public) VALUES
			(101, 1, 'Binder', 'mtg_cards', 1),
			(102, 1, 'Vault', 'mtg_cards', 0),
			(103, 1, 'Boosters', 'mtg_sealed', 1)`,
		`INSERT INTO collection_cards (collection_id, scryfall_card_id, foil_treatment, quantity) VALUES
			(101, 'p1', 'nonfoil', 2), -- 2 x 1.50 = 3.00
			(101, 'p1', 'foil', 1),    -- 4.25
			(101, 'p1', 'etched', 3),  -- usd_etched is null: 0
			(101, 'p2', 'foil', 5),    -- no usd_foil key: 0
			(101, 'p2', 'nonfoil', 3), -- 3 x 0.10 = 0.30
			(101, 'p3', 'nonfoil', 1), -- no prices: 0
			(102, 'p1', 'nonfoil', 1)  -- 1.50`,
	} {
		if _, err := sqlDB.Exec(stmt); err != nil {
			t.Fatalf("seeding: %v", err)
		}
	}
	h := NewCollectionHandler(sqlDB, q)

	valueByName := func(resp *thothv1.ListCollectionsResponse) map[string]string {
		out := map[string]string{}
		for _, c := range resp.Collections {
			out[c.Name] = c.TotalValueUsd
		}
		return out
	}
	aliceID := alice

	t.Run("the owner sees each card collection's value and the total", func(t *testing.T) {
		resp := must[*thothv1.ListCollectionsResponse](t)(h.ListCollections(as(alice), &thothv1.ListCollectionsRequest{}))
		got := valueByName(resp)
		for name, want := range map[string]string{
			"Binder":   "7.55",
			"Vault":    "1.50",
			"Default":  "0.00", // created on first listing, empty
			"Boosters": "",     // sealed collections aren't valued
		} {
			if got[name] != want {
				t.Errorf("%s: got %q, want %q (all: %v)", name, got[name], want, got)
			}
		}
		if resp.TotalValueUsd != "9.05" {
			t.Errorf("total: got %q, want 9.05", resp.TotalValueUsd)
		}
	})

	t.Run("a visitor's total counts only public collections", func(t *testing.T) {
		resp := must[*thothv1.ListCollectionsResponse](t)(h.ListCollections(as(bob), &thothv1.ListCollectionsRequest{OwnerId: &aliceID}))
		if got := valueByName(resp); len(got) != 2 || got["Binder"] != "7.55" {
			t.Errorf("got %v, want only Binder (7.55) and Boosters", got)
		}
		if resp.TotalValueUsd != "7.55" {
			t.Errorf("total: got %q, want 7.55", resp.TotalValueUsd)
		}
	})

	t.Run("a single collection carries its value", func(t *testing.T) {
		resp := must[*thothv1.GetCollectionResponse](t)(h.GetCollection(as(alice), &thothv1.GetCollectionRequest{Id: 101}))
		if resp.Collection.TotalValueUsd != "7.55" {
			t.Errorf("got %q, want 7.55", resp.Collection.TotalValueUsd)
		}
		resp = must[*thothv1.GetCollectionResponse](t)(h.GetCollection(as(alice), &thothv1.GetCollectionRequest{Id: 103}))
		if resp.Collection.TotalValueUsd != "" {
			t.Errorf("sealed: got %q, want empty", resp.Collection.TotalValueUsd)
		}
	})
}
