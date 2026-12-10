# Documentary Studio Render Server

This repository contains the packaged render-server source and a root Dockerfile that extracts and builds it automatically.

## Build

The root Dockerfile:
- extracts `documentary-studio-render-server-fixed.zip`
- installs Node dependencies and Playwright Chromium
- installs FFmpeg and required fonts
- starts `render-server.mjs`

The ZIP is intentionally kept in the repository as the source package used by the Docker build.

## Required production configuration

Set these environment variables in the hosting dashboard:

- `FIREBASE_PROJECT_ID`: the exact Firebase project ID used by Documentary Studio. This enables Firebase ID-token verification and per-user job ownership.
- `DATA_DIR`: set to the mounted persistent disk path, for example `/data/jobs`.
- `WORKERS`: start with `1`; increase only after checking available CPU and RAM.
- `ALLOWED_ORIGINS`: comma-separated app web origins if browser CORS restrictions are needed.

Do not use `RENDER_TOKEN` for a multi-user production app. That compatibility mode shares one identity and does not isolate user accounts.

## Persistent storage is required

Attach a persistent disk/volume and mount it at `/data` (or configure `DATA_DIR` to the provider's mount path). Without persistent storage, uploaded assets and finished renders can disappear when the host replaces or restarts the container.

## Health check

Use:

```
GET /api/health
```

The health response reports whether authentication is required and whether per-user isolation is enabled.

## App integration still required

The Android app must attach a fresh Firebase ID token to every render API request:

```
Authorization: Bearer <Firebase ID token>
```

This includes job creation, asset/spec upload, start, status polling, cancellation, and result download. The token must come from the currently signed-in Firebase user; never send a client-supplied UID as proof of identity.

## Important status

The server package has passed syntax and API smoke checks. A full MP4 render and a live hosting deployment have not yet been verified. The app-to-server authentication and upload integration must also be completed before the complete workflow is ready.

<!-- temporary workflow trigger 2 -->
