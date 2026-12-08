package handler

import (
	"context"
	"testing"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	thothv1 "github.com/klaital/thoth/internal/gen/thoth/v1"
)

func TestValidImage(t *testing.T) {
	for name, tc := range map[string]struct {
		b    []byte
		want codes.Code
	}{
		"empty":    {nil, codes.InvalidArgument},
		"jpeg":     {[]byte{0xff, 0xd8, 0xff, 0xe0, 0}, codes.OK},
		"png":      {[]byte("\x89PNG\r\n\x1a\nrest"), codes.OK},
		"webp":     {[]byte("RIFF\x00\x00\x00\x00WEBPVP8 "), codes.OK},
		"gif":      {[]byte("GIF89a......"), codes.InvalidArgument},
		"toolarge": {append([]byte{0xff, 0xd8, 0xff}, make([]byte, maxIdentifyImageBytes)...), codes.InvalidArgument},
	} {
		if got := status.Code(validImage(tc.b)); got != tc.want {
			t.Errorf("%s: got %s, want %s", name, got, tc.want)
		}
	}
}

func TestIdentifyWithoutVisionIsUnavailable(t *testing.T) {
	h := NewCardIdentificationHandler(nil, nil)
	_, err := h.IdentifyCard(context.Background(), &thothv1.IdentifyCardRequest{Image: []byte{0xff, 0xd8, 0xff}})
	if status.Code(err) != codes.Unavailable {
		t.Fatalf("got %v", err)
	}
}
