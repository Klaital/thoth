package handler

import (
	"encoding/json"
	"testing"

	"github.com/klaital/thoth/internal/db"
)

func TestBuildOwnershipValue(t *testing.T) {
	deckCard := func(name string, qty int32) db.ListDeckCardsRow {
		return db.ListDeckCardsRow{CardName: name, Quantity: qty, Board: db.DeckCardsBoardMain}
	}
	copyRow := func(id uint64, name string, foil db.CollectionCardsFoilTreatment, prices string, qty int32, outHere, outTotal int64) db.ListOwnedCopiesForDeckRow {
		return db.ListOwnedCopiesForDeckRow{
			ID: id, CollectionID: 1, ScryfallCardID: name + "-printing", FoilTreatment: foil, Language: "en",
			Quantity: qty, CardName: name, PricesJson: json.RawMessage(prices),
			CheckedOutHere: outHere, CheckedOutTotal: outTotal,
		}
	}
	const nf, foil = db.CollectionCardsFoilTreatmentNonfoil, db.CollectionCardsFoilTreatmentFoil

	tests := []struct {
		name                  string
		deck                  []db.ListDeckCardsRow
		copies                []db.ListOwnedCopiesForDeckRow
		ref                   map[string]int64
		owned, missing, total string
		wantRef               map[string]string // card name -> reference_price_usd; absent = unset
	}{
		{
			name:  "nothing owned: every copy at the reference price",
			deck:  []db.ListDeckCardsRow{deckCard("Bolt", 4)},
			ref:   map[string]int64{"Bolt": 150},
			owned: "0.00", missing: "6.00", total: "6.00",
			wantRef: map[string]string{"Bolt": "1.50"},
		},
		{
			name: "owned copies at their own finish price, the rest at the reference",
			deck: []db.ListDeckCardsRow{deckCard("Bolt", 4)},
			copies: []db.ListOwnedCopiesForDeckRow{
				copyRow(1, "Bolt", foil, `{"usd": "1.00", "usd_foil": "5.00"}`, 1, 1, 1), // checked out here
				copyRow(2, "Bolt", nf, `{"usd": "1.00"}`, 1, 0, 0),                       // free, suggested
			},
			ref:   map[string]int64{"Bolt": 150},
			owned: "6.00", missing: "3.00", total: "9.00",
		},
		{
			name: "only as many owned copies as the deck needs count",
			deck: []db.ListDeckCardsRow{deckCard("Bolt", 1)},
			copies: []db.ListOwnedCopiesForDeckRow{
				copyRow(1, "Bolt", nf, `{"usd": "2.00"}`, 10, 0, 0),
			},
			ref:   map[string]int64{"Bolt": 150},
			owned: "2.00", missing: "0.00", total: "2.00",
		},
		{
			name: "copies checked out elsewhere aren't the deck's",
			deck: []db.ListDeckCardsRow{deckCard("Bolt", 2)},
			copies: []db.ListOwnedCopiesForDeckRow{
				copyRow(1, "Bolt", nf, `{"usd": "2.00"}`, 2, 0, 1), // one free, one in another deck
			},
			ref:   map[string]int64{"Bolt": 150},
			owned: "2.00", missing: "1.50", total: "3.50",
		},
		{
			name: "an owned copy without a price falls back to the reference",
			deck: []db.ListDeckCardsRow{deckCard("Bolt", 1)},
			copies: []db.ListOwnedCopiesForDeckRow{
				copyRow(1, "Bolt", nf, `{}`, 1, 0, 0),
			},
			ref:   map[string]int64{"Bolt": 150},
			owned: "1.50", missing: "0.00", total: "1.50",
		},
		{
			name:  "no price anywhere adds nothing",
			deck:  []db.ListDeckCardsRow{deckCard("Mystery", 3)},
			owned: "0.00", missing: "0.00", total: "0.00",
			wantRef: map[string]string{},
		},
		{
			name:  "a card on two boards is valued once for the summed quantity",
			deck:  []db.ListDeckCardsRow{deckCard("Bolt", 1), {CardName: "Bolt", Quantity: 1, Board: db.DeckCardsBoardSideboard}},
			ref:   map[string]int64{"Bolt": 150},
			owned: "0.00", missing: "3.00", total: "3.00",
		},
		{
			name: "copies checked out to the deck under a removed name add nothing",
			deck: []db.ListDeckCardsRow{deckCard("Bolt", 1)},
			copies: []db.ListOwnedCopiesForDeckRow{
				copyRow(1, "Shock", nf, `{"usd": "9.00"}`, 1, 1, 1),
			},
			ref:   map[string]int64{"Bolt": 150},
			owned: "0.00", missing: "1.50", total: "1.50",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			resp := buildOwnership(tt.deck, tt.copies, tt.ref)
			v := resp.Value
			if v.OwnedValueUsd != tt.owned || v.MissingValueUsd != tt.missing || v.TotalValueUsd != tt.total {
				t.Errorf("owned/missing/total = %s/%s/%s, want %s/%s/%s",
					v.OwnedValueUsd, v.MissingValueUsd, v.TotalValueUsd, tt.owned, tt.missing, tt.total)
			}
			for _, c := range resp.Cards {
				want, ok := tt.wantRef[c.CardName]
				if tt.wantRef == nil {
					continue
				}
				switch {
				case ok && (c.ReferencePriceUsd == nil || *c.ReferencePriceUsd != want):
					t.Errorf("%s reference = %v, want %s", c.CardName, c.ReferencePriceUsd, want)
				case !ok && c.ReferencePriceUsd != nil:
					t.Errorf("%s reference = %s, want unset", c.CardName, *c.ReferencePriceUsd)
				}
			}
		})
	}
}
