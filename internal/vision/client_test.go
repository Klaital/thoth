package vision

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSearch(t *testing.T) {
	var gotBody []byte
	var gotK string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/embed-search" || r.Method != http.MethodPost {
			http.NotFound(w, r)
			return
		}
		gotK = r.URL.Query().Get("k")
		gotBody, _ = io.ReadAll(r.Body)
		w.Write([]byte(`{"model":"clip-vit-b32","index_size":3,
			"results":[{"scryfall_id":"a","face":1,"score":0.9,"inliers":40,"verified":true}],
			"quad":[[1,2],[3,4],[5,6],[7,8]],"timing_ms":{"embed":12.5}}`))
	}))
	defer srv.Close()

	res, err := New(srv.URL + "/").Search(context.Background(), []byte("img"), 7)
	if err != nil {
		t.Fatal(err)
	}
	if string(gotBody) != "img" || gotK != "7" {
		t.Errorf("sent body %q k %q", gotBody, gotK)
	}
	if res.Model != "clip-vit-b32" || len(res.Results) != 1 || res.Results[0].Face != 1 || !res.Results[0].Verified {
		t.Errorf("decoded %+v", res)
	}
	if res.Quad[3] != [2]float32{7, 8} || res.TimingMS["embed"] != 12.5 {
		t.Errorf("quad/timing %+v %+v", res.Quad, res.TimingMS)
	}
}

func TestErrors(t *testing.T) {
	for _, tc := range []struct {
		status int
		want   error
	}{
		{http.StatusBadRequest, ErrBadImage},
		{http.StatusServiceUnavailable, ErrUnavailable},
		{http.StatusInternalServerError, ErrUnavailable},
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(tc.status)
			w.Write([]byte(`{"error":"nope"}`))
		}))
		_, err := New(srv.URL).Search(context.Background(), []byte("x"), 1)
		srv.Close()
		if !errors.Is(err, tc.want) {
			t.Errorf("HTTP %d: got %v, want %v", tc.status, err, tc.want)
		}
	}

	// Nothing listening.
	srv := httptest.NewServer(http.NotFoundHandler())
	url := srv.URL
	srv.Close()
	if _, err := New(url).Search(context.Background(), []byte("x"), 1); !errors.Is(err, ErrUnavailable) {
		t.Errorf("closed server: got %v", err)
	}
}

func TestSaveSample(t *testing.T) {
	var q map[string]string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q = map[string]string{}
		for k := range r.URL.Query() {
			q[k] = r.URL.Query().Get(k)
		}
		w.Write([]byte(`{"file":"x.jpg"}`))
	}))
	defer srv.Close()
	if err := New(srv.URL).SaveSample(context.Background(), []byte("i"), "card", 1, "sug"); err != nil {
		t.Fatal(err)
	}
	if q["scryfall_id"] != "card" || q["face"] != "1" || q["suggested_id"] != "sug" {
		t.Errorf("query %v", q)
	}
}
