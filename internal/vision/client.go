// Package vision is the client for the internal card identification service
// (vision/ in this repo, compose service "vision"). See Jira epic TH-36.
package vision

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
)

// ErrUnavailable means the service couldn't answer: not running, still
// building its first index, or overloaded. Callers map it to codes.Unavailable.
var ErrUnavailable = errors.New("card identification service unavailable")

// ErrBadImage means the service couldn't decode the image.
var ErrBadImage = errors.New("image could not be read")

// Hit is one indexed card face, as matched by the service.
type Hit struct {
	ScryfallID string  `json:"scryfall_id"`
	Face       int32   `json:"face"`
	Score      float64 `json:"score"`
	Inliers    int32   `json:"inliers"`
	Verified   bool    `json:"verified"`
}

// SearchResult is the service's /embed-search response.
type SearchResult struct {
	Model     string             `json:"model"`
	IndexSize int32              `json:"index_size"`
	Results   []Hit              `json:"results"`
	Quad      [][2]float32       `json:"quad"`
	TimingMS  map[string]float64 `json:"timing_ms"`
}

type Client struct {
	base string
	http *http.Client
}

// New returns a client for baseURL (e.g. http://vision:8090).
func New(baseURL string) *Client {
	return &Client{
		base: strings.TrimRight(baseURL, "/"),
		http: &http.Client{
			// Embedding + re-ranking takes well under a second; anything slower
			// is stale for a live camera anyway.
			Timeout:   10 * time.Second,
			Transport: otelhttp.NewTransport(http.DefaultTransport),
		},
	}
}

// Search returns up to k matching card faces for image, best first.
func (c *Client) Search(ctx context.Context, image []byte, k int) (*SearchResult, error) {
	q := url.Values{"k": {strconv.Itoa(k)}}
	var out SearchResult
	if err := c.post(ctx, "/embed-search?"+q.Encode(), image, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// SaveSample stores a labelled photo for evaluation.
func (c *Client) SaveSample(ctx context.Context, image []byte, scryfallID string, face int32, suggestedID string) error {
	q := url.Values{
		"scryfall_id":  {scryfallID},
		"face":         {strconv.Itoa(int(face))},
		"suggested_id": {suggestedID},
	}
	return c.post(ctx, "/samples?"+q.Encode(), image, nil)
}

func (c *Client) post(ctx context.Context, path string, body []byte, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	resp, err := c.http.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	switch {
	case resp.StatusCode == http.StatusOK:
	case resp.StatusCode == http.StatusBadRequest:
		return fmt.Errorf("%w: %s", ErrBadImage, errorText(data))
	case resp.StatusCode == http.StatusServiceUnavailable || resp.StatusCode >= 500:
		return fmt.Errorf("%w: HTTP %d %s", ErrUnavailable, resp.StatusCode, errorText(data))
	default:
		return fmt.Errorf("vision: HTTP %d %s", resp.StatusCode, errorText(data))
	}
	if out == nil {
		return nil
	}
	if err := json.Unmarshal(data, out); err != nil {
		return fmt.Errorf("vision: decoding response: %w", err)
	}
	return nil
}

func errorText(data []byte) string {
	var e struct {
		Error string `json:"error"`
	}
	if json.Unmarshal(data, &e) == nil && e.Error != "" {
		return e.Error
	}
	return strings.TrimSpace(string(data))
}
