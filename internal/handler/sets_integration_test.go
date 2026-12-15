//go:build integration

package handler

import (
	"testing"

	"google.golang.org/grpc/codes"

	thothv1 "github.com/klaital/thoth/internal/gen/thoth/v1"
)

func TestSetsIntegration(t *testing.T) {
	sqlDB, q := fixture(t)
	for _, stmt := range []string{
		`INSERT INTO scryfall_sets (code, name, released_at, set_type, digital, printed_size, card_count) VALUES
			('tst', 'Test Set', '2020-01-01', 'expansion', 0, 3, 6),
			('emp', 'Empty Set', '2021-01-01', 'core', 0, NULL, 1)`,
		`INSERT INTO scryfall_cards (id, name, set_code, collector_number, image_uri, prices_json) VALUES
			('t1', 'Alpha', 'tst', '1', '', '{}'),
			('t2', 'Beta', 'tst', '2', '', '{}'),
			('t3', 'Gamma', 'tst', '3', '', '{}'),
			('t4', 'Alpha', 'tst', '4', '', '{}'),    -- variant past printed_size
			('t3a', 'Gamma', 'tst', '3a', '', '{}'),  -- non-numeric: not base
			('t10', 'Delta', 'tst', '10', '', '{}'),
			('e1', 'Solo', 'emp', '1', '', '{}')`,
		`INSERT INTO collections (id, owner_id, name, type) VALUES
			(201, 1, 'Binder', 'mtg_cards'),
			(202, 1, 'Vault', 'mtg_cards'),
			(203, 2, 'Bobs', 'mtg_cards')`,
		`INSERT INTO collection_cards (collection_id, scryfall_card_id, foil_treatment, language, quantity) VALUES
			(201, 't1', 'nonfoil', 'en', 2),
			(201, 't1', 'foil', 'en', 1),     -- same printing: counts once
			(202, 't1', 'nonfoil', 'ja', 1),  -- and again in another collection
			(202, 't4', 'nonfoil', 'en', 1),
			(202, 't3a', 'nonfoil', 'en', 1),
			(203, 't2', 'nonfoil', 'en', 5)   -- bob's`,
	} {
		if _, err := sqlDB.Exec(stmt); err != nil {
			t.Fatalf("seeding: %v", err)
		}
	}
	if err := q.RefreshSetPrintingTotals(as(alice)); err != nil {
		t.Fatal(err)
	}
	h := NewSetHandler(q)

	byCode := func(cs []*thothv1.SetCompletion) map[string]*thothv1.SetCompletion {
		m := map[string]*thothv1.SetCompletion{}
		for _, c := range cs {
			m[c.SetCode] = c
		}
		return m
	}

	t.Run("sets carry their metadata and printing totals", func(t *testing.T) {
		resp := must[*thothv1.ListSetsResponse](t)(h.ListSets(as(alice), &thothv1.ListSetsRequest{}))
		if len(resp.Sets) != 2 || resp.Sets[0].Code != "emp" {
			t.Fatalf("want 2 sets, newest first: %v", resp.Sets)
		}
		tst := resp.Sets[1]
		if tst.PrintedSize != 3 || tst.PrintingTotal != 6 || tst.SetType != "expansion" || tst.ReleasedAt != "2020-01-01" {
			t.Errorf("tst: %+v", tst)
		}
	})

	t.Run("completion across all collections", func(t *testing.T) {
		resp := must[*thothv1.ListSetCompletionResponse](t)(h.ListSetCompletion(as(alice), &thothv1.ListSetCompletionRequest{}))
		got := byCode(resp.Completions)
		tst := got["tst"]
		if tst.OwnedBase != 1 || tst.BaseTotal != 3 || tst.OwnedPrintings != 3 || tst.PrintingTotal != 6 || tst.OwnedCopies != 6 {
			t.Errorf("tst: %+v", tst)
		}
		emp := got["emp"]
		if emp == nil || emp.OwnedPrintings != 0 || emp.BaseTotal != 1 {
			t.Errorf("emp should be listed with nothing owned: %+v", emp)
		}
	})

	t.Run("completion for one collection", func(t *testing.T) {
		resp := must[*thothv1.ListSetCompletionResponse](t)(h.ListSetCompletion(as(alice), &thothv1.ListSetCompletionRequest{CollectionId: 201}))
		tst := byCode(resp.Completions)["tst"]
		if tst.OwnedBase != 1 || tst.OwnedPrintings != 1 || tst.OwnedCopies != 3 {
			t.Errorf("tst in Binder: %+v", tst)
		}
	})

	t.Run("someone else's collection is refused", func(t *testing.T) {
		_, err := h.ListSetCompletion(as(alice), &thothv1.ListSetCompletionRequest{CollectionId: 203})
		wantCode(t, err, codes.PermissionDenied)
		_, err = h.GetSetChecklist(as(alice), &thothv1.GetSetChecklistRequest{Code: "tst", CollectionId: 203})
		wantCode(t, err, codes.PermissionDenied)
	})

	t.Run("checklist marks owned printings in collector-number order", func(t *testing.T) {
		resp := must[*thothv1.GetSetChecklistResponse](t)(h.GetSetChecklist(as(alice), &thothv1.GetSetChecklistRequest{Code: "TST"}))
		var order []string
		owned := map[string]int32{}
		base := map[string]bool{}
		for _, c := range resp.Cards {
			order = append(order, c.CollectorNumber)
			owned[c.CollectorNumber] = c.OwnedQuantity
			base[c.CollectorNumber] = c.InBaseSet
		}
		if want := []string{"1", "2", "3", "3a", "4", "10"}; len(order) != len(want) || order[2] != "3" || order[3] != "3a" || order[5] != "10" {
			t.Errorf("order: got %v, want %v", order, want)
		}
		if owned["1"] != 4 || owned["2"] != 0 || owned["4"] != 1 || owned["3a"] != 1 {
			t.Errorf("owned quantities: %v (bob's copies must not count)", owned)
		}
		if !base["3"] || base["3a"] || base["4"] {
			t.Errorf("base flags: %v", base)
		}
		c := resp.Completion
		if c.OwnedBase != 1 || c.BaseTotal != 3 || c.OwnedPrintings != 3 || c.PrintingTotal != 6 || c.OwnedCopies != 6 {
			t.Errorf("checklist completion should match ListSetCompletion: %+v", c)
		}
	})

	t.Run("unknown set", func(t *testing.T) {
		_, err := h.GetSetChecklist(as(alice), &thothv1.GetSetChecklistRequest{Code: "nope"})
		wantCode(t, err, codes.NotFound)
	})
}
