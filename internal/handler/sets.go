package handler

import (
	"context"
	"database/sql"
	"errors"
	"strconv"
	"strings"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/klaital/thoth/internal/auth"
	"github.com/klaital/thoth/internal/db"
	thothv1 "github.com/klaital/thoth/internal/gen/thoth/v1"
)

// SetHandler serves set metadata and the caller's set completion.
type SetHandler struct {
	thothv1.UnimplementedSetServiceServer
	queries *db.Queries
}

func NewSetHandler(queries *db.Queries) *SetHandler {
	return &SetHandler{queries: queries}
}

func (h *SetHandler) ListSets(ctx context.Context, _ *thothv1.ListSetsRequest) (*thothv1.ListSetsResponse, error) {
	rows, err := h.queries.ListSets(ctx)
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to list sets")
	}
	sets := make([]*thothv1.MtgSet, len(rows))
	for i, r := range rows {
		sets[i] = setToProto(db.GetSetRow(r))
	}
	return &thothv1.ListSetsResponse{Sets: sets}, nil
}

func (h *SetHandler) ListSetCompletion(ctx context.Context, req *thothv1.ListSetCompletionRequest) (*thothv1.ListSetCompletionResponse, error) {
	ownerID, collectionID, err := h.completionScope(ctx, req.CollectionId)
	if err != nil {
		return nil, err
	}
	sets, err := h.queries.ListSets(ctx)
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to list sets")
	}
	owned, err := h.queries.ListSetCompletion(ctx, db.ListSetCompletionParams{OwnerID: ownerID, CollectionID: collectionID})
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to compute set completion")
	}
	return &thothv1.ListSetCompletionResponse{Completions: buildCompletions(sets, owned)}, nil
}

func (h *SetHandler) GetSetChecklist(ctx context.Context, req *thothv1.GetSetChecklistRequest) (*thothv1.GetSetChecklistResponse, error) {
	code := strings.ToLower(strings.TrimSpace(req.Code))
	if code == "" {
		return nil, status.Error(codes.InvalidArgument, "set code is required")
	}
	ownerID, collectionID, err := h.completionScope(ctx, req.CollectionId)
	if err != nil {
		return nil, err
	}
	set, err := h.queries.GetSet(ctx, code)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, status.Error(codes.NotFound, "set not found")
		}
		return nil, status.Error(codes.Internal, "failed to fetch set")
	}
	rows, err := h.queries.ListSetChecklist(ctx, db.ListSetChecklistParams{OwnerID: ownerID, CollectionID: collectionID, SetCode: code})
	if err != nil {
		return nil, status.Error(codes.Internal, "failed to list set cards")
	}

	completion := &thothv1.SetCompletion{
		SetCode:       code,
		BaseTotal:     baseTotal(set.PrintedSize, set.PrintingTotal),
		PrintingTotal: set.PrintingTotal,
	}
	seenBase := map[string]bool{}
	seenAll := map[string]bool{}
	cards := make([]*thothv1.SetChecklistCard, len(rows))
	for i, r := range rows {
		base := inBaseSet(r.CollectorNumber, set.PrintedSize)
		cards[i] = &thothv1.SetChecklistCard{
			ScryfallCardId:  r.ID,
			Name:            r.Name,
			CollectorNumber: r.CollectorNumber,
			ImageUri:        r.ImageUri.String,
			ScryfallUri:     r.ScryfallUri.String,
			InBaseSet:       base,
			OwnedQuantity:   int32(r.OwnedQuantity),
		}
		if r.OwnedQuantity <= 0 {
			continue
		}
		// Same counting as ListSetCompletion: a collector number counts once.
		completion.OwnedCopies += int32(r.OwnedQuantity)
		if !seenAll[r.CollectorNumber] {
			seenAll[r.CollectorNumber] = true
			completion.OwnedPrintings++
		}
		if base && !seenBase[r.CollectorNumber] {
			seenBase[r.CollectorNumber] = true
			completion.OwnedBase++
		}
	}
	return &thothv1.GetSetChecklistResponse{Set: setToProto(set), Completion: completion, Cards: cards}, nil
}

// completionScope returns the caller and, when collectionID is non-zero, checks
// that the collection is theirs.
func (h *SetHandler) completionScope(ctx context.Context, collectionID int64) (ownerID, scopedCollection uint64, err error) {
	callerID, err := auth.UserIDFromContext(ctx)
	if err != nil {
		return 0, 0, status.Error(codes.Unauthenticated, "not authenticated")
	}
	if collectionID < 0 {
		return 0, 0, status.Error(codes.InvalidArgument, "invalid collection id")
	}
	if collectionID > 0 {
		if _, err := requireCollectionOwner(ctx, h.queries, uint64(collectionID)); err != nil {
			return 0, 0, err
		}
	}
	return uint64(callerID), uint64(collectionID), nil
}

// buildCompletions gives every catalog set a completion entry, zero for sets
// the caller owns nothing from.
func buildCompletions(sets []db.ListSetsRow, owned []db.ListSetCompletionRow) []*thothv1.SetCompletion {
	byCode := make(map[string]db.ListSetCompletionRow, len(owned))
	for _, o := range owned {
		byCode[o.SetCode] = o
	}
	out := make([]*thothv1.SetCompletion, len(sets))
	for i, s := range sets {
		o := byCode[s.Code]
		out[i] = &thothv1.SetCompletion{
			SetCode:        s.Code,
			OwnedBase:      int32(o.OwnedBase),
			BaseTotal:      baseTotal(s.PrintedSize, s.PrintingTotal),
			OwnedPrintings: int32(o.OwnedPrintings),
			PrintingTotal:  s.PrintingTotal,
			OwnedCopies:    int32(o.OwnedCopies),
		}
	}
	return out
}

// baseTotal is the size of a set's numbered base set: Scryfall's printed_size,
// or every printing when it gives none.
func baseTotal(printedSize sql.NullInt32, printingTotal int32) int32 {
	if printedSize.Valid {
		return printedSize.Int32
	}
	return printingTotal
}

// inBaseSet reports whether a collector number is in the numbered base set.
// Must agree with ListSetCompletion: without a printed_size every printing is
// in it; otherwise only plain numbers up to printed_size are.
func inBaseSet(collectorNumber string, printedSize sql.NullInt32) bool {
	if !printedSize.Valid {
		return true
	}
	if !isAllDigits(collectorNumber) {
		return false
	}
	n, err := strconv.ParseUint(collectorNumber, 10, 32)
	return err == nil && n <= uint64(printedSize.Int32)
}

func setToProto(s db.GetSetRow) *thothv1.MtgSet {
	m := &thothv1.MtgSet{
		Code:          s.Code,
		Name:          s.Name,
		SetType:       s.SetType.String,
		Digital:       s.Digital,
		PrintedSize:   s.PrintedSize.Int32,
		PrintingTotal: s.PrintingTotal,
		ParentSetCode: s.ParentSetCode.String,
		IconSvgUri:    s.IconSvgUri.String,
	}
	if s.ReleasedAt.Valid {
		m.ReleasedAt = s.ReleasedAt.Time.Format("2006-01-02")
	}
	return m
}
