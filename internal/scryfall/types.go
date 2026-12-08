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
	OracleID       string     `json:"oracle_id"`
	IllustrationID string     `json:"illustration_id"`
	ImageURIs      *imageURIs `json:"image_uris"`
}

// RawCard is the minimal subset of fields extracted from the Scryfall bulk data file.
type RawCard struct {
	ID              string         `json:"id"`
	Name            string         `json:"name"`
	Set             string         `json:"set"`
	CollectorNumber string         `json:"collector_number"`
	OracleID        string         `json:"oracle_id"`
	IllustrationID  string         `json:"illustration_id"`
	ScryfallURI     string         `json:"scryfall_uri"`
	ImageURIs       *imageURIs     `json:"image_uris"`
	CardFaces       []cardFace     `json:"card_faces"`
	Prices          map[string]any `json:"prices"`
	Foil            bool           `json:"foil"`
	Nonfoil         bool           `json:"nonfoil"`
}

// RawSet is the subset of fields from the Scryfall /sets API we persist locally.
type RawSet struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	ReleasedAt  string `json:"released_at"` // "YYYY-MM-DD" or ""
	IconSVGURI  string `json:"icon_svg_uri"`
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

// BackImageURI returns the second face's normal image for cards whose faces
// each have their own image (transform, modal DFC, reversible), else "".
// Split and flip cards have one image for the whole card, so no back.
func (c *RawCard) BackImageURI() string {
	if c.ImageURIs != nil && c.ImageURIs.Normal != "" {
		return ""
	}
	if len(c.CardFaces) > 1 && c.CardFaces[1].ImageURIs != nil {
		return c.CardFaces[1].ImageURIs.Normal
	}
	return ""
}

// FrontIllustrationID returns the illustration of the card's front image:
// the top-level value, else the first face's (double-faced cards).
func (c *RawCard) FrontIllustrationID() string {
	if c.IllustrationID != "" {
		return c.IllustrationID
	}
	if len(c.CardFaces) > 0 {
		return c.CardFaces[0].IllustrationID
	}
	return ""
}

// CardOracleID returns the card's oracle id. Reversible cards have none at the
// top level, only per face; the first face's is used.
func (c *RawCard) CardOracleID() string {
	if c.OracleID != "" {
		return c.OracleID
	}
	if len(c.CardFaces) > 0 {
		return c.CardFaces[0].OracleID
	}
	return ""
}

// SyncStats summarises a completed sync run.
type SyncStats struct {
	CardsProcessed int
	Downloaded     bool // true if a fresh file was fetched from Scryfall
}
