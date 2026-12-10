// Documentary Studio render server.
// Needs: Node 20+, ffmpeg, and the "playwright" package with Chromium installed.
// It renders the project with the SAME drawing code as the app (inside headless Chromium),
// so the animations are identical, then encodes with FFmpeg.
//
// Env: PORT (default 8080), RENDER_TOKEN (optional shared password), WORKERS (parallel browsers),
//      DATA_DIR (default ./jobs), KEEP_HOURS (default 24)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const TOKEN = process.env.RENDER_TOKEN || '';
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || '';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map(x => x.trim()).filter(Boolean);
const MAX_FRAME_COUNT = Number(process.env.MAX_FRAME_COUNT || 1_500_000);
if (!FIREBASE_PROJECT_ID && !TOKEN) throw new Error('Configure FIREBASE_PROJECT_ID (recommended) or RENDER_TOKEN before starting.');
const DATA = path.resolve(process.env.DATA_DIR || path.join(HERE, 'jobs'));
const KEEP_MS = Number(process.env.KEEP_HOURS || 24) * 3600_000;
const WORKERS = Math.max(1, Math.min(4, Number(process.env.WORKERS || 1), Math.max(1, os.cpus().length)));
const MAX_FILE = 400 * 1024 * 1024;
const MAX_JOB = 4 * 1024 * 1024 * 1024;
fs.mkdirSync(DATA, { recursive: true });

const jobs = new Map(); // id -> { id, dir, state, progress, message, procs, cancel, createdAt, bytes }
let activeWorkers = 0;
const queue = [];
const certCache = { expiresAt: 0, certs: null };

const corsHeaders = (req) => {
  const origin = req.headers.origin || '';
  const allow = ALLOWED_ORIGINS.includes('*') ? '*' : (ALLOWED_ORIGINS.includes(origin) ? origin : 'null');
  return {
  'Access-Control-Allow-Origin': allow,
  'Vary': 'Origin',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Token',
  'Access-Control-Expose-Headers': 'Content-Length,Content-Range,Accept-Ranges',
  };
};
const send = (res, code, body, extra = {}) => {
  const isObj = body && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, { ...corsHeaders(res.req || { headers: {} }), 'Content-Type': isObj ? 'application/json' : 'text/plain', ...extra });
  res.end(isObj ? JSON.stringify(body) : body ?? '');
};
const safeName = (n) => /^[A-Za-z0-9._-]{1,120}$/.test(n) && !n.includes('..');
const jobOf = (id) => (/^[a-f0-9]{16}$/.test(id) ? jobs.get(id) : null);

function loadExisting() {
  for (const id of fs.readdirSync(DATA)) {
    const dir = path.join(DATA, id);
    const meta = path.join(dir, 'job.json');
    if (!fs.existsSync(meta)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(meta, 'utf8'));
      if (!j.ownerUid) { j.state = 'failed'; j.message = 'This old job has no account owner and cannot be accessed safely.'; }
      if (j.state === 'rendering') { j.state = 'failed'; j.message = 'The server restarted during rendering. Start this render again.'; }
      const restored = { ...j, dir, procs: new Set() };
      jobs.set(id, restored);
      if (j.state === 'queued') queue.push(id);
      if (j.state === 'failed') saveMeta(restored);
    } catch {}
  }
}
const saveMeta = (j) => {
  const { procs, cancel, ...rest } = j;
  try {
    const target = path.join(j.dir, 'job.json');
    const temp = `${target}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(rest));
    fs.renameSync(temp, target);
  } catch {}
};
const setState = (j, patch) => { Object.assign(j, patch); saveMeta(j); };

setInterval(() => {
  const now = Date.now();
  for (const [id, j] of jobs) {
    if (j.state === 'rendering' || j.state === 'queued') continue;
    if (now - (j.updatedAt || j.createdAt) > KEEP_MS) {
      fs.rmSync(j.dir, { recursive: true, force: true });
      jobs.delete(id);
    }
  }
}, 600_000).unref();

// Verify Firebase Authentication ID tokens. A client-supplied user ID is NEVER trusted.
async function firebaseCerts() {
  if (Date.now() < certCache.expiresAt && certCache.certs) return certCache.certs;
  const response = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!response.ok) throw new Error('Could not refresh Firebase signing certificates');
  const certs = await response.json();
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAge = Number((cacheControl.match(/max-age=(\d+)/) || [])[1] || 300);
  certCache.certs = certs;
  certCache.expiresAt = Date.now() + Math.max(60, Math.min(maxAge, 3600)) * 1000;
  return certs;
}
function decodePart(value) { return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')); }
async function authenticate(req) {
  if (FIREBASE_PROJECT_ID) {
    const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
    if (!match) return { error: 'Sign in is required.' };
    const parts = match[1].split('.');
    if (parts.length !== 3) return { error: 'Invalid sign-in token.' };
    try {
      const header = decodePart(parts[0]);
      const claims = decodePart(parts[1]);
      if (header.alg !== 'RS256' || !header.kid) return { error: 'Invalid sign-in token.' };
      const now = Math.floor(Date.now() / 1000);
      if (claims.aud !== FIREBASE_PROJECT_ID || claims.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
          typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 128 ||
          !Number.isFinite(claims.exp) || claims.exp <= now || !Number.isFinite(claims.iat) || claims.iat > now + 300 ||
          !Number.isFinite(claims.auth_time) || claims.auth_time > now + 300) return { error: 'Expired or invalid sign-in token.' };
      const certs = await firebaseCerts();
      const cert = certs[header.kid];
      if (!cert) { certCache.expiresAt = 0; return { error: 'Signing key is no longer valid. Sign in again.' }; }
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${parts[0]}.${parts[1]}`);
      verifier.end();
      if (!verifier.verify(cert, Buffer.from(parts[2], 'base64url'))) return { error: 'Invalid sign-in token.' };
      return { uid: claims.sub };
    } catch (e) { return { error: e.message === 'fetch failed' ? 'Authentication service unavailable.' : 'Could not verify sign-in token.' }; }
  }
  // Compatibility mode for a single trusted client. This does NOT provide per-account isolation.
  if (TOKEN && req.headers['x-token'] === TOKEN) return { uid: 'legacy-shared-client' };
  return { error: 'Wrong or missing token.' };
}

// ---------- HTTP ----------
const server = http.createServer(async (req, res) => {
  try {
    res.req = req;
    if (req.method === 'OPTIONS') return send(res, 204, '');
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;

    // static render page (used by headless Chromium on this machine only)
    if (p.startsWith('/render/')) {
      const f = path.join(HERE, 'public', path.basename(p));
      if (!fs.existsSync(f)) return send(res, 404, 'not found');
      res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html' });
      return fs.createReadStream(f).pipe(res);
    }
    // files for the internal browser (no token, localhost only)
    const internal = req.socket.remoteAddress && /127\.0\.0\.1|::1/.test(req.socket.remoteAddress);
    const mi = p.match(/^\/internal\/([a-f0-9]{16})\/(spec\.json|assets\/[A-Za-z0-9._-]+)$/);
    if (mi && internal) {
      const f = path.join(DATA, mi[1], mi[2]);
      if (!fs.existsSync(f)) return send(res, 404, 'not found');
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return fs.createReadStream(f).pipe(res);
    }

    if (p === '/api/health') return send(res, 200, { ok: true, render: true, workers: WORKERS, authRequired: true, authMode: FIREBASE_PROJECT_ID ? 'firebase' : 'legacy-token', perUserIsolation: !!FIREBASE_PROJECT_ID });
    const identity = await authenticate(req);
    if (identity.error) return send(res, 401, { error: identity.error });

    if (p === '/api/render/jobs' && req.method === 'POST') {
      const id = crypto.randomBytes(8).toString('hex');
      const dir = path.join(DATA, id);
      fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
      const j = { id, dir, ownerUid: identity.uid, state: 'uploading', progress: 0, message: 'Waiting for files', createdAt: Date.now(), updatedAt: Date.now(), bytes: 0, procs: new Set() };
      jobs.set(id, j); saveMeta(j);
      return send(res, 200, { id });
    }

    const m = p.match(/^\/api\/render\/jobs\/([a-f0-9]{16})(?:\/(.*))?$/);
    if (!m) return send(res, 404, { error: 'Not found' });
    const j = jobOf(m[1]);
    if (!j) return send(res, 404, { error: 'Unknown job (it may have expired).' });
    if (j.ownerUid !== identity.uid) return send(res, 404, { error: 'Unknown job (it may have expired).' });
    const sub = m[2] || '';

    if (sub === '' && req.method === 'GET') {
      return send(res, 200, { id: j.id, state: j.state, progress: j.progress, message: j.message, size: j.size || 0, queue: queue.indexOf(j.id) + 1 });
    }
    if (sub === '' && req.method === 'DELETE') {
      j.cancel?.();
      for (const pr of j.procs) try { pr.kill('SIGKILL'); } catch {}
      fs.rmSync(j.dir, { recursive: true, force: true });
      jobs.delete(j.id);
      const qi = queue.indexOf(j.id); if (qi >= 0) queue.splice(qi, 1);
      return send(res, 200, { ok: true });
    }
    if (sub.startsWith('assets/') && req.method === 'PUT') {
      const name = sub.slice(7);
      if (!safeName(name)) return send(res, 400, { error: 'Bad file name' });
      if (j.state !== 'uploading') return send(res, 409, { error: 'Job already started' });
      const f = path.join(j.dir, 'assets', name);
      if (fs.existsSync(f)) return send(res, 409, { error: 'This asset name was already uploaded for this job.' });
      let size = 0;
      const out = fs.createWriteStream(f);
      let aborted = false;
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_FILE || j.bytes + size > MAX_JOB) {
          aborted = true; req.unpipe(out); out.destroy(); req.resume(); fs.rm(f, { force: true }, () => {});
          if (!res.headersSent) send(res, 413, { error: 'Upload limit exceeded.' });
        }
      });
      req.pipe(out);
      out.on('finish', () => { if (!aborted) { j.bytes += size; j.updatedAt = Date.now(); send(res, 200, { ok: true, size }); } });
      out.on('error', () => { if (!res.headersSent) send(res, 500, { error: 'Write failed' }); });
      req.on('error', () => {});
      return;
    }
    if (sub === 'spec' && req.method === 'PUT') {
      const chunks = []; let n = 0;
      for await (const c of req) { n += c.length; if (n > 60e6) return send(res, 413, { error: 'Spec too large' }); chunks.push(c); }
      let spec;
      try { spec = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, { error: 'Bad JSON' }); }
      if (![spec.width, spec.height, spec.fps, spec.frameCount].every(Number.isFinite) ||
          !Number.isInteger(spec.width) || !Number.isInteger(spec.height) || !Number.isInteger(spec.fps) || !Number.isInteger(spec.frameCount) ||
          spec.width < 16 || spec.width > 3840 || spec.height < 16 || spec.height > 2160 || spec.fps < 1 || spec.fps > 60 ||
          spec.frameCount < 1 || spec.frameCount > MAX_FRAME_COUNT || !Array.isArray(spec.clips) || spec.clips.length > 10000) {
        return send(res, 400, { error: 'Invalid render spec or limits exceeded.' });
      }
      fs.writeFileSync(path.join(j.dir, 'spec.json'), JSON.stringify(spec));
      return send(res, 200, { ok: true });
    }
    if (sub === 'start' && req.method === 'POST') {
      if (!fs.existsSync(path.join(j.dir, 'spec.json'))) return send(res, 400, { error: 'Upload the spec first' });
      if (j.state !== 'uploading') return send(res, 409, { error: 'Already started' });
      setState(j, { state: 'queued', progress: 0, message: 'Waiting in line', updatedAt: Date.now() });
      queue.push(j.id); pump();
      return send(res, 200, { ok: true });
    }
    if (sub === 'result' && req.method === 'GET') {
      const f = path.join(j.dir, 'result.mp4');
      if (j.state !== 'done' || !fs.existsSync(f)) return send(res, 404, { error: 'Not ready' });
      const size = fs.statSync(f).size;
      const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      const name = `documentary-${j.id.slice(0, 6)}.mp4`;
      const base = { ...corsHeaders(req), 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Disposition': `attachment; filename="${name}"` };
      if (range) {
        const s = range[1] ? Number(range[1]) : 0; const e = range[2] ? Number(range[2]) : size - 1;
        if (!Number.isSafeInteger(s) || !Number.isSafeInteger(e) || s < 0 || e < s || s >= size) return send(res, 416, { error: 'Invalid byte range' }, { 'Content-Range': `bytes */${size}` });
        const end = Math.min(e, size - 1);
        res.writeHead(206, { ...base, 'Content-Range': `bytes ${s}-${end}/${size}`, 'Content-Length': end - s + 1 });
        return fs.createReadStream(f, { start: s, end }).pipe(res);
      }
      res.writeHead(200, { ...base, 'Content-Length': size });
      return fs.createReadStream(f).pipe(res);
    }
    return send(res, 404, { error: 'Not found' });
  } catch (e) {
    if (!res.headersSent) send(res, 500, { error: String(e?.message || e) });
  }
});

// ---------- rendering ----------
function pump() {
  while (activeWorkers < WORKERS && queue.length) {
    const id = queue.shift();
    const j = jobs.get(id);
    if (!j || j.state !== 'queued') continue;
    activeWorkers++;
    renderJob(j)
      .catch((e) => { if (j.state !== 'cancelled') setState(j, { state: 'failed', message: String(e?.message || e).slice(0, 300), updatedAt: Date.now() }); })
      .finally(() => { activeWorkers--; pump(); });
  }
}

function run(j, cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const pr = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'pipe'], ...opts });
    j.procs.add(pr);
    let err = '';
    pr.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
    pr.on('error', reject);
    pr.on('close', (code) => { j.procs.delete(pr); code === 0 ? resolve() : reject(new Error(`${cmd} failed: ${err.slice(-400)}`)); });
    opts.onSpawn?.(pr);
  });
}

async function renderJob(j) {
  const { chromium } = await import('playwright');
  const spec = JSON.parse(fs.readFileSync(path.join(j.dir, 'spec.json'), 'utf8'));
  const total = spec.frameCount;
  const fps = spec.fps;
  let cancelled = false;
  j.cancel = () => { cancelled = true; };
  setState(j, { state: 'rendering', progress: 0.01, message: 'Starting the renderer', updatedAt: Date.now() });

  const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  j.procs.add({ kill: () => browser.close().catch(() => {}) });
  try {
    const base = `http://127.0.0.1:${PORT}/internal/${j.id}`;
    const pageUrl = `http://127.0.0.1:${PORT}/render/render.html`;
    const openPage = async () => {
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
      page.on('pageerror', (e) => { j.lastPageError = String(e).slice(0, 300); });
      await page.goto(pageUrl);
      return page;
    };

    // 1) audio (one page does the mix, same code as the app)
    setState(j, { message: 'Mixing audio', progress: 0.02 });
    const audioPage = await openPage();
    await audioPage.evaluate((b) => window.R.init(b), base);
    const { samples, rate } = await audioPage.evaluate((b) => window.R.mixAudio(b), base);
    const rawAudio = path.join(j.dir, 'audio.raw');
    const ws = fs.createWriteStream(rawAudio);
    const SLICE = 1_000_000;
    for (let s = 0; s < samples; s += SLICE) {
      if (cancelled) throw new Error('cancelled');
      const b64 = await audioPage.evaluate(([f, c]) => window.R.audioSlice(f, c), [s, SLICE]);
      if (!ws.write(Buffer.from(b64, 'base64'))) await new Promise((r) => ws.once('drain', r));
    }
    await new Promise((r) => ws.end(r));
    await audioPage.close();

    // 2) video chunks in parallel
    const W = Math.min(WORKERS, Math.max(1, Math.floor(total / (fps * 20))) || 1);
    const per = Math.ceil(total / W);
    const done = new Array(W).fill(0);
    const update = () => {
      const d = done.reduce((a, b) => a + b, 0);
      const pr = 0.05 + 0.85 * (d / total);
      setState(j, { progress: pr, message: `Rendering frame ${d} of ${total}` });
    };
    const chunkFiles = [];
    await Promise.all(Array.from({ length: W }, async (_, w) => {
      const a = w * per, b = Math.min(total, a + per);
      if (a >= b) return;
      const out = path.join(j.dir, `chunk_${w}.mp4`);
      chunkFiles[w] = out;
      const page = await openPage();
      await page.evaluate((bs) => window.R.init(bs), base);
      let ff;
      const finished = run(j, 'ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-g', String(fps * 2), '-keyint_min', String(fps * 2),
        '-threads', String(Math.max(1, Math.floor(os.cpus().length / W))), '-an', '-movflags', '+faststart', out], { onSpawn: (p) => { ff = p; } });
      await new Promise((r) => setImmediate(r));
      ff.stdin.on('error', () => {});
      for (let f = a; f < b; f++) {
        if (cancelled) throw new Error('cancelled');
        const b64 = await page.evaluate((n) => window.R.frame(n), f);
        const buf = Buffer.from(b64, 'base64');
        if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
        done[w]++;
        if (done[w] % 20 === 0) update();
      }
      ff.stdin.end();
      await finished;
      await page.close();
    }));
    update();
    if (cancelled) throw new Error('cancelled');

    // 3) join + audio
    setState(j, { message: 'Joining video and audio', progress: 0.92 });
    const list = path.join(j.dir, 'list.txt');
    fs.writeFileSync(list, chunkFiles.filter(Boolean).map((f) => `file '${f}'`).join('\n'));
    const final = path.join(j.dir, 'result.mp4');
    await run(j, 'ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list,
      '-f', 's16le', '-ar', String(rate), '-ac', '2', '-i', rawAudio,
      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', final]);
    for (const f of chunkFiles) fs.rmSync(f, { force: true });
    fs.rmSync(rawAudio, { force: true });
    fs.rmSync(path.join(j.dir, 'assets'), { recursive: true, force: true });
    setState(j, { state: 'done', progress: 1, message: 'Video ready', size: fs.statSync(final).size, updatedAt: Date.now() });
  } catch (e) {
    if (String(e?.message) === 'cancelled') { setState(j, { state: 'cancelled', message: 'Cancelled' }); return; }
    throw new Error(`${e?.message || e}${j.lastPageError ? ' | ' + j.lastPageError : ''}`);
  } finally {
    await browser.close().catch(() => {});
    j.procs.clear();
  }
}

loadExisting();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Render server on :${PORT} (workers ${WORKERS}, auth ${FIREBASE_PROJECT_ID ? 'Firebase UID isolation' : 'legacy shared token - no per-user isolation'})`);
  pump();
});
