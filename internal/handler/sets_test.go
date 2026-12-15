package handler

import (
	"database/sql"
	"testing"

	"github.com/klaital/thoth/internal/db"
)

func TestInBaseSet(t *testing.T) {
	size := sql.NullInt32{Int32: 184, Valid: true}
	for _, tc := range []struct {
		cn   string
		size sql.NullInt32
		want bool
	}{
		{"1", size, true},
		{"184", size, true},
		{"185", size, false},
		{"12a", size, false},
		{"★1", size, false},
		{"", size, false},
		{"185", sql.NullInt32{}, true}, // no printed_size: every printing is base
		{"12a", sql.NullInt32{}, true},
	} {
		if got := inBaseSet(tc.cn, tc.size); got != tc.want {
			t.Errorf("inBaseSet(%q, %v) = %v, want %v", tc.cn, tc.size, got, tc.want)
		}
	}
}

func TestBuildCompletions(t *testing.T) {
	sets := []db.ListSetsRow{
		{Code: "aer", PrintedSize: sql.NullInt32{Int32: 184, Valid: true}, PrintingTotal: 194},
		{Code: "sld", PrintingTotal: 900}, // no printed_size
		{Code: "neo", PrintedSize: sql.NullInt32{Int32: 302, Valid: true}, PrintingTotal: 512},
	}
	owned := []db.ListSetCompletionRow{
		{SetCode: "aer", OwnedBase: 120, OwnedPrintings: 130, OwnedCopies: 400},
		{SetCode: "sld", OwnedBase: 3, OwnedPrintings: 3, OwnedCopies: 3},
		{SetCode: "gone", OwnedBase: 1, OwnedPrintings: 1, OwnedCopies: 1}, // not in the catalog: dropped
	}
	got := buildCompletions(sets, owned)
	if len(got) != 3 {
		t.Fatalf("got %d completions, want one per catalog set (3)", len(got))
	}
	aer, sld, neo := got[0], got[1], got[2]
	if aer.OwnedBase != 120 || aer.BaseTotal != 184 || aer.OwnedPrintings != 130 || aer.PrintingTotal != 194 || aer.OwnedCopies != 400 {
		t.Errorf("aer: %+v", aer)
	}
	if sld.BaseTotal != 900 || sld.OwnedBase != 3 {
		t.Errorf("sld: base total should fall back to the printing total: %+v", sld)
	}
	if neo.OwnedBase != 0 || neo.OwnedPrintings != 0 || neo.OwnedCopies != 0 || neo.BaseTotal != 302 {
		t.Errorf("neo: unowned set should be zero-filled: %+v", neo)
	}
}
