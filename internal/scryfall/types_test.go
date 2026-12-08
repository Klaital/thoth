package scryfall

import (
	"encoding/json"
	"testing"
)

func TestRawCardCVFields(t *testing.T) {
	tests := []struct {
		name                         string
		json                         string
		front, back, oracle, illustr string
	}{
		{
			name:    "single-faced",
			json:    `{"id":"a","oracle_id":"o1","illustration_id":"i1","image_uris":{"normal":"https://x/a.jpg?1"}}`,
			front:   "https://x/a.jpg?1",
			oracle:  "o1",
			illustr: "i1",
		},
		{
			name: "transform DFC",
			json: `{"id":"b","oracle_id":"o2","card_faces":[
				{"illustration_id":"i2f","image_uris":{"normal":"https://x/b-front.jpg?2"}},
				{"illustration_id":"i2b","image_uris":{"normal":"https://x/b-back.jpg?2"}}]}`,
			front:   "https://x/b-front.jpg?2",
			back:    "https://x/b-back.jpg?2",
			oracle:  "o2",
			illustr: "i2f",
		},
		{
			name: "split card has one image",
			json: `{"id":"c","oracle_id":"o3","illustration_id":"i3","image_uris":{"normal":"https://x/c.jpg"},
				"card_faces":[{"oracle_id":""},{"oracle_id":""}]}`,
			front:   "https://x/c.jpg",
			oracle:  "o3",
			illustr: "i3",
		},
		{
			name: "reversible card: oracle id only per face",
			json: `{"id":"d","card_faces":[
				{"oracle_id":"o4","illustration_id":"i4f","image_uris":{"normal":"https://x/d-f.jpg"}},
				{"oracle_id":"o4","illustration_id":"i4b","image_uris":{"normal":"https://x/d-b.jpg"}}]}`,
			front:   "https://x/d-f.jpg",
			back:    "https://x/d-b.jpg",
			oracle:  "o4",
			illustr: "i4f",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var c RawCard
			if err := json.Unmarshal([]byte(tt.json), &c); err != nil {
				t.Fatal(err)
			}
			if got := c.BestImageURI(); got != tt.front {
				t.Errorf("front image = %q, want %q", got, tt.front)
			}
			if got := c.BackImageURI(); got != tt.back {
				t.Errorf("back image = %q, want %q", got, tt.back)
			}
			if got := c.CardOracleID(); got != tt.oracle {
				t.Errorf("oracle id = %q, want %q", got, tt.oracle)
			}
			if got := c.FrontIllustrationID(); got != tt.illustr {
				t.Errorf("illustration id = %q, want %q", got, tt.illustr)
			}
		})
	}
}
