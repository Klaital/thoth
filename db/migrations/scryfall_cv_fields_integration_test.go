//go:build integration

package migrations_test

import (
	"testing"

	"github.com/klaital/thoth/db/migrations"
	"github.com/klaital/thoth/internal/testdb"
)

func TestMigration012ScryfallCVFields(t *testing.T) {
	db, dsn := testdb.NewEmpty(t)
	m, closeFn, err := migrations.New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer closeFn()

	cols := func() int64 {
		return count(t, db, `SELECT COUNT(*) FROM information_schema.columns
			WHERE table_schema = DATABASE() AND table_name = 'scryfall_cards'
			  AND column_name IN ('oracle_id','illustration_id','image_uri_back')`)
	}

	if err := m.Migrate(12); err != nil {
		t.Fatalf("migrate to 12: %v", err)
	}
	if got := cols(); got != 3 {
		t.Errorf("after up: %d of 3 new columns", got)
	}
	if _, err := db.Exec(`INSERT INTO scryfall_cards (id,name,set_code,collector_number,illustration_id)
		VALUES ('a','A','s','1','ill-1')`); err != nil {
		t.Fatalf("insert: %v", err)
	}

	if err := m.Steps(-1); err != nil {
		t.Fatalf("down: %v", err)
	}
	if got := cols(); got != 0 {
		t.Errorf("after down: %d new columns remain", got)
	}
	if err := m.Steps(1); err != nil {
		t.Fatalf("up again: %v", err)
	}
}
