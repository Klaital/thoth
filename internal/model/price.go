package model

import (
	"fmt"
	"strings"
)

// FormatUSDCents renders whole cents as a decimal dollar string ("1234.50"),
// the wire format for USD amounts.
func FormatUSDCents(cents int64) string {
	sign := ""
	if cents < 0 {
		sign = "-"
		cents = -cents
	}
	return fmt.Sprintf("%s%d.%02d", sign, cents/100, cents%100)
}

// ParseUSDCents parses a decimal dollar string such as "12.34", "0.5" or "3"
// into whole cents, rounding beyond two decimals half up. ok is false for an
// empty or malformed string.
func ParseUSDCents(s string) (cents int64, ok bool) {
	whole, frac, _ := strings.Cut(s, ".")
	if whole == "" && frac == "" {
		return 0, false
	}
	var w int64
	for _, r := range whole {
		if r < '0' || r > '9' {
			return 0, false
		}
		w = w*10 + int64(r-'0')
	}
	var f int64
	for i, r := range frac {
		if r < '0' || r > '9' {
			return 0, false
		}
		switch {
		case i < 2:
			f = f*10 + int64(r-'0')
		case i == 2 && r >= '5':
			f++ // round half up on the third decimal
		}
	}
	if len(frac) == 1 {
		f *= 10
	}
	return w*100 + f, true
}
