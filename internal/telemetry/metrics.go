package telemetry

import (
	"context"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
)

// Business/usage instruments. They are created from the global meter at init;
// the global provider delegates to whatever Setup installs later, and they are
// no-ops when telemetry is disabled.
//
// Keep attribute values to small fixed sets: never put user IDs, emails or
// other unbounded values on metrics (put them on spans instead).
var (
	meter = otel.Meter("github.com/klaital/thoth")

	Logins = must(meter.Int64Counter("thoth.auth.logins",
		metric.WithDescription("Login attempts by method and result"),
		metric.WithUnit("{login}")))
	Registrations = must(meter.Int64Counter("thoth.auth.registrations",
		metric.WithDescription("New user accounts created"),
		metric.WithUnit("{user}")))
	CollectionsCreated = must(meter.Int64Counter("thoth.collections.created",
		metric.WithUnit("{collection}")))
	DecksCreated = must(meter.Int64Counter("thoth.decks.created",
		metric.WithUnit("{deck}")))
	CardsAdded = must(meter.Int64Counter("thoth.cards.added",
		metric.WithDescription("Card copies added to collections, by source"),
		metric.WithUnit("{card}")))
	BulkImportLines = must(meter.Int64Counter("thoth.bulk_import.lines",
		metric.WithDescription("Bulk import lines processed, by kind and result"),
		metric.WithUnit("{line}")))
	DeckCheckouts = must(meter.Int64Counter("thoth.deck.checkouts",
		metric.WithDescription("Card copies checked out into decks"),
		metric.WithUnit("{card}")))
	DeckReturns = must(meter.Int64Counter("thoth.deck.returns",
		metric.WithDescription("Card copies returned from decks"),
		metric.WithUnit("{card}")))
	SyncCards = must(meter.Int64Counter("thoth.scryfall.sync.cards",
		metric.WithDescription("Cards processed by the Scryfall sync job"),
		metric.WithUnit("{card}")))
	SyncDuration = must(meter.Float64Histogram("thoth.scryfall.sync.duration",
		metric.WithDescription("Scryfall sync run duration"),
		metric.WithUnit("s")))

	// Card identification (TH-36).
	IdentifyRequests = must(meter.Int64Counter("thoth.identify.requests",
		metric.WithDescription("Card identification requests, by result"),
		metric.WithUnit("{request}")))
	IdentifyDuration = must(meter.Float64Histogram("thoth.identify.duration",
		metric.WithDescription("IdentifyCard latency, including the vision service and enrichment"),
		metric.WithUnit("s"),
		metric.WithExplicitBucketBoundaries(0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8)))
	IdentifyStageDuration = must(meter.Float64Histogram("thoth.identify.stage.duration",
		metric.WithDescription("Vision service time per stage (decode, embed, search, rerank)"),
		metric.WithUnit("s"),
		metric.WithExplicitBucketBoundaries(0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2)))
	IdentifyTopScore = must(meter.Float64Histogram("thoth.identify.top_score",
		metric.WithDescription("Embedding similarity of the top candidate, by whether it was geometrically verified"),
		// A braced unit adds no Prometheus suffix (unit "1" would become _ratio).
		metric.WithUnit("{similarity}"),
		metric.WithExplicitBucketBoundaries(0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1)))
	IdentifySamples = must(meter.Int64Counter("thoth.identify.samples",
		metric.WithDescription("Labelled samples saved, by whether the top suggestion was what the user chose"),
		metric.WithUnit("{sample}")))
)

// IdentifyTop describes the top candidate of a successful identification.
type IdentifyTop struct {
	Score    float64
	Verified bool
}

// RecordIdentify records one IdentifyCard call. result is "ok", "unavailable",
// "bad_image" or "error"; top is nil when nothing matched or on failure.
func RecordIdentify(ctx context.Context, result string, d time.Duration, top *IdentifyTop) {
	attrs := metric.WithAttributes(attribute.String("result", result))
	IdentifyRequests.Add(ctx, 1, attrs)
	IdentifyDuration.Record(ctx, d.Seconds(), attrs)
	if top != nil {
		IdentifyTopScore.Record(ctx, top.Score, metric.WithAttributes(attribute.Bool("verified", top.Verified)))
	}
}

var identifyStages = map[string]bool{"decode": true, "embed": true, "search": true, "rerank": true}

// RecordVisionTimings records the vision service's own per-stage timings (ms).
func RecordVisionTimings(ctx context.Context, ms map[string]float64) {
	for stage, v := range ms {
		if identifyStages[stage] { // fixed attribute set only
			IdentifyStageDuration.Record(ctx, v/1000, metric.WithAttributes(attribute.String("stage", stage)))
		}
	}
}

// RecordSample counts a saved labelled sample.
func RecordSample(ctx context.Context, topWasRight bool) {
	IdentifySamples.Add(ctx, 1, metric.WithAttributes(attribute.Bool("top_correct", topWasRight)))
}

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}

// RecordLogin counts a login attempt. method is "password", "google" or
// "refresh"; a nil err counts as success.
func RecordLogin(ctx context.Context, method string, err error) {
	result := "ok"
	if err != nil {
		result = "fail"
	}
	Logins.Add(ctx, 1, metric.WithAttributes(
		attribute.String("method", method),
		attribute.String("result", result),
	))
}

// RecordBulkLine counts one bulk-import line. kind is "card", "deck" or
// "sealed"; ok reports whether the line was imported.
func RecordBulkLine(ctx context.Context, kind string, ok bool) {
	result := "ok"
	if !ok {
		result = "fail"
	}
	BulkImportLines.Add(ctx, 1, metric.WithAttributes(
		attribute.String("kind", kind),
		attribute.String("result", result),
	))
}

// Source attribute values for CardsAdded.
var (
	SourceSingle = metric.WithAttributes(attribute.String("source", "single"))
	SourceBulk   = metric.WithAttributes(attribute.String("source", "bulk_import"))
)

// UsageTotals is what the usage gauges report.
type UsageTotals struct {
	Users       int64
	Collections int64
	Decks       int64
	Cards       int64
}

// RegisterUsageGauges exports thoth.*.total gauges, computed by calling get
// once per metric export.
func RegisterUsageGauges(get func(context.Context) (UsageTotals, error)) error {
	users := must(meter.Int64ObservableGauge("thoth.users.total", metric.WithUnit("{user}")))
	collections := must(meter.Int64ObservableGauge("thoth.collections.total", metric.WithUnit("{collection}")))
	decks := must(meter.Int64ObservableGauge("thoth.decks.total", metric.WithUnit("{deck}")))
	cards := must(meter.Int64ObservableGauge("thoth.cards.total",
		metric.WithDescription("Card copies across all collections"),
		metric.WithUnit("{card}")))
	_, err := meter.RegisterCallback(func(ctx context.Context, o metric.Observer) error {
		t, err := get(ctx)
		if err != nil {
			return err
		}
		o.ObserveInt64(users, t.Users)
		o.ObserveInt64(collections, t.Collections)
		o.ObserveInt64(decks, t.Decks)
		o.ObserveInt64(cards, t.Cards)
		return nil
	}, users, collections, decks, cards)
	return err
}

// PrimeCounters creates every known counter series at zero. Prometheus-style
// backends can't see an increase that happened before a series' first
// sample, so without this the first event of each label combination after a
// restart would be missing from rate()/increase().
func PrimeCounters(ctx context.Context) {
	for _, method := range []string{"password", "google", "refresh"} {
		for _, result := range []string{"ok", "fail"} {
			Logins.Add(ctx, 0, metric.WithAttributes(
				attribute.String("method", method), attribute.String("result", result)))
		}
	}
	for _, kind := range []string{"card", "deck", "sealed"} {
		for _, result := range []string{"ok", "fail"} {
			BulkImportLines.Add(ctx, 0, metric.WithAttributes(
				attribute.String("kind", kind), attribute.String("result", result)))
		}
	}
	for _, result := range []string{"ok", "unavailable", "bad_image", "error"} {
		IdentifyRequests.Add(ctx, 0, metric.WithAttributes(attribute.String("result", result)))
	}
	for _, right := range []bool{true, false} {
		IdentifySamples.Add(ctx, 0, metric.WithAttributes(attribute.Bool("top_correct", right)))
	}
	CardsAdded.Add(ctx, 0, SourceSingle)
	CardsAdded.Add(ctx, 0, SourceBulk)
	for _, c := range []metric.Int64Counter{Registrations, CollectionsCreated, DecksCreated, DeckCheckouts, DeckReturns} {
		c.Add(ctx, 0)
	}
}
