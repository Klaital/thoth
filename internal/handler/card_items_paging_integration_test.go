//go:build integration

package handler

import (
	"math"
	"testing"

	thothv1 "github.com/klaital/thoth/internal/gen/thoth/v1"
)

func TestListCardItemsPagingIntegration(t *testing.T) {
	sqlDB, q := fixture(t)
	for _, stmt := range []string{
		`INSERT INTO collections (id, owner_id, name, type) VALUES (201, 1, 'Big Binder', 'mtg_cards')`,
		// Every fixture printing in all three finishes: 6 x 3 = 18 rows.
		// The two City of Brass printings share a name, so ordering needs
		// the id tie-break.
		`INSERT INTO collection_cards (collection_id, scryfall_card_id, foil_treatment, quantity)
			SELECT 201, sc.id, f.finish, 1
			FROM scryfall_cards sc
			CROSS JOIN (SELECT 'nonfoil' AS finish UNION ALL SELECT 'foil' UNION ALL SELECT 'etched') f`,
		`UPDATE scryfall_cards SET prices_json = '{"usd": "2.00"}' WHERE id = 'cob-mh2'`,
	} {
		if _, err := sqlDB.Exec(stmt); err != nil {
			t.Fatalf("seeding: %v", err)
		}
	}
	h := NewCardItemHandler(sqlDB, q)
	list := func(t *testing.T, pageSize, page int32) *thothv1.ListCardItemsResponse {
		t.Helper()
		return must[*thothv1.ListCardItemsResponse](t)(h.ListCardItems(as(alice), &thothv1.ListCardItemsRequest{
			CollectionId: 201, PageSize: pageSize, Page: page,
		}))
	}
	ids := func(items []*thothv1.CardItem) []int64 {
		out := make([]int64, len(items))
		for i, it := range items {
			out[i] = it.Id
		}
		return out
	}

	all := list(t, 0, 0)
	if len(all.Items) != 18 || all.TotalCount != 18 {
		t.Fatalf("unpaged: got %d items, total %d; want 18", len(all.Items), all.TotalCount)
	}
	if all.TotalValueUsd != "2.00" {
		t.Errorf("unpaged value: got %q, want 2.00", all.TotalValueUsd)
	}

	t.Run("pages cover every row once, in the unpaged order", func(t *testing.T) {
		var paged []int64
		for page, wantLen := range []int{5, 5, 5, 3} {
			resp := list(t, 5, int32(page+1))
			if len(resp.Items) != wantLen {
				t.Fatalf("page %d: got %d items, want %d", page+1, len(resp.Items), wantLen)
			}
			if resp.TotalCount != 18 || resp.TotalValueUsd != "2.00" {
				t.Errorf("page %d: total %d, value %q; want 18, 2.00", page+1, resp.TotalCount, resp.TotalValueUsd)
			}
			paged = append(paged, ids(resp.Items)...)
		}
		want := ids(all.Items)
		for i := range want {
			if paged[i] != want[i] {
				t.Fatalf("paged order %v differs from unpaged %v", paged, want)
			}
		}
	})

	t.Run("past the last page is empty but still counted", func(t *testing.T) {
		for _, page := range []int32{5, math.MaxInt32} {
			resp := list(t, 5, page)
			if len(resp.Items) != 0 || resp.TotalCount != 18 {
				t.Errorf("page %d: got %d items, total %d; want 0, 18", page, len(resp.Items), resp.TotalCount)
			}
		}
	})

	t.Run("a page below 1 is the first page", func(t *testing.T) {
		first, zero := ids(list(t, 5, 1).Items), ids(list(t, 5, 0).Items)
		if len(zero) != 5 || zero[0] != first[0] || zero[4] != first[4] {
			t.Errorf("page 0 = %v, want page 1 = %v", zero, first)
		}
	})

	t.Run("the page size is capped", func(t *testing.T) {
		// 18 rows fit under the cap either way; the call must not fail.
		if resp := list(t, 10_000, 1); len(resp.Items) != 18 {
			t.Errorf("got %d items, want 18", len(resp.Items))
		}
	})
}
