# TH-36 card identification: what was built, how to test it, how to deploy it

Written 2026-12-01 for review. Nothing is committed. The image downloader has never been
run against Scryfall: every test uses generated card images and a local stub server.

## 1. What was built

The backend is done; the camera UI is planned. You asked to design the camera interaction
together, so there is no Scan page yet. The full plan for it is in
`docs/plans/TH-36-card-vision.md` ("Camera interaction plan", steps C1–C7).

| Story | Status | Main files |
|---|---|---|
| TH-37 catalog fields | Built | `db/migrations/000012_*`, `internal/scryfall/{types,sync}.go`, `internal/db/queries/scryfall.sql` |
| TH-38 vision service + image store | Built | `vision/` (see `vision/README.md`), `Dockerfile` (`vision`, `test-vision`), `compose*.yaml`, `deploy/ansible/roles/app/*`, `.github/workflows/ci.yml` |
| TH-39 IdentifyCard API | Built | `proto/thoth/v1/card_identification.proto`, `internal/handler/card_identification.go`, `internal/vision/client.go`, `cmd/server/main.go`, `docker/nginx/thoth-locations.conf`, `frontend/src/api/identify.ts` |
| TH-40 Scan page | Planned (C1–C4) | n/a |
| TH-41 eval + samples | Backend built; UI toggle planned (C5) | `vision/thoth_vision/{evaluate,samples}.py`, `SaveIdentificationSample` RPC |
| TH-42 observability | Backend built; Faro events planned (C6) | `internal/telemetry/metrics.go`, `deploy/grafana/thoth-usage.json` |
| TH-43 fine-tune | Not started | Waits for real eval numbers |
| TH-44 auto detection | Planned (C7) | The re-rank already returns the card's corners |
| TH-45 printing OCR | Not started | Optional |

### How identification works
1. The browser posts a JPEG to `POST /v1/cards/identify`. Auth is required, the image is limited to 3 MB, and JPEG, PNG and WebP are allowed.
2. Go forwards it to `vision:8090/embed-search`. That service:
   - embeds the photo with CLIP ViT-B/32 (ONNX, pinned by sha256 and baked into the image);
   - takes the 30 nearest printing faces from a brute-force index;
   - **re-ranks them by SIFT keypoint matching plus a RANSAC homography** against the stored images.
3. Go groups the hits by `illustration_id`. Same-art reprints become `alternates`, newest set first. It adds card data and prices from `scryfall_cards` and returns up to 5 candidates. Each candidate carries `score`, `inliers` and `verified`, and the top candidate's card corners (`quad`) come back with the response.

### A design change you should know about: the re-rank step
The original plan used embedding similarity alone. Testing showed it's fragile: background
and tilt inside the crop wreck a global embedding. It got 7.5% top-1 on hard synthetic
crops. Matching keypoints against the stored image of the same print is far more decisive:
it reached 61%, which is nearly every case where the right card made the shortlist. Two
details mattered:
- **Art box only.** Only keypoints in the stored card's art box count, because frame furniture is identical across cards with the same frame.
- **Deduplication.** Duplicate matches are removed, which stops degenerate homographies.

**The open risk is shortlist recall.** My generated test cards look nearly identical to
CLIP (about 0.97 similarity), so in synthetic tests the right card was often outside the
top 30. Real card art should be far more distinct, but I couldn't measure that without
downloading real images, which you asked me not to do. **Measuring this is the first thing
to do after the image fetch** (deploy step 6).

### Image store (your requirements)
- **Unmodified files.** Original Scryfall bytes are kept at `card-images/{scryfall_id}/{face}.jpg`, with `manifest.jsonl` alongside. The site still hotlinks.
- **Polite fetching.** One connection, strictly sequential, at least 200 ms between request starts, retries included. The interval can't be set lower: the code refuses values under 0.2 s.
  - It backs off exponentially on 429/5xx and honours `Retry-After`.
  - It stops the run after 10 failures in a row, or when free disk drops below 2 GB.
  - It sends the User-Agent `ThothCollection-CardImageCache/1.0`, with nothing personal in it.
- **Change-only re-download.** An image is downloaded again only when its exact URI string changes, including Scryfall's `?timestamp`. A 404 is not retried until the URI changes. Files for cards Scryfall dropped are reported, never deleted.
- **What's fetched.** Every printing face from `default_cards`, minus digital-only printings and placeholder images.

### Other small things
- **Card identification is optional.** If `VISION_URL` is unset, the identify endpoints return `Unavailable` and nothing else changes. The base `compose.yaml` sets it for both local and prod.
- **Memory.** The `vision` container has `mem_limit: 1536m`. Expect roughly 900 MB used with a full index: model about 350 MB, index about 235 MB, feature cache about 130 MB.
- **Pre-existing formatting.** `internal/scryfall/types.go` already had a `gofmt` diff in `RawSet` before my change. I left it alone.

## 2. How to test it

### Already run here (all passing)
- **Go:** `go vet ./...` and `go test ./...` pass. New unit tests cover:
  - card parsing (`internal/scryfall/types_test.go`);
  - the vision client (`internal/vision/client_test.go`);
  - image validation and the "not configured" path (`internal/handler/card_identification_test.go`).
- **Go integration tests:** written and passing `go vet -tags integration` only, because Docker Desktop wasn't running:
  - `db/migrations/scryfall_cv_fields_integration_test.go` (migration up/down);
  - `internal/scryfall/sync_integration_test.go` (upsert of the new fields, double-faced cards, reprints grouping);
  - `internal/handler/card_identification_integration_test.go` (grouping, alternates, quad, errors, samples; stubbed vision).
- **Vision:** 28 pytest tests, including against the real CLIP model:
  - downloader: skips unchanged URLs, refetches on a `?timestamp` change, spaces requests ≥200 ms, resumes after an interruption, handles 404/429/backoff/abort;
  - index: incremental rebuild;
  - accuracy: 50/50 augmented webcam-style crops come back top-1 and geometrically verified;
  - HTTP service, sample saving, eval.
- **Frontend:** `npm test` (53 tests, including `src/api/identify.test.ts`) and `npm run lint` pass.

### For you to run
1. **Integration tests.** With Docker up, run `make test-integration-docker`, or `make test-integration` in the devcontainer.
2. **Vision tests in Docker, as CI runs them.** Run `make test-vision-docker`. This also proves the Dockerfile stages build; I couldn't build images here. The first build downloads the two models (~440 MB) from Hugging Face and verifies their sha256.
   - Locally, without Docker:
     ```
     python3 -m venv vision/.venv
     vision/.venv/bin/pip install -e 'vision[test]'
     vision/.venv/bin/thoth-vision fetch-model --all --model-dir vision/models
     make test-vision VISION_PY=.venv/bin/python
     ```
3. **Full stack locally** (optional; `make sync` hits the Scryfall API as usual):
   - `make up`: the `vision` service starts and logs "no index yet". `/v1/cards/identify` returns 503 "temporarily unavailable" until an index exists. That's expected.
   - To exercise it end to end without downloading everything, fetch a small batch: `make sync`, then `make vision-index ARGS="--limit 200"`.
     - That fetches 200 images at ≥200 ms each, about 1 minute, then indexes them.
     - `ARGS=--dry-run` instead only reports what would be fetched and makes no image requests.
   - Then POST a photo to `/v1/cards/identify` as a signed-in user. The body is `{"image": "<base64>"}`.

## 3. How to deploy it

1. **AWS (once).**
   - Create the ECR repository `thoth/vision`, the same way as `thoth/api` and `thoth/web`. The repos aren't in the CloudFormation template.
   - Make sure the VPS's pull role (`thoth-ecr-pull`, profile `thoth-ecr`) can read it.
   - Redeploy the CI role stack. Its push policy now includes `thoth/vision`:
     ```
     aws cloudformation deploy --region us-west-2 --stack-name thoth-github-ci \
       --template-file deploy/aws/github-ci.yaml --capabilities CAPABILITY_NAMED_IAM
     ```
2. **Check the VPS disk.** You need about 10 GB free for images, plus about 1 GB for the vision image: `ssh ubuntu@thoth.abandonedfactory.net df -h /var/lib/docker`.
3. **`make provision`.** It installs `/usr/local/bin/thoth-vision-index`, makes `thoth-deploy` also pull `vision`, and updates `thoth-sync`.
   - Nightly indexing stays **off** (`vision_nightly_index: false`).
   - Provision before merging, so the first CI deploy pulls `vision` too.
4. **Merge.** CI runs the new "Vision tests" step, builds and pushes `thoth/vision`, and deploys.
   - Migration 000012 runs on api start.
   - The next nightly `thoth-sync` fills the new catalog columns. Or run `thoth-sync` by hand on the VPS.
5. **First image download** (on the VPS, after a sync, so the bulk file is cached):
   ```
   thoth-vision-index --dry-run       # counts only, no image requests
   nohup thoth-vision-index > ~/vision-index.log 2>&1 &   # ~8-10 h, ~10 GB, then indexes
   ```
   - It holds the sync lock, so that night's sync is skipped if it's still running.
   - It resumes if interrupted.
   - If it fails on permissions writing `/data/card-images`, the new volume wasn't given the image's ownership. Fix it once with:
     ```
     docker run --rm -v thoth_card-images:/d alpine chown -R 65532:65532 /d
     ```
     and the same for `thoth_vision-data`.
6. **Measure before building the UI.**
   ```
   cd /opt/thoth
   IMAGE_TAG=$(cat DEPLOYED) docker compose --env-file .env.prod -f compose.yaml -f compose.prod.yaml \
     run --rm --entrypoint thoth-vision vision-index eval --synthetic 500 --no-real
   ```
   - Also try it with `--no-rerank`, and with `--rerank-candidates 60`.
   - For DINOv2, run the same `run` with `index --model dinov2-small` first, then `eval --models clip-vit-b32 dinov2-small --synthetic 500 --no-real`.
   - These numbers tell us whether shortlist recall is fine on real art.
7. **Health check.**
   ```
   docker compose ... exec vision python -c "import urllib.request as u; print(u.urlopen('http://localhost:8090/healthz').read())"
   ```
   It should report `index_size` around 110k. The Grafana "Card identification" row shows traffic once the UI exists.
8. **Turn on nightly updates.** Set `vision_nightly_index: true` in `deploy/ansible/group_vars/all.yml` and run `make provision`. After that, each nightly sync fetches only the images Scryfall changed, then re-indexes them.

## Housekeeping
- `frontend/tsconfig.tsbuildinfo` was rewritten by `tsc -b`, the known TH-23 build-cache follow-up. Discard it with `git checkout frontend/tsconfig.tsbuildinfo`.
- I didn't change any Jira statuses. TH-37/38/39 could move to In Progress or Done once merged. TH-41/42 are half done, with the UI parts in the camera plan.

## Update 2026-12-07: first test on real card art

Ran locally against 1,454 real image faces (sets `dsk`, `mid`, `inr`; fetched with the new
`fetch-images --set`). 150 synthetic webcam-style crops of those cards:

| Setup | Right art in top-30 shortlist | Top-1 | Verified but wrong |
|---|---|---|---|
| CLIP + re-rank | 110 | 103 | 8 |
| DINOv2 + re-rank | 141 | 136 | 5 |

- **Default model is now `dinov2-small`.** Deploy must build its index (`index` uses the default).
- **Open:** about 3% "verified but wrong". Consider requiring an inlier margin over the runner-up.
- **Open:** self-matching a stored image verifies only 19/25. Stored images are matched at half
  size, which leaves ~165 keypoints in the art. A larger query budget helped only slightly.
- **Fixed:** model files were 0600 root-only in the image, so the `vision` service couldn't start.

### Temporary model comparison page (remove before merging)
`make vision-compare-up` serves http://localhost:8091: webcam capture, every indexed model
side by side, per-model scoring, labelled photos saved to `samples/`. Teardown: delete
`vision/thoth_vision/compare.py`, `vision/tests/test_compare.py`, `compose.vision-compare.yaml`;
remove the `compare-page` subcommand from `vision/thoth_vision/cli.py` and the
`vision-compare-*` targets from the `Makefile`.
