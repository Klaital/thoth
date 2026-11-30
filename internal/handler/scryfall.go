package handler

import (
	"context"
	"strings"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/klaital/thoth/internal/db"
	thothv1 "github.com/klaital/thoth/internal/gen/thoth/v1"
	"github.com/klaital/thoth/internal/model"
)

type ScryfallHandler struct {
	thothv1.UnimplementedScryfallServiceServer
	queries *db.Queries
}

func NewScryfallHandler(queries *db.Queries) *ScryfallHandler {
	return &ScryfallHandler{queries: queries}
}

func (h *ScryfallHandler) ListSetCodes(ctx context.Context, _ *thothv1.ListSetCodesRequest) (*thothv1.ListSetCodesResponse, error) {
	setCodes, err := h.queries.ListScryfallSetCodes(ctx)
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to list set codes")
	}
	return &thothv1.ListSetCodesResponse{SetCodes: setCodes}, nil
}

func (h *ScryfallHandler) SearchCards(ctx context.Context, req *thothv1.SearchCardsRequest) (*thothv1.SearchCardsResponse, error) {
	query := strings.TrimSpace(req.Query)
	if query == "" {
		return &thothv1.SearchCardsResponse{}, nil
	}
	var rows []db.ScryfallCard
	var err error
	switch {
	case isAllDigits(query) && req.SetCode != "":
		rows, err = h.queries.SearchScryfallCardsByNumberOrNameInSet(ctx, db.SearchScryfallCardsByNumberOrNameInSetParams{
			SetCode: req.SetCode,
			Number:  query,
		})
	case isAllDigits(query):
		rows, err = h.queries.SearchScryfallCardsByNumberOrName(ctx, db.SearchScryfallCardsByNumberOrNameParams{Number: query})
	case req.SetCode != "":
		rows, err = h.queries.SearchScryfallCardsBySet(ctx, db.SearchScryfallCardsBySetParams{
			CONCAT:  query,
			SetCode: req.SetCode,
		})
	default:
		rows, err = h.queries.SearchScryfallCards(ctx, query)
	}
	if err != nil {
		return nil, status.Error(codes.Internal, "search failed")
	}
	out := make([]*thothv1.ScryfallCard, len(rows))
	for i, r := range rows {
		out[i] = model.ScryfallCardToProto(r)
	}
	return &thothv1.SearchCardsResponse{Cards: out}, nil
}

// isAllDigits reports whether s is a non-empty run of ASCII digits, i.e. looks
// like a collector number rather than a card name.
func isAllDigits(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}
