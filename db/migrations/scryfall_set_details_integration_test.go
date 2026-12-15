//go:build integration

package migrations_test

import (
	"testing"

	"github.com/klaital/thoth/db/migrations"
	"github.com/klaital/thoth/internal/testdb"
)

func TestMigration012ScryfallSetDetails(t *testing.T) {
	db, dsn := testdb.NewEmpty(t)
	m, closeFn, err := migrations.New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer closeFn()

	columns := func() int64 {
		return count(t, db, `SELECT COUNT(*) FROM information_schema.columns
			WHERE table_schema = DATABASE() AND table_name = 'scryfall_sets'
			  AND column_name IN ('set_type','digital','printed_size','card_count','parent_set_code','printing_total')`)
	}

	if err := m.Migrate(12); err != nil {
		t.Fatalf("migrate to 12: %v", err)
	}
	if n := columns(); n != 6 {
		t.Errorf("after up: want 6 new columns, got %d", n)
	}
	if err := m.Steps(-1); err != nil {
		t.Fatalf("down: %v", err)
	}
	if n := columns(); n != 0 {
		t.Errorf("after down: want 0 new columns, got %d", n)
	}
	if err := m.Steps(1); err != nil {
		t.Fatalf("up again: %v", err)
	}
}
