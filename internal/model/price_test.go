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
