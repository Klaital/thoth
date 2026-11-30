package model

import "fmt"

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
