package handler

import "testing"

func TestIsAllDigits(t *testing.T) {
	for in, want := range map[string]bool{
		"7":    true,
		"0123": true,
		"":     false,
		"12a":  false,
		"bolt": false,
		"1 2":  false,
		"-12":  false,
		"１２":   false, // full-width digits aren't collector numbers
		"123★": false,
		"12.5": false,
	} {
		if got := isAllDigits(in); got != want {
			t.Errorf("isAllDigits(%q) = %v, want %v", in, got, want)
		}
	}
}
