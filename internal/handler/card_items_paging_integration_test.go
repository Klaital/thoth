//go:build integration

package handler

import (
	"math"
	"slices"
	"testing"

	"google.golang.org/grpc/codes"
	"google.golang.org/protobuf/proto"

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

func TestListCardItemsFiltersIntegration(t *testing.T) {
	sqlDB, q := fixture(t)
	for _, stmt := range []string{
		`INSERT INTO collections (id, owner_id, name, type) VALUES (202, 1, 'Binder', 'mtg_cards')`,
		`UPDATE scryfall_cards SET prices_json = '{"usd": "0.50", "usd_foil": "6.00"}' WHERE id = 'cob-mh2'`,
		`UPDATE scryfall_cards SET prices_json = '{"usd": "12.00"}' WHERE id = 'cob-5ed'`,
		`UPDATE scryfall_cards SET prices_json = '{"usd": "1.00"}' WHERE id = 'sol-c21'`,
		// stp-sta has no price.
		`INSERT INTO collection_cards (id, collection_id, scryfall_card_id, foil_treatment, language, quantity) VALUES
			(1, 202, 'cob-mh2', 'nonfoil', 'en', 1),
			(2, 202, 'cob-mh2', 'foil',    'ja', 1),
			(3, 202, 'cob-5ed', 'nonfoil', 'en', 2),
			(4, 202, 'sol-c21', 'nonfoil', 'de', 1),
			(5, 202, 'stp-sta', 'nonfoil', 'en', 1)`,
	} {
		if _, err := sqlDB.Exec(stmt); err != nil {
			t.Fatalf("seeding: %v", err)
		}
	}
	h := NewCardItemHandler(sqlDB, q)

	for _, tc := range []struct {
		name string
		req  *thothv1.ListCardItemsRequest
		want []int64
	}{
		{"no filters", &thothv1.ListCardItemsRequest{}, []int64{1, 2, 3, 4, 5}},
		{"name, any case", &thothv1.ListCardItemsRequest{NameQuery: "of BRASS"}, []int64{1, 2, 3}},
		{"name wildcards match literally", &thothv1.ListCardItemsRequest{NameQuery: "o%"}, nil},
		{"set code, any case", &thothv1.ListCardItemsRequest{SetCode: "MH2"}, []int64{1, 2}},
		{"set and number", &thothv1.ListCardItemsRequest{SetCode: "5ed", CollectorNumber: "412"}, []int64{3}},
		{"number alone", &thothv1.ListCardItemsRequest{CollectorNumber: "263"}, []int64{4}},
		{"language", &thothv1.ListCardItemsRequest{Language: "ja"}, []int64{2}},
		// The foil printing is priced at usd_foil; unpriced cards never match.
		{"min price, inclusive", &thothv1.ListCardItemsRequest{MinPriceUsd: "1"}, []int64{2, 3, 4}},
		{"max price, inclusive", &thothv1.ListCardItemsRequest{MaxPriceUsd: "1.00"}, []int64{1, 4}},
		{"price range", &thothv1.ListCardItemsRequest{MinPriceUsd: "5", MaxPriceUsd: "10"}, []int64{2}},
		{"filters combine", &thothv1.ListCardItemsRequest{NameQuery: "brass", Language: "en", MaxPriceUsd: "5"}, []int64{1}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, pageSize := range []int32{0, 50} {
				req := proto.Clone(tc.req).(*thothv1.ListCardItemsRequest)
				req.CollectionId, req.PageSize = 202, pageSize
				resp := must[*thothv1.ListCardItemsResponse](t)(h.ListCardItems(as(alice), req))
				var got []int64
				for _, it := range resp.Items {
					got = append(got, it.Id)
				}
				if !slices.Equal(got, tc.want) || resp.TotalCount != int32(len(tc.want)) {
					t.Errorf("page size %d: got %v (total %d), want %v", pageSize, got, resp.TotalCount, tc.want)
				}
				// The value stays the whole collection's.
				if resp.TotalValueUsd != "31.50" {
					t.Errorf("page size %d: value %q, want 31.50", pageSize, resp.TotalValueUsd)
				}
			}
		})
	}

	t.Run("the total counts every page", func(t *testing.T) {
		resp := must[*thothv1.ListCardItemsResponse](t)(h.ListCardItems(as(alice), &thothv1.ListCardItemsRequest{
			CollectionId: 202, PageSize: 2, Page: 2, NameQuery: "brass",
		}))
		if len(resp.Items) != 1 || resp.Items[0].Id != 3 || resp.TotalCount != 3 {
			t.Errorf("got %d items, total %d; want [3], 3", len(resp.Items), resp.TotalCount)
		}
	})

	for _, req := range []*thothv1.ListCardItemsRequest{
		{NameQuery: "b"},
		{MinPriceUsd: "-1"},
		{MaxPriceUsd: "lots"},
		{Language: "not a language"},
	} {
		req.CollectionId = 202
		_, err := h.ListCardItems(as(alice), req)
		wantCode(t, err, codes.InvalidArgument)
	}
}
