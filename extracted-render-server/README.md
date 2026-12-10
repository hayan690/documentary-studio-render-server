# Documentary Studio render server

This service renders Documentary Studio projects in a server-side Chromium + FFmpeg worker. The Android client only uploads the render package and polls for status; it does not run FFmpeg or render frames locally.

## Important security change

**Use Firebase Authentication in production.** Set `FIREBASE_PROJECT_ID` to the Firebase project ID used by the app. The client must send a Firebase ID token on every `/api/*` request:

```http
Authorization: Bearer <Firebase ID token>
```

The server verifies the token signature against Google's Firebase signing certificates and checks issuer, audience, expiry and subject. Every render job is stamped with the verified Firebase UID. A different account receives `404` for that job, including status, upload, cancel and download requests. Never send a user ID header and never trust a UID supplied in the request body.

`RENDER_TOKEN` is retained only as a compatibility mode for a single trusted client. If `FIREBASE_PROJECT_ID` is not set, `RENDER_TOKEN` is required, and all clients share one identity. **That mode does not isolate accounts and must not be used for a multi-user production app.** If both are set, Firebase auth takes precedence.

## Run locally

Requirements: Node.js 20+, FFmpeg, and Playwright Chromium.

```bash
npm install
npx playwright install chromium
FIREBASE_PROJECT_ID=your-firebase-project-id DATA_DIR=./jobs npm start
```

For a local single-client smoke test only, you can instead set `RENDER_TOKEN=a-long-random-secret` and send it as `X-Token`.

## Docker deployment

The included Dockerfile installs FFmpeg and Playwright Chromium. Build and run:

```bash
docker build -t documentary-studio-render .
docker run --rm -p 8080:8080 \
  -e FIREBASE_PROJECT_ID=your-firebase-project-id \
  -e DATA_DIR=/data/jobs \
  -e WORKERS=1 \
  -v documentary-render-data:/data \
  documentary-studio-render
```

Attach a **persistent disk/volume** at `/data` on your hosting provider. Without persistent storage, uploaded jobs and completed renders can disappear when the container is replaced. Do not deploy a multi-user service on ephemeral disk and assume jobs survive restarts.

## Environment variables

| Variable | Default | Meaning |
|---|---:|---|
| `PORT` | `8080` | HTTP port |
| `FIREBASE_PROJECT_ID` | unset | Enables verified Firebase ID-token auth and per-UID job isolation |
| `RENDER_TOKEN` | unset | Legacy shared-token mode only; not per-user secure |
| `DATA_DIR` | `./jobs` | Job files; mount persistent storage here |
| `WORKERS` | `1` | Concurrent render jobs; keep at 1 on small instances, maximum 4 |
| `KEEP_HOURS` | `24` | Retention period for completed/failed/cancelled jobs |
| `MAX_FRAME_COUNT` | `1500000` | Upper bound for one render's frame count |
| `ALLOWED_ORIGINS` | `*` | Comma-separated browser origins; set to the app's real web origin(s) when known |

## API

- `GET /api/health` — public health check; reports auth mode and whether per-user isolation is enabled.
- `POST /api/render/jobs` — create a job; response `{ "id": "..." }`.
- `PUT /api/render/jobs/:id/assets/:filename` — upload one asset.
- `PUT /api/render/jobs/:id/spec` — upload the JSON render specification.
- `POST /api/render/jobs/:id/start` — queue the render.
- `GET /api/render/jobs/:id` — status and progress.
- `GET /api/render/jobs/:id/result` — download the MP4 (supports byte ranges).
- `DELETE /api/render/jobs/:id` — cancel/delete the job.

All `/api/*` endpoints other than health require authentication. In Firebase mode, use the same `Authorization: Bearer ...` header for every request, including upload and download. Job IDs are not authorization: ownership is checked on every operation.

## Restart and queue behavior

Queued jobs are restored from their metadata and re-enter the queue after a restart. A job that was actively rendering when the process stopped is marked failed; it cannot resume mid-frame, so the client must offer a retry. Uploading jobs remain available if their files and metadata were persisted. Persistent storage is required for these guarantees.

## Operational notes

- Default worker count is 1 to avoid exhausting small cloud instances. Increase only after checking RAM/CPU; Chromium and FFmpeg are memory/CPU intensive.
- The service validates render dimensions, FPS and frame count and enforces per-file and per-job upload limits.
- The browser renderer is served only to the local headless browser; job asset/spec routes are localhost-only.
- Use HTTPS in production. Do not expose `RENDER_TOKEN` in a public client bundle.
- Cloud rendering consumes CPU and storage; check the hosting provider's current pricing and quotas before deploying.
