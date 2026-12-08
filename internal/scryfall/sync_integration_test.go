//go:build integration

package scryfall

import (
	"context"
	"database/sql"
	"encoding/json"
	"testing"

	"github.com/klaital/thoth/internal/db"
	"github.com/klaital/thoth/internal/testdb"
)

func TestBulkUpsertCVFields(t *testing.T) {
	sqlDB := testdb.New(t)
	ctx := context.Background()
	q := db.New(sqlDB)

	var cards []RawCard
	for _, s := range []string{
		`{"id":"bolt-a","name":"Lightning Bolt","set":"m10","collector_number":"146","oracle_id":"o-bolt","illustration_id":"ill-bolt","image_uris":{"normal":"https://img/bolt-a"},"prices":{}}`,
		`{"id":"bolt-b","name":"Lightning Bolt","set":"m11","collector_number":"149","oracle_id":"o-bolt","illustration_id":"ill-bolt","image_uris":{"normal":"https://img/bolt-b"},"prices":{}}`,
		`{"id":"delver","name":"Delver of Secrets // Insectile Aberration","set":"isd","collector_number":"51","oracle_id":"o-delver","prices":{},
		  "card_faces":[{"illustration_id":"ill-delver-f","image_uris":{"normal":"https://img/delver-f"}},
		                {"illustration_id":"ill-delver-b","image_uris":{"normal":"https://img/delver-b"}}]}`,
	} {
		var c RawCard
		if err := json.Unmarshal([]byte(s), &c); err != nil {
			t.Fatal(err)
		}
		cards = append(cards, c)
	}
	if err := bulkUpsert(ctx, sqlDB, cards); err != nil {
		t.Fatalf("upsert: %v", err)
	}

	delver, err := q.GetScryfallCardByID(ctx, "delver")
	if err != nil {
		t.Fatal(err)
	}
	if delver.ImageUri.String != "https://img/delver-f" || delver.ImageUriBack.String != "https://img/delver-b" {
		t.Errorf("delver images = %q / %q", delver.ImageUri.String, delver.ImageUriBack.String)
	}
	if delver.IllustrationID.String != "ill-delver-f" || delver.OracleID.String != "o-delver" {
		t.Errorf("delver ids = %q / %q", delver.IllustrationID.String, delver.OracleID.String)
	}

	bolts, err := q.ListPrintingsByIllustration(ctx, sql.NullString{String: "ill-bolt", Valid: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(bolts) != 2 {
		t.Fatalf("got %d printings of ill-bolt, want 2", len(bolts))
	}
	for _, b := range bolts {
		if b.ImageUriBack.Valid {
			t.Errorf("%s: single-faced card has a back image", b.ID)
		}
	}

	// Re-running is an update, and a cleared field goes back to NULL.
	cards[0].IllustrationID = ""
	if err := bulkUpsert(ctx, sqlDB, cards[:1]); err != nil {
		t.Fatalf("re-upsert: %v", err)
	}
	a, _ := q.GetScryfallCardByID(ctx, "bolt-a")
	if a.IllustrationID.Valid {
		t.Errorf("illustration id = %q after clearing, want NULL", a.IllustrationID.String)
	}
}
