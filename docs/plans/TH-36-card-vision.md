# TH-36 Computer Vision Card Identification: plan

Status as of 2026-12-01: the backend for TH-37, TH-38 and TH-39 is implemented, along with the backend halves of TH-41 and TH-42. All of it is uncommitted and awaiting review. The camera UI (TH-40, TH-44 and the UI parts of TH-41/42) is deliberately **not** built: the user wants to work on the camera interaction together, so it is planned below under "Camera interaction plan". Claude never runs git commands that change the repo; the user commits, pushes and merges.

## Goal and decisions
Stop typing cards in. Hold one card at a time up to the **webcam on the monitor** (e.g. next to your face) and see suggested matches live in the web UI, then confirm.

- **Web, not native.**
  - `getUserMedia` works on the HTTPS prod site and on Vite's localhost.
  - A phone's rear camera works through the same page.
  - A native app could reuse the API.
- **Self-hosted image matching (user's choice).** No per-scan cost. The VPS has ≥4 GB RAM.
- **Guide box first, automatic detection later.** This was the recommended default; the user didn't pick explicitly.
- **Best guess plus one-click confirm.**
  - Same-art reprints are shown as alternates.
  - Foil is a manual toggle.
  - This was the recommended default; the user didn't pick explicitly.
- **Images (user, 2026-12-01):**
  - The site keeps hotlinking Scryfall.
  - We store unmodified local copies so they could be served later without refetching.
  - The downloader is sequential, with at least 200 ms between requests.
  - An image is re-downloaded only when Scryfall changes its URL.

## Architecture (as built)
```
browser ──► POST /v1/cards/identify (Go, auth) ──HTTP──► vision:8090 /embed-search
             │                                            1. embed (CLIP ViT-B/32, ONNX)
             │                                            2. cosine top-30 over all printing faces
             │                                            3. SIFT+RANSAC re-rank vs stored images (art box only)
             ◄── candidates grouped by illustration ◄──── faces + scores + inliers + card corners
                 (+ alternates, prices) from scryfall_cards
```
- **Why there's a re-rank step** (a design change from the original plan, found in testing):
  - A global embedding alone was badly thrown by the background and tilt in a guide-box crop: 7.5% top-1 on hard synthetic crops.
  - We match a photo of the *same printed image* we have on disk. So SIFT keypoints plus a RANSAC homography against the shortlisted candidates decide reliably: 61%, i.e. essentially every case where the true card was in the shortlist.
  - Two fixes were essential:
    - **Art box only.** Only candidate keypoints inside the art box count, because frame furniture is shared by every card with the same frame.
    - **One match per candidate keypoint.** Otherwise degenerate homographies collect fake inliers.
  - A bonus: the homography gives the card's corners in the photo (`quad`). The camera UI can draw it, and it is a ready-made detector for TH-44.
- **The remaining risk is shortlist recall.**
  - On generated test cards (which CLIP rates as about 0.97 similar to each other), the true card was in the top 30 only about 40% of the time with 200 cards.
  - Real art should be far more separable, but **this is unmeasured until real images exist**. Measuring it is the first step after the image fetch (see below).

## Done (uncommitted, awaiting review)

| Story | What was built |
|---|---|
| TH-37 | See the TH-37 details below. |
| TH-38 | See the TH-38 details below. |
| TH-39 | See the TH-39 details below. |
| TH-41 (backend) | `POST /v1/cards/identify/samples` → vision `/samples` → `vision-data/samples/`. `thoth-vision eval` reports printing- and illustration-level top-1/top-5 plus latency, on real samples and/or `--synthetic N`, for one or several models (`--models`), with or without re-rank. |
| TH-42 (backend) | See the TH-42 details below. |

**TH-37 details**
- Migration `000012_scryfall_cv_fields` adds `oracle_id`, `illustration_id`, `image_uri_back` and an index on `illustration_id`.
- The sync parses them: `RawCard.CardOracleID`, `FrontIllustrationID` and `BackImageURI`.
- Queries: `ListPrintingsByIllustration[s]`, `ListScryfallCardsByIDs`.
- `ScryfallCard` proto gains `image_uri_back` and `illustration_id`.

**TH-38 details**
- `vision/` (Python): `fetch-images`, `index`, `serve`, `eval`, `fetch-model`. See `vision/README.md`.
- Dockerfile stages `vision` and `test-vision`.
- Compose `vision` service and `vision-index` job.
- `card-images` and `vision-data` volumes.
- Ansible `thoth-vision-index` script, plus an opt-in nightly run (`vision_nightly_index`, default false).
- CI: test step plus image build.
- ECR push policy for `thoth/vision`.

**TH-39 details**
- `CardIdentificationService.IdentifyCard`, `POST /v1/cards/identify` (`proto/thoth/v1/card_identification.proto`).
- `internal/vision` client and `internal/handler/card_identification.go`.
- `VISION_URL` env: unset means identification is disabled, and the endpoints return Unavailable.
- nginx `client_max_body_size 6m` on `/v1`.
- Frontend API client: `frontend/src/api/identify.ts` (no UI).

**TH-42 details**
- Metrics:
  - `thoth.identify.requests` (by result) and `thoth.identify.duration`;
  - `thoth.identify.stage.duration` (the vision service's decode/embed/search/rerank);
  - `thoth.identify.top_score` (by verified);
  - `thoth.identify.samples` (by top_correct).
- A "Card identification" row in `deploy/grafana/thoth-usage.json`.
- Spans carry the top card, score and inliers.

Not done: **TH-43 fine-tune** (conditional on eval with real data), **TH-45 printing OCR** (optional). Both are unchanged.

## Next steps, in order

1. **Review, commit, deploy** (the deploy steps are in the writeup the user received, and summarised in "Deploy" below).
2. **First image fetch** on the VPS, by hand: `thoth-vision-index --dry-run`, then the full run (~8–10 h, ~10 GB).
3. **Measure on real images before building UI:**
   - Command: `docker compose ... run --rm --entrypoint thoth-vision vision-index eval --synthetic 500 --no-real`.
   - Then the same with `--no-rerank`, and with `--rerank-candidates 60/100`.
   - If shortlist recall is poor, try `--model dinov2-small` (index it first) and an art-crop embedding (see the camera plan, step C5).
4. Turn on `vision_nightly_index: true` and re-run `make provision`.
5. Camera interaction work together (below).

## Camera interaction plan (to do together)

The camera work is about the quality of the crop we send. The backend already does: arbitrary JPEG in → candidates + alternates + a `quad` when verified.

**C1. Scan page skeleton (TH-40)**
- Route `/collections/:id/scan`, linked from `AddItemPage`.
- `getUserMedia({video: {width: 1280|1920, height: 720|1080}})` with a device picker (laptop cam vs. external), remembered in localStorage.
- Mirrored preview for the user-facing camera. Not mirrored for `facingMode: environment` (phones).
- Errors: permission denied, no camera, insecure context, and "identification unavailable" (503).

**C2. Capture and crop**
- A card-shaped guide box (63:88) over the preview. Crop exactly that region from the *unmirrored* video frame via a canvas.
- Send a JPEG at about 600 px tall, quality about 0.85 (~60–90 KB).
- To decide together:
  - guide box size and position (next to your face means off-centre);
  - capture resolution;
  - whether to pad the crop slightly (the re-rank tolerates background; the embedding prefers a tight crop).

**C3. When to send** (load and UX)
- Throttle to at most 1 request in flight, every ~400–600 ms.
- Skip frames that are blurry or moving:
  - variance of a Laplacian on a downscaled grey canvas;
  - frame-difference against the previous frame.
- Skip when the box is "empty" (no change from the background baseline).
- Show a suggestion when the same top candidate arrives twice in a row, or immediately if `verified`.
- After an add, pause until the scene changes (the card is removed).

**C4. Results panel and confirm**
- The live crop next to the top match image, with name, set and price (`formatUsd`/`unitPriceUsd`).
- A "verified" indicator from `verified`/`inliers`.
- Alternates (same art), selected with number keys.
- Foil/etched toggle, constrained by `foil`/`nonfoil`; quantity; language.
- Enter adds via `AddCardItem`. Reuse the Recently Added list and `quantity.ts`.
- If `quad` is present, draw it over the preview (map from crop coordinates back to video coordinates).
- Fallback when nothing is verified: "Not sure: search by name" opens the existing search with the top guess prefilled.

**C5. Accuracy loop (TH-41 UI)**
- A "Save samples" toggle (default off). On confirm, call `saveIdentificationSample(crop, chosenId, face, suggestedId)`.
- Collect ~100+ real samples, then `thoth-vision eval` with real samples. Compare models, rerank candidate counts, and crop padding.
- Tuning knobs:
  - backend (all in `vision/thoth_vision`): `rerank.MIN_INLIERS` / `ART_BOX` / `QUERY_MAX_SIDE`, `--rerank-candidates`, the model choice, and adding an art-crop embedding index if shortlist recall is the bottleneck;
  - frontend: the C2/C3 parameters.

**C6. Faro events (TH-42 UI)**
- `identify_confirm_top`, `identify_pick_alternate`, `identify_fallback_search`, `identify_no_match`. No card names in attributes beyond ids.

**C7. Automatic detection (TH-44)**
- Send a downscaled full frame instead of the guide crop and use the returned `quad` (already computed by the re-rank) to track the card.
- If the shortlist fails on full frames (lots of background), add a cheap detector in `vision/` (contour plus quad fit, OpenCV is already a dependency) to crop before embedding.
- Keep the guide box as a fallback mode.

## Conventions (from TH-23; reuse them)
- After proto edits run `make proto`; after query edits run `make sqlc`. Generated files are gitignored.
- USD on the wire is a decimal string. Use `formatUsd` / `parsePrice` / `unitPriceUsd` from `frontend/src/api/price.ts`.
- Go integration tests use `//go:build integration` with `fixture(t)`, `as(user)`, `must[T](t)` and `wantCode` (`internal/handler/handlers_integration_test.go`).
- Frontend tests stub `fetch` with `vi.stubGlobal`. jsdom's `Blob` has no `arrayBuffer()`, so use `FileReader` (see `blobToBase64`).
- Vision tests never touch Scryfall. They use generated cards (`vision/tests/conftest.py`) and a stub HTTP server.

## Verification
- **Go:** `make proto && make sqlc`, `go vet ./... && go test ./...`, then `make test-integration-docker`.
- **Vision:** `make test-vision VISION_PY=… VISION_MODELS=…` or `make test-vision-docker`.
- **Frontend:** `npm test`, `npm run lint`.

## Deploy (summary)
1. Create the ECR repo `thoth/vision`. Let the VPS's pull role read it, and redeploy the `thoth-github-ci` stack.
2. Run `make provision` (installs `thoth-vision-index`, updates `thoth-deploy` and `thoth-sync`).
3. Merge; CI builds and deploys `vision`.
4. On the VPS:
   - check free disk;
   - run `thoth-vision-index --dry-run`, then the full run with nohup;
   - check `/healthz`.
5. Set `vision_nightly_index: true` and run `make provision`.

## Jira
- Cloud `abandonedfactory`, project TH. Epic TH-36; stories TH-37 to TH-45, in step order.
- Transitions: 11 (To Do), 21 (In Progress), 31 (Done).
