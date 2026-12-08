package handler

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"log"
	"time"

	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/klaital/thoth/internal/db"
	thothv1 "github.com/klaital/thoth/internal/gen/thoth/v1"
	"github.com/klaital/thoth/internal/model"
	"github.com/klaital/thoth/internal/telemetry"
	"github.com/klaital/thoth/internal/vision"
)

const (
	maxIdentifyImageBytes = 3 << 20
	defaultCandidates     = 5
	maxCandidates         = 10
	// Faces asked of the vision service. Several faces in a row are often
	// reprints of the same art, so ask for more than the candidates we return.
	visionK         = 20
	maxAlternates   = 30
	identifyTimeout = 8 * time.Second
)

// visionService is the part of *vision.Client the handler uses (stubbed in tests).
type visionService interface {
	Search(ctx context.Context, image []byte, k int) (*vision.SearchResult, error)
	SaveSample(ctx context.Context, image []byte, scryfallID string, face int32, suggestedID string) error
}

type CardIdentificationHandler struct {
	thothv1.UnimplementedCardIdentificationServiceServer
	queries *db.Queries
	vision  visionService // nil when VISION_URL is unset
}

func NewCardIdentificationHandler(queries *db.Queries, v visionService) *CardIdentificationHandler {
	return &CardIdentificationHandler{queries: queries, vision: v}
}

// validImage checks size and magic bytes before anything leaves the API.
func validImage(b []byte) error {
	switch {
	case len(b) == 0:
		return status.Error(codes.InvalidArgument, "image is required")
	case len(b) > maxIdentifyImageBytes:
		return status.Errorf(codes.InvalidArgument, "image must be at most %d MB", maxIdentifyImageBytes>>20)
	case bytes.HasPrefix(b, []byte{0xff, 0xd8, 0xff}), // JPEG
		bytes.HasPrefix(b, []byte("\x89PNG\r\n\x1a\n")),
		len(b) > 12 && bytes.Equal(b[0:4], []byte("RIFF")) && bytes.Equal(b[8:12], []byte("WEBP")):
		return nil
	default:
		return status.Error(codes.InvalidArgument, "image must be JPEG, PNG or WebP")
	}
}

func (h *CardIdentificationHandler) IdentifyCard(ctx context.Context, req *thothv1.IdentifyCardRequest) (*thothv1.IdentifyCardResponse, error) {
	if h.vision == nil {
		return nil, status.Error(codes.Unavailable, "card identification is not configured on this server")
	}
	if err := validImage(req.Image); err != nil {
		return nil, err
	}
	n := int(req.MaxCandidates)
	if n <= 0 {
		n = defaultCandidates
	}
	n = min(n, maxCandidates)

	start := time.Now()
	vctx, cancel := context.WithTimeout(ctx, identifyTimeout)
	defer cancel()
	res, err := h.vision.Search(vctx, req.Image, visionK)
	if err != nil {
		telemetry.RecordIdentify(ctx, identifyResult(err), time.Since(start), nil)
		switch {
		case errors.Is(err, vision.ErrBadImage):
			return nil, status.Error(codes.InvalidArgument, "image could not be read")
		case errors.Is(err, vision.ErrUnavailable), errors.Is(err, context.DeadlineExceeded):
			log.Printf("identify: %v", err)
			return nil, status.Error(codes.Unavailable, "card identification is temporarily unavailable")
		default:
			log.Printf("identify: %v", err)
			return nil, status.Error(codes.Internal, "card identification failed")
		}
	}

	out, err := h.buildCandidates(ctx, res, n)
	if err != nil {
		telemetry.RecordIdentify(ctx, "error", time.Since(start), nil)
		return nil, err
	}
	var top *telemetry.IdentifyTop
	if len(out.Candidates) > 0 {
		c := out.Candidates[0]
		top = &telemetry.IdentifyTop{Score: c.Score, Verified: c.Verified}
		trace.SpanFromContext(ctx).SetAttributes(
			attribute.String("thoth.identify.top_card", c.Card.Id),
			attribute.Float64("thoth.identify.top_score", c.Score),
			attribute.Int("thoth.identify.top_inliers", int(c.Inliers)),
		)
	}
	telemetry.RecordIdentify(ctx, "ok", time.Since(start), top)
	telemetry.RecordVisionTimings(ctx, res.TimingMS)
	return out, nil
}

func identifyResult(err error) string {
	switch {
	case errors.Is(err, vision.ErrBadImage):
		return "bad_image"
	case errors.Is(err, vision.ErrUnavailable), errors.Is(err, context.DeadlineExceeded):
		return "unavailable"
	default:
		return "error"
	}
}

// buildCandidates turns face hits into one candidate per artwork, in hit
// order, each with the other printings of that artwork as alternates.
func (h *CardIdentificationHandler) buildCandidates(ctx context.Context, res *vision.SearchResult, n int) (*thothv1.IdentifyCardResponse, error) {
	out := &thothv1.IdentifyCardResponse{Model: res.Model, IndexSize: res.IndexSize}
	if len(res.Results) == 0 {
		return out, nil
	}
	ids := make([]string, 0, len(res.Results))
	for _, hit := range res.Results {
		ids = append(ids, hit.ScryfallID)
	}
	rows, err := h.queries.ListScryfallCardsByIDs(ctx, ids)
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to load matched cards")
	}
	byID := make(map[string]db.ScryfallCard, len(rows))
	for _, r := range rows {
		byID[r.ID] = r
	}

	type group struct {
		hit  vision.Hit
		card db.ScryfallCard
	}
	var groups []group
	seen := map[string]bool{}
	for _, hit := range res.Results {
		card, ok := byID[hit.ScryfallID]
		if !ok {
			continue // indexed but no longer in the catalog (e.g. removed by Scryfall)
		}
		key := "card:" + card.ID
		if card.IllustrationID.Valid {
			key = "art:" + card.IllustrationID.String
		}
		if seen[key] {
			continue
		}
		seen[key] = true
		groups = append(groups, group{hit, card})
		if len(groups) == n {
			break
		}
	}

	var illus []sql.NullString
	for _, g := range groups {
		if g.card.IllustrationID.Valid {
			illus = append(illus, g.card.IllustrationID)
		}
	}
	alts := map[string][]*thothv1.ScryfallCard{}
	if len(illus) > 0 {
		prints, err := h.queries.ListPrintingsByIllustrations(ctx, illus)
		if err != nil {
			return nil, status.Error(codes.Internal, "failed to load alternate printings")
		}
		for _, p := range prints {
			k := p.IllustrationID.String
			if len(alts[k]) < maxAlternates+1 {
				alts[k] = append(alts[k], model.ScryfallCardToProto(printingRowToCard(p)))
			}
		}
	}

	for _, g := range groups {
		c := &thothv1.CardCandidate{
			Card:     model.ScryfallCardToProto(g.card),
			Face:     g.hit.Face,
			Score:    g.hit.Score,
			Inliers:  g.hit.Inliers,
			Verified: g.hit.Verified,
		}
		for _, a := range alts[g.card.IllustrationID.String] {
			if a.Id != g.card.ID && len(c.Alternates) < maxAlternates {
				c.Alternates = append(c.Alternates, a)
			}
		}
		out.Candidates = append(out.Candidates, c)
	}
	// The quad belongs to the service's top hit; only pass it on if that hit
	// is also our top candidate.
	if len(res.Quad) == 4 && len(out.Candidates) > 0 && res.Results[0].ScryfallID == out.Candidates[0].Card.Id {
		for _, p := range res.Quad {
			out.Quad = append(out.Quad, &thothv1.ImagePoint{X: p[0], Y: p[1]})
		}
	}
	return out, nil
}

func printingRowToCard(p db.ListPrintingsByIllustrationsRow) db.ScryfallCard {
	return db.ScryfallCard{
		ID:              p.ID,
		Name:            p.Name,
		SetCode:         p.SetCode,
		CollectorNumber: p.CollectorNumber,
		ImageUri:        p.ImageUri,
		PricesJson:      p.PricesJson,
		SyncedAt:        p.SyncedAt,
		Foil:            p.Foil,
		Nonfoil:         p.Nonfoil,
		ScryfallUri:     p.ScryfallUri,
		OracleID:        p.OracleID,
		IllustrationID:  p.IllustrationID,
		ImageUriBack:    p.ImageUriBack,
	}
}

func (h *CardIdentificationHandler) SaveIdentificationSample(ctx context.Context, req *thothv1.SaveIdentificationSampleRequest) (*thothv1.SaveIdentificationSampleResponse, error) {
	if h.vision == nil {
		return nil, status.Error(codes.Unavailable, "card identification is not configured on this server")
	}
	if err := validImage(req.Image); err != nil {
		return nil, err
	}
	if req.Face != 0 && req.Face != 1 {
		return nil, status.Error(codes.InvalidArgument, "face must be 0 or 1")
	}
	// Only real catalog ids reach the vision service (it also validates).
	if _, err := h.queries.GetScryfallCardByID(ctx, req.ScryfallCardId); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, status.Error(codes.InvalidArgument, "unknown scryfall_card_id")
		}
		return nil, status.Error(codes.Internal, "failed to look up card")
	}
	if req.SuggestedScryfallCardId != "" {
		if _, err := h.queries.GetScryfallCardByID(ctx, req.SuggestedScryfallCardId); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return nil, status.Error(codes.InvalidArgument, "unknown suggested_scryfall_card_id")
			}
			return nil, status.Error(codes.Internal, "failed to look up suggested card")
		}
	}
	if err := h.vision.SaveSample(ctx, req.Image, req.ScryfallCardId, req.Face, req.SuggestedScryfallCardId); err != nil {
		log.Printf("save sample: %v", err)
		if errors.Is(err, vision.ErrUnavailable) {
			return nil, status.Error(codes.Unavailable, "card identification is temporarily unavailable")
		}
		return nil, status.Error(codes.Internal, "failed to save sample")
	}
	telemetry.RecordSample(ctx, req.SuggestedScryfallCardId != "" && req.SuggestedScryfallCardId == req.ScryfallCardId)
	return &thothv1.SaveIdentificationSampleResponse{}, nil
}
