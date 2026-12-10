# Documentary Studio — App and Render Server

The existing Documentary Studio editor is served from the same Railway service as its background render API.

## Open the app

https://documentary-studio-render-server-production.up.railway.app/

## Background rendering

- The main MP4 export sends the project to the server instead of rendering on the Android phone.
- The server queues and renders the job independently; closing the app after upload finishes does not stop the render.
- Reopen the app to check the saved job and download the finished MP4.
- The app uses the same Railway origin for the render API, avoiding the previous cross-origin connection problem.
- The Railway `RENDER_TOKEN` must be entered once in Export → Render on server. It is stored in the app's local browser storage and is sent in the `X-Token` header.
- Downloads fetch the MP4 with the authenticated header; the token is not placed in the download URL.

## Current deployment limits

- Authentication is currently in legacy shared-token mode. It does not provide per-user job isolation; do not treat this deployment as a multi-user production service.
- `DATA_DIR` currently uses temporary storage. Jobs and finished videos can be lost if the service restarts or is redeployed. A persistent volume is required for durable storage.
- The service is configured with one render worker to limit memory and CPU use.
- The app, health endpoint, render page, and browser CORS preflight have been checked. A complete end-to-end MP4 render using a real project still needs a user-side test.

## Health check

`GET /api/health` reports server readiness and the active authentication mode.
