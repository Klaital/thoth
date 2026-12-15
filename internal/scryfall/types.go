package scryfall

import "time"

// BulkDataInfo is the metadata returned by GET /bulk-data/default_cards.
type BulkDataInfo struct {
	ID          string    `json:"id"`
	Type        string    `json:"type"`
	UpdatedAt   time.Time `json:"updated_at"`
	DownloadURI string    `json:"jsonl_download_uri"`
	Size        int64     `json:"compressed_size"`
}

type imageURIs struct {
	Normal string `json:"normal"`
	Small  string `json:"small"`
}

type cardFace struct {
	ImageURIs *imageURIs `json:"image_uris"`
}

// RawCard is the minimal subset of fields extracted from the Scryfall bulk data file.
type RawCard struct {
	ID              string         `json:"id"`
	Name            string         `json:"name"`
	Set             string         `json:"set"`
	CollectorNumber string         `json:"collector_number"`
	ScryfallURI     string         `json:"scryfall_uri"`
	ImageURIs       *imageURIs     `json:"image_uris"`
	CardFaces       []cardFace     `json:"card_faces"`
	Prices          map[string]any `json:"prices"`
	Foil            bool           `json:"foil"`
	Nonfoil         bool           `json:"nonfoil"`
}

// RawSet is the subset of fields from the Scryfall /sets API we persist locally.
type RawSet struct {
	Code          string `json:"code"`
	Name          string `json:"name"`
	ReleasedAt    string `json:"released_at"` // "YYYY-MM-DD" or ""
	SetType       string `json:"set_type"`
	Digital       bool   `json:"digital"`
	PrintedSize   *int32 `json:"printed_size"` // absent for sets without a numbered base set
	CardCount     int32  `json:"card_count"`
	ParentSetCode string `json:"parent_set_code"`
	IconSVGURI    string `json:"icon_svg_uri"`
}

// SetsResponse is the top-level object returned by GET https://api.scryfall.com/sets.
type SetsResponse struct {
	Data []RawSet `json:"data"`
}

// BestImageURI returns the normal image URI, falling back to the first card face
// for double-faced cards where the top-level image_uris is absent.
func (c *RawCard) BestImageURI() string {
	if c.ImageURIs != nil && c.ImageURIs.Normal != "" {
		return c.ImageURIs.Normal
	}
	if len(c.CardFaces) > 0 && c.CardFaces[0].ImageURIs != nil {
		return c.CardFaces[0].ImageURIs.Normal
	}
	return ""
}

// SyncStats summarises a completed sync run.
type SyncStats struct {
	CardsProcessed int
	Downloaded     bool // true if a fresh file was fetched from Scryfall
}
