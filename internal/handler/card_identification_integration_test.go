//go:build integration

package handler

import (
	"context"
	"testing"

	"google.golang.org/grpc/codes"

	thothv1 "github.com/klaital/thoth/internal/gen/thoth/v1"
	"github.com/klaital/thoth/internal/vision"
)

type stubVision struct {
	res     *vision.SearchResult
	err     error
	samples []string
}

func (s *stubVision) Search(context.Context, []byte, int) (*vision.SearchResult, error) {
	return s.res, s.err
}

func (s *stubVision) SaveSample(_ context.Context, _ []byte, id string, _ int32, suggested string) error {
	s.samples = append(s.samples, id+"<"+suggested)
	return s.err
}

var jpeg = []byte{0xff, 0xd8, 0xff, 0xe0, 0, 0}

func TestIdentifyCardIntegration(t *testing.T) {
	sqlDB, q := fixture(t)
	for _, stmt := range []string{
		`INSERT INTO scryfall_sets (code, name, released_at) VALUES
			('mh2','Modern Horizons 2','2021-06-18'), ('5ed','Fifth Edition','1997-03-24')`,
		// Both City of Brass printings share art in this test; Sol Ring has its own.
		`UPDATE scryfall_cards SET illustration_id = 'ill-cob' WHERE id IN ('cob-mh2','cob-5ed')`,
		`UPDATE scryfall_cards SET illustration_id = 'ill-sol' WHERE id = 'sol-c21'`,
	} {
		if _, err := sqlDB.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	stub := &stubVision{res: &vision.SearchResult{
		Model: "clip-vit-b32", IndexSize: 6,
		Results: []vision.Hit{
			{ScryfallID: "cob-5ed", Score: 0.93, Inliers: 41, Verified: true},
			{ScryfallID: "cob-mh2", Score: 0.91}, // same art: folded into the first
			{ScryfallID: "gone", Score: 0.90},    // indexed but not in the catalog
			{ScryfallID: "sol-c21", Score: 0.70},
			{ScryfallID: "stp-sta", Score: 0.60}, // no illustration id: its own group
		},
		Quad: [][2]float32{{1, 2}, {3, 4}, {5, 6}, {7, 8}},
	}}
	h := NewCardIdentificationHandler(q, stub)

	res := must[*thothv1.IdentifyCardResponse](t)(h.IdentifyCard(as(alice), &thothv1.IdentifyCardRequest{Image: jpeg}))
	var got []string
	for _, c := range res.Candidates {
		got = append(got, c.Card.Id)
	}
	if want := []string{"cob-5ed", "sol-c21", "stp-sta"}; !equal(got, want) {
		t.Fatalf("candidates %v, want %v", got, want)
	}
	top := res.Candidates[0]
	if !top.Verified || top.Inliers != 41 || top.Card.IllustrationId != "ill-cob" {
		t.Errorf("top %+v", top)
	}
	if len(top.Alternates) != 1 || top.Alternates[0].Id != "cob-mh2" {
		t.Errorf("alternates %+v, want just cob-mh2", top.Alternates)
	}
	if len(res.Candidates[1].Alternates) != 0 {
		t.Errorf("sol ring alternates %+v", res.Candidates[1].Alternates)
	}
	if len(res.Quad) != 4 || res.Quad[2].X != 5 || res.Model != "clip-vit-b32" {
		t.Errorf("quad %v model %q", res.Quad, res.Model)
	}

	res = must[*thothv1.IdentifyCardResponse](t)(h.IdentifyCard(as(alice), &thothv1.IdentifyCardRequest{Image: jpeg, MaxCandidates: 1}))
	if len(res.Candidates) != 1 {
		t.Errorf("max_candidates 1: got %d", len(res.Candidates))
	}

	stub.err = vision.ErrUnavailable
	_, err := h.IdentifyCard(as(alice), &thothv1.IdentifyCardRequest{Image: jpeg})
	wantCode(t, err, codes.Unavailable)
	stub.err = nil

	_, err = h.IdentifyCard(as(alice), &thothv1.IdentifyCardRequest{Image: []byte("GIF89a")})
	wantCode(t, err, codes.InvalidArgument)

	// Samples: only known cards are forwarded.
	must[*thothv1.SaveIdentificationSampleResponse](t)(h.SaveIdentificationSample(as(alice),
		&thothv1.SaveIdentificationSampleRequest{Image: jpeg, ScryfallCardId: "cob-mh2", SuggestedScryfallCardId: "cob-5ed"}))
	_, err = h.SaveIdentificationSample(as(alice), &thothv1.SaveIdentificationSampleRequest{Image: jpeg, ScryfallCardId: "nope"})
	wantCode(t, err, codes.InvalidArgument)
	if len(stub.samples) != 1 || stub.samples[0] != "cob-mh2<cob-5ed" {
		t.Errorf("samples %v", stub.samples)
	}
}

func equal(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}
