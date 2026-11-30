//go:build integration

package handler

import (
	"context"
	"testing"

	thothv1 "github.com/klaital/thoth/internal/gen/thoth/v1"
)

func TestSearchCardsIntegration(t *testing.T) {
	sqlDB, q := fixture(t)
	// On top of the fixture: a card numbered 1996 in two sets, and a card
	// whose name contains that number.
	if _, err := sqlDB.Exec(`INSERT INTO scryfall_cards (id, name, set_code, collector_number, image_uri, prices_json) VALUES
		('zz-mh2', 'Zzyzx Road', 'mh2', '1996', '', '{}'),
		('aa-c21', 'Aardvark', 'c21', '1996', '', '{}'),
		('wc-mh2', 'World Champion 1996', 'mh2', '5', '', '{}')`); err != nil {
		t.Fatalf("seeding: %v", err)
	}
	h := NewScryfallHandler(q)
	ctx := context.Background()

	search := func(t *testing.T, query, setCode string) []string {
		t.Helper()
		resp := must[*thothv1.SearchCardsResponse](t)(h.SearchCards(ctx, &thothv1.SearchCardsRequest{Query: query, SetCode: setCode}))
		ids := make([]string, len(resp.Cards))
		for i, c := range resp.Cards {
			ids[i] = c.Id
		}
		return ids
	}
	wantIDs := func(t *testing.T, got []string, want ...string) {
		t.Helper()
		if len(got) != len(want) {
			t.Fatalf("got %v, want %v", got, want)
		}
		for i := range want {
			if got[i] != want[i] {
				t.Fatalf("got %v, want %v", got, want)
			}
		}
	}

	t.Run("a number matches collector numbers first, then names containing it", func(t *testing.T) {
		// Collector-number hits sort by name ahead of the name match.
		wantIDs(t, search(t, "1996", ""), "aa-c21", "zz-mh2", "wc-mh2")
	})

	t.Run("a set code narrows a number search to that set", func(t *testing.T) {
		wantIDs(t, search(t, "1996", "mh2"), "zz-mh2", "wc-mh2")
		wantIDs(t, search(t, "259", "mh2"), "cob-mh2")
		wantIDs(t, search(t, "259", "5ed"))
	})

	t.Run("the collector number must match exactly", func(t *testing.T) {
		// 26 is a prefix of 263 (Sol Ring) and 259 isn't; neither matches.
		wantIDs(t, search(t, "26", ""))
	})

	t.Run("surrounding spaces are ignored", func(t *testing.T) {
		wantIDs(t, search(t, " 263 ", ""), "sol-c21")
	})

	t.Run("names are still searched by substring", func(t *testing.T) {
		// Both printings share a name, so their order isn't defined.
		if got := search(t, "brass", ""); len(got) != 2 {
			t.Fatalf("got %v, want both City of Brass printings", got)
		}
		wantIDs(t, search(t, "brass", "5ed"), "cob-5ed")
	})
}
