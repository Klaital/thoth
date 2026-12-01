package model

import "testing"

func TestFormatUSDCents(t *testing.T) {
	for cents, want := range map[int64]string{
		0:      "0.00",
		5:      "0.05",
		99:     "0.99",
		100:    "1.00",
		123450: "1234.50",
		-250:   "-2.50",
	} {
		if got := FormatUSDCents(cents); got != want {
			t.Errorf("FormatUSDCents(%d) = %q, want %q", cents, got, want)
		}
	}
}

func TestParseUSDCents(t *testing.T) {
	for in, want := range map[string]int64{
		"12.34":   1234,
		"0.29":    29,
		"0.5":     50,
		"3":       300,
		"3.":      300,
		".75":     75,
		"1234.50": 123450,
		"0.125":   13,
		"0.124":   12,
		"0.995":   100,
	} {
		if got, ok := ParseUSDCents(in); !ok || got != want {
			t.Errorf("ParseUSDCents(%q) = %d, %v; want %d", in, got, ok, want)
		}
	}
	for _, in := range []string{"", ".", "abc", "1.2.3", "-1.00", "1,000.00", " 1.00"} {
		if _, ok := ParseUSDCents(in); ok {
			t.Errorf("ParseUSDCents(%q) ok, want failure", in)
		}
	}
}
