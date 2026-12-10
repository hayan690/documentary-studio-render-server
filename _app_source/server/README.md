# Documentary Studio render server

Renders your project in the background on a server, so you can close the app and come back to download.
It draws every frame with the SAME code as the app (inside headless Chromium), so zoom, transitions,
subtitles and effects look identical. FFmpeg then encodes H.264 + AAC.

## What it needs
Node 20+, FFmpeg, Chromium (installed by Playwright). The Dockerfile does all of this.
Memory: 2 GB minimum, 4 GB better for long videos. More CPU cores = faster (it renders in parallel, up to 4 browsers).

## Deploy (any host that runs Docker or Node)
1. Put this `server` folder in a GitHub repo.
2. On a host such as Render.com, Railway, Fly.io or Google Cloud Run, create a service from that repo (it finds the Dockerfile).
3. Set the environment variable `RENDER_TOKEN` to a password you choose (do this, otherwise anyone can use your server).
4. Open the app, Export, "Render on server": enter the https address of your service and the same password, tap Test connection.

Environment variables: PORT, RENDER_TOKEN, WORKERS (parallel browsers, default up to 4), DATA_DIR, KEEP_HOURS (default 24).

Notes
- Finished videos are kept for 24 hours, then deleted.
- Some hosts sleep or restart services. If the server restarts during a render, that job fails and you upload again.
- Cloud hosts charge for CPU time. Check your host's pricing before long renders.
- The video is rendered from pictures at up to 1920 px (same limit as the app).
