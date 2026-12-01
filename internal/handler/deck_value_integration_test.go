//go:build integration

package handler

import (
	"testing"

	thothv1 "github.com/klaital/thoth/internal/gen/thoth/v1"
)

func TestDeckValueIntegration(t *testing.T) {
	sqlDB, q := fixture(t)
	for _, stmt := range []string{
		`UPDATE scryfall_cards SET prices_json = '{"usd": "3.00"}' WHERE id = 'cob-mh2'`,
		`UPDATE scryfall_cards SET prices_json = '{"usd": "9.00", "usd_foil": "12.00"}' WHERE id = 'cob-5ed'`,
		`UPDATE scryfall_cards SET prices_json = '{"usd": "20.00"}' WHERE id = 'atx-c16'`,
		// Sol Ring keeps '{}': no price at all.
		`INSERT INTO decks (id, owner_id, name, is_public) VALUES (301, 1, 'Atraxa', 1), (302, 1, 'Brass', 0)`,
		`INSERT INTO deck_cards (deck_id, card_name, preferred_scryfall_card_id, board, quantity) VALUES
			(301, 'City of Brass', NULL, 'main', 2),
			(301, 'Sol Ring', NULL, 'main', 1),
			(301, 'Atraxa, Praetors'' Voice', 'atx-c16', 'commander', 1),
			(302, 'City of Brass', 'cob-5ed', 'main', 1)`,
		`INSERT INTO collections (id, owner_id, name, type) VALUES (310, 1, 'Lands', 'mtg_cards')`,
		`INSERT INTO collection_cards (collection_id, scryfall_card_id, foil_treatment, quantity) VALUES (310, 'cob-5ed', 'foil', 1)`,
	} {
		if _, err := sqlDB.Exec(stmt); err != nil {
			t.Fatalf("seeding: %v", err)
		}
	}
	h := NewDeckHandler(sqlDB, q)

	t.Run("reference prices: preferred printing, else the cheapest, else none", func(t *testing.T) {
		resp := must[*thothv1.GetDeckOwnershipResponse](t)(h.GetDeckOwnership(as(alice), &thothv1.GetDeckOwnershipRequest{DeckId: 301}))
		want := map[string]string{
			"City of Brass":           "3.00",  // cheapest of 3.00 and 9.00
			"Atraxa, Praetors' Voice": "20.00", // preferred printing
			"Sol Ring":                "",      // no printing has a price
		}
		for _, c := range resp.Cards {
			got := ""
			if c.ReferencePriceUsd != nil {
				got = *c.ReferencePriceUsd
			}
			if got != want[c.CardName] {
				t.Errorf("%s: reference %q, want %q", c.CardName, got, want[c.CardName])
			}
		}
		// The owned foil City of Brass (12.00) fills one of two slots; the
		// other is missing at 3.00, plus Atraxa at 20.00.
		v := resp.Value
		if v.OwnedValueUsd != "12.00" || v.MissingValueUsd != "23.00" || v.TotalValueUsd != "35.00" {
			t.Errorf("owned/missing/total = %s/%s/%s, want 12.00/23.00/35.00", v.OwnedValueUsd, v.MissingValueUsd, v.TotalValueUsd)
		}

		resp = must[*thothv1.GetDeckOwnershipResponse](t)(h.GetDeckOwnership(as(alice), &thothv1.GetDeckOwnershipRequest{DeckId: 302}))
		if ref := resp.Cards[0].ReferencePriceUsd; ref == nil || *ref != "9.00" {
			t.Errorf("preferred City of Brass reference = %v, want 9.00", ref)
		}
	})

	t.Run("the owner's deck list carries values", func(t *testing.T) {
		resp := must[*thothv1.ListDecksResponse](t)(h.ListDecks(as(alice), &thothv1.ListDecksRequest{}))
		totals := map[string]string{}
		for _, d := range resp.Decks {
			if d.Value == nil {
				t.Fatalf("%s: no value", d.Name)
			}
			totals[d.Name] = d.Value.TotalValueUsd
		}
		if totals["Atraxa"] != "35.00" || totals["Brass"] != "12.00" {
			t.Errorf("totals = %v, want Atraxa 35.00, Brass 12.00", totals)
		}
	})

	t.Run("visitors see no values", func(t *testing.T) {
		owner := alice
		resp := must[*thothv1.ListDecksResponse](t)(h.ListDecks(as(bob), &thothv1.ListDecksRequest{OwnerId: &owner}))
		if len(resp.Decks) != 1 || resp.Decks[0].Value != nil {
			t.Errorf("got %v, want only the public deck, without a value", resp.Decks)
		}
	})
}
