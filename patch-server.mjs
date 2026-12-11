import fs from 'node:fs';

const file = process.argv[2] || '/app/render-server.mjs';
let source = fs.readFileSync(file, 'utf8');

function replaceOnce(needle, replacement, label) {
  if (!source.includes(needle)) {
    if (source.includes(replacement)) return;
    throw new Error('Render server patch marker missing: ' + label);
  }
  source = source.replace(needle, replacement);
}

const helpers = [
  'function requestOrigin(req) {',
  "  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();",
  "  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();",
  "  return host ? proto + '://' + host : '';",
  '}',
  'function isSameOrigin(req) {',
  "  const origin = req.headers.origin;",
  "  if (typeof origin === 'string' && origin) return origin === requestOrigin(req);",
  "  return req.headers['sec-fetch-site'] === 'same-origin';",
  '}',
  'function cookieValue(req, name) {',
  "  for (const part of String(req.headers.cookie || '').split(';')) {",
  "    const item = part.trim(); const at = item.indexOf('=');",
  "    if (at > 0 && item.slice(0, at) === name) { try { return decodeURIComponent(item.slice(at + 1)); } catch { return ''; } }",
  '  }',
  "  return '';",
  '}',
  'const SESSION_SECRET_FILE = path.join(DATA, ".browser-session-secret");',
  'let SESSION_SECRET;',
  'try { SESSION_SECRET = fs.readFileSync(SESSION_SECRET_FILE); } catch {',
  '  const candidate = crypto.randomBytes(32);',
  '  try { fs.writeFileSync(SESSION_SECRET_FILE, candidate, { flag: "wx", mode: 0o600 }); SESSION_SECRET = candidate; }',
  '  catch { SESSION_SECRET = fs.readFileSync(SESSION_SECRET_FILE); }',
  '}',
  'function sessionSignature(id) {',
  "  return crypto.createHmac('sha256', SESSION_SECRET).update('docstudio-session:' + id).digest('base64url');",
  '}',
  'function verifyBrowserSession(req) {',
  "  const parts = cookieValue(req, 'docstudio_session').split('.');",
  "  if (parts.length !== 2 || !/^[a-f0-9]{48}$/.test(parts[0])) return null;",
  '  const expected = Buffer.from(sessionSignature(parts[0]));',
  '  const supplied = Buffer.from(parts[1]);',
  '  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;',
  "  return { uid: 'browser:' + parts[0], browserSession: true };",
  '}',
  'function assetOwnerDir(uid) {',
  "  const ownerKey = crypto.createHash('sha256').update(String(uid)).digest('hex');",
  "  const dir = path.join(DATA, 'assets', ownerKey);",
  '  fs.mkdirSync(dir, { recursive: true });',
  '  return dir;',
  '}',
  "function assetFile(uid, hash) { return path.join(assetOwnerDir(uid), hash + '.asset'); }",
  ''
].join('\n');

if (!source.includes('function verifyBrowserSession(req)')) {
  replaceOnce('async function authenticate(req) {', helpers + 'async function authenticate(req) {', 'Firebase authenticate function');
  replaceOnce(
    'async function authenticate(req) {\n  if (FIREBASE_PROJECT_ID) {',
    "async function authenticate(req) {\n  // Browser sessions are allowed only in legacy single-client mode. Firebase UID verification remains mandatory when configured.\n  if (!FIREBASE_PROJECT_ID) {\n    const browserSession = verifyBrowserSession(req);\n    if (browserSession) return browserSession;\n  }\n  if (FIREBASE_PROJECT_ID) {",
    'authentication function body'
  );
}

// The app itself is hosted from this same Railway service.
if (!source.includes("p === '/' || p === '/index.html'")) {
  const renderStaticMarker = "    // static render page (used by headless Chromium on this machine only)\n";
  const appRoute = [
    "    if ((p === '/' || p === '/index.html' || p === '/studio.html') && req.method === 'GET') {",
    "      const appFile = path.join(HERE, 'public', 'index.html');",
    "      if (!fs.existsSync(appFile)) return send(res, 404, 'app not built');",
    "      res.writeHead(200, { ...corsHeaders(req), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });",
    "      return fs.createReadStream(appFile).pipe(res);",
    "    }",
    ''
  ].join('\n');
  replaceOnce(renderStaticMarker, appRoute + renderStaticMarker, 'static render-page route');
}

// Establish a signed same-origin browser session before the normal API authentication check.
if (!source.includes("p === '/api/session'")) {
  const authCall = '    const identity = await authenticate(req);';
  const sessionRoute = [
    "    if (p === '/api/session' && req.method === 'GET') {",
    "      if (FIREBASE_PROJECT_ID) return send(res, 403, { error: 'Firebase sign-in is required for this server.' });",
    "      if (!isSameOrigin(req)) return send(res, 403, { error: 'Open Documentary Studio from its own website.' });",
    "      if (!verifyBrowserSession(req)) {",
    "        const id = crypto.randomBytes(24).toString('hex');",
    "        const value = id + '.' + sessionSignature(id);",
    "        res.setHeader('Set-Cookie', 'docstudio_session=' + encodeURIComponent(value) + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000');",
    '      }',
    "      return send(res, 200, { ok: true }, { 'Cache-Control': 'no-store' });",
    '    }',
    ''
  ].join('\n');
  replaceOnce(authCall, sessionRoute + authCall, 'normal API authentication call');
}

const identityLine = '    if (identity.error) return send(res, 401, { error: identity.error });';
if (!source.includes('Same-origin browser-session CSRF guard')) {
  replaceOnce(
    identityLine,
    identityLine + "\n    // Same-origin browser-session CSRF guard.\n    if (identity.browserSession && ['POST', 'PUT', 'DELETE'].includes(req.method) && !isSameOrigin(req)) return send(res, 403, { error: 'Cross-origin request blocked.' });",
    'identity error guard'
  );
}

// Private history list; every query is scoped to the authenticated owner UID.
if (!source.includes("p === '/api/render/jobs' && req.method === 'GET'")) {
  const createMarker = "    if (p === '/api/render/jobs' && req.method === 'POST') {";
  const history = [
    "    if (p === '/api/render/jobs' && req.method === 'GET') {",
    '      const list = Array.from(jobs.values())',
    '        .filter((j) => j.ownerUid === identity.uid)',
    '        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))',
    '        .map((j) => ({',
    "          id: j.id, title: j.title || 'Untitled video', state: j.state, progress: j.progress || 0,",
    '          message: j.message || "", createdAt: j.createdAt || 0, updatedAt: j.updatedAt || 0,',
    '          durationMs: j.durationMs || 0, width: j.width || 0, height: j.height || 0, fps: j.fps || 0,',
    "          size: j.size || 0, downloadable: j.state === 'done' && fs.existsSync(path.join(j.dir, 'result.mp4'))",
    '        }));',
    "      return send(res, 200, { jobs: list }, { 'Cache-Control': 'no-store' });",
    '    }',
    ''
  ].join('\n');
  replaceOnce(createMarker, history + createMarker, 'create render job route');
}

// Save display metadata with each job. Its existing ownerUid remains the security boundary.
const createJob = "      const j = { id, dir, ownerUid: identity.uid, state: 'uploading', progress: 0, message: 'Waiting for files', createdAt: Date.now(), updatedAt: Date.now(), bytes: 0, procs: new Set() };";
replaceOnce(
  createJob,
  "      const j = { id, dir, ownerUid: identity.uid, title: 'Untitled video', durationMs: 0, width: 0, height: 0, fps: 0, state: 'uploading', progress: 0, message: 'Waiting for files', createdAt: Date.now(), updatedAt: Date.now(), bytes: 0, procs: new Set() };",
  'job creation metadata'
);

// Explicit retry uses the original spec and uploaded assets; it does not ask for a re-upload.
if (!source.includes("sub === 'retry'")) {
  const subMarker = "    const sub = m[2] || '';";
  const retry = [
    "    if (sub === 'retry' && req.method === 'POST') {",
    "      if (j.state !== 'failed') return send(res, 409, { error: 'Only failed renders can be retried.' });",
    "      if (!fs.existsSync(path.join(j.dir, 'spec.json')) || !fs.existsSync(path.join(j.dir, 'assets'))) return send(res, 409, { error: 'Saved render inputs are incomplete; start a new render.' });",
    "      fs.rmSync(path.join(j.dir, 'result.mp4'), { force: true });",
    "      setState(j, { state: 'queued', progress: 0, message: 'Retry queued using saved render inputs', updatedAt: Date.now() });",
    '      if (!queue.includes(j.id)) queue.push(j.id);',
    '      pump();',
    "      return send(res, 200, { ok: true, id: j.id, state: 'queued' });",
    '    }',
    ''
  ].join('\n');
  replaceOnce(subMarker, subMarker + '\n\n' + retry, 'render job sub-route');
}

// Persist title, duration and format when the render specification arrives.
const specWrite = "      fs.writeFileSync(path.join(j.dir, 'spec.json'), JSON.stringify(spec));\n      return send(res, 200, { ok: true });";
const specWriteReplacement = [
  "      fs.writeFileSync(path.join(j.dir, 'spec.json'), JSON.stringify(spec));",
  '      setState(j, {',
  "        title: String(spec.projectTitle || spec.title || j.title || 'Untitled video').slice(0, 160),",
  '        durationMs: Number(spec.masterClockMs || 0), width: Number(spec.width || 0),',
  '        height: Number(spec.height || 0), fps: Number(spec.fps || 0), updatedAt: Date.now()',
  '      });',
  '      return send(res, 200, { ok: true });'
].join('\n');
replaceOnce(specWrite, specWriteReplacement, 'render specification persistence');

/* Persistent owner-scoped content-addressed media library. */
if (!source.includes("p === '/api/assets/lookup'")) {
  const marker = "    if (p === '/api/render/jobs' && req.method === 'GET') {";
  const routes = [
    "    if (p === '/api/assets/lookup' && req.method === 'POST') {",
    '      const chunks = []; let bytes = 0;',
    '      for await (const chunk of req) { bytes += chunk.length; if (bytes > 2000000) return send(res, 413, { error: "Asset lookup is too large." }); chunks.push(chunk); }',
    '      let body; try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(res, 400, { error: "Invalid asset lookup." }); }',
    '      if (!Array.isArray(body.hashes) || body.hashes.length > 10000) return send(res, 400, { error: "Invalid asset hash list." });',
    '      const hashes = [...new Set(body.hashes.filter((h) => typeof h === "string" && /^[a-f0-9]{64}$/.test(h)))];',
    '      const existing = hashes.filter((h) => fs.existsSync(assetFile(identity.uid, h)));',
    "      return send(res, 200, { existing }, { 'Cache-Control': 'no-store' });",
    '    }',
    '    const assetMatch = p.match(/^\\/api\\/assets\\/([a-f0-9]{64})$/);',
    "    if (assetMatch && req.method === 'PUT') {",
    '      const hash = assetMatch[1]; const target = assetFile(identity.uid, hash);',
    '      if (fs.existsSync(target)) { req.resume(); return send(res, 200, { ok: true, cached: true, size: fs.statSync(target).size }); }',
    '      const temp = target + "." + crypto.randomBytes(8).toString("hex") + ".part";',
    '      const out = fs.createWriteStream(temp, { flags: "wx" }); const digest = crypto.createHash("sha256");',
    '      let size = 0; let aborted = false; let responded = false;',
    '      const reply = (code, body) => { if (!responded && !res.headersSent && !res.destroyed) { responded = true; send(res, code, body); } };',
    '      req.on("data", (chunk) => { if (aborted) return; size += chunk.length; digest.update(chunk); if (size > MAX_FILE) { aborted = true; req.unpipe(out); out.destroy(); req.resume(); fs.rm(temp, { force: true }, () => {}); reply(413, { error: "Asset exceeds the per-file upload limit." }); } });',
    '      req.on("aborted", () => { aborted = true; out.destroy(); fs.rm(temp, { force: true }, () => {}); });',
    '      out.on("error", () => { aborted = true; fs.rm(temp, { force: true }, () => {}); reply(500, { error: "Could not store media asset." }); });',
    '      out.on("finish", () => {',
    '        if (aborted) return;',
    '        const actualHash = digest.digest("hex");',
    '        if (actualHash !== hash) { fs.rm(temp, { force: true }, () => {}); return reply(400, { error: "Asset content hash did not match." }); }',
    '        void (async () => {',
    '          let storedPath = temp; let storedType = String(req.headers["content-type"] || "application/octet-stream");',
    '          if (storedType.startsWith("image/") && size > 1500000) {',
    '            const optimized = temp + ".jpg";',
    '            await run({ procs: new Set() }, "ffmpeg", ["-y", "-v", "error", "-i", temp, "-vf", "scale=1920:1920:force_original_aspect_ratio=decrease", "-q:v", "2", "-frames:v", "1", "-threads", "1", optimized], { stdio: ["ignore", "ignore", "pipe"] });',
    '            fs.rmSync(temp, { force: true }); storedPath = optimized; storedType = "image/jpeg";',
    '          }',
    '          if (fs.existsSync(target)) { fs.rmSync(storedPath, { force: true }); return reply(200, { ok: true, cached: true, size: fs.statSync(target).size }); }',
    '          fs.renameSync(storedPath, target);',
    '          const metadata = { hash, ownerUid: identity.uid, originalSize: size, storedSize: fs.statSync(target).size, originalType: String(req.headers["content-type"] || "application/octet-stream"), storedType, createdAt: Date.now() };',
    '          fs.writeFileSync(target + ".json", JSON.stringify(metadata));',
    '          reply(200, { ok: true, cached: false, size: metadata.storedSize });',
    '        })().catch((error) => { fs.rm(temp, { force: true }, () => {}); reply(500, { error: "Media optimization failed: " + String(error?.message || error).slice(0, 180) }); });',
    '      });',
    '      req.pipe(out); return;',
    '    }',
    ''
  ].join('\\n');
  if (!source.includes(marker)) throw new Error('Asset API insertion marker missing');
  source = source.replace(marker, routes + marker);
}

/* Link owner-scoped cached assets into the job directory without copying them. */
if (!source.includes('const assetRefs = spec.assetRefs')) {
  const marker = "      fs.writeFileSync(path.join(j.dir, 'spec.json'), JSON.stringify(spec));";
  const linkCode = [
    '      const assetRefs = spec.assetRefs && typeof spec.assetRefs === "object" ? spec.assetRefs : null;',
    '      if (assetRefs) {',
    '        const entries = Object.entries(assetRefs); if (entries.length > 10000) return send(res, 400, { error: "Too many media references." });',
    '        let totalAssetBytes = 0;',
    '        for (const [name, hash] of entries) {',
    '          if (!safeName(name) || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return send(res, 400, { error: "Invalid media reference." });',
    '          const stored = assetFile(identity.uid, hash); if (!fs.existsSync(stored)) return send(res, 400, { error: "A required media asset is missing from the library." });',
    '          totalAssetBytes += fs.statSync(stored).size; if (totalAssetBytes > MAX_JOB) return send(res, 413, { error: "Combined media exceeds the render job limit." });',
    '          const destination = path.join(j.dir, "assets", name);',
    '          if (!fs.existsSync(destination)) { try { fs.linkSync(stored, destination); } catch { fs.copyFileSync(stored, destination); } }',
    '        }',
    '      }',
  ].join('\\n');
  if (!source.includes(marker)) throw new Error('Spec file write marker missing for asset linking');
  source = source.replace(marker, linkCode + '\\n' + marker);
}
// Keep render records and completed MP4s until the owner manually deletes them.
const cleanupStart = source.indexOf('setInterval(() => {');
const cleanupEnd = source.indexOf('// Verify Firebase Authentication ID tokens.', cleanupStart);
if (cleanupStart >= 0 && cleanupEnd > cleanupStart) {
  source = source.slice(0, cleanupStart) + '// Render records and MP4 files are retained until their owner deletes them.\n\n' + source.slice(cleanupEnd);
}

// Return the stored format metadata in job status.
source = source.replace(
  "      return send(res, 200, { id: j.id, state: j.state, progress: j.progress, message: j.message, size: j.size || 0, queue: queue.indexOf(j.id) + 1 });",
  "      return send(res, 200, { id: j.id, title: j.title || 'Untitled video', state: j.state, progress: j.progress, message: j.message, size: j.size || 0, createdAt: j.createdAt || 0, durationMs: j.durationMs || 0, width: j.width || 0, height: j.height || 0, fps: j.fps || 0, queue: queue.indexOf(j.id) + 1 });"
);

/* Stable browser sessions: rotating RENDER_TOKEN must not invalidate saved job owners. */
source = source.replace(
  "authMode: FIREBASE_PROJECT_ID ? 'firebase' : 'legacy-token', perUserIsolation: !!FIREBASE_PROJECT_ID",
  "authMode: FIREBASE_PROJECT_ID ? 'firebase' : 'browser-session', perUserIsolation: !!FIREBASE_PROJECT_ID, perSessionIsolation: !FIREBASE_PROJECT_ID"
);
source = source.replace(
  "legacy shared token - no per-user isolation",
  "browser-session isolation (account login not configured)"
);

/* Durable progress and ETA. Frame progress is measured from frames delivered to FFmpeg; final mux progress uses FFmpeg out_time_ms. */
if (!source.includes('function runWithProgress(j, cmd, args, totalMs, onProgress)')) {
  const marker = 'async function renderJob(j) {';
  const helper = [
    'function runWithProgress(j, cmd, args, totalMs, onProgress) {',
    '  return new Promise((resolve, reject) => {',
    "    const pr = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });",
    '    j.procs.add(pr);',
    "    let err = ''; let buffer = '';",
    "    pr.stdout.on('data', (chunk) => { buffer += chunk.toString('utf8'); let at; while ((at = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, at).trim(); buffer = buffer.slice(at + 1); const split = line.indexOf('='); if (split < 1) continue; const key = line.slice(0, split); const value = line.slice(split + 1); if (key === 'out_time_ms') { const n = Number(value); if (Number.isFinite(n)) onProgress(Math.max(0, n / 1000)); } } });",
    "    pr.stderr.on('data', (d) => { err = (err + d).slice(-1500); });",
    "    pr.on('error', (e) => { j.procs.delete(pr); reject(e); });",
    "    pr.on('close', (code) => { j.procs.delete(pr); code === 0 ? resolve() : reject(new Error(cmd + ' failed: ' + err.slice(-400))); });",
    '  });',
    '}',
    ''
  ].join('\n');
  if (!source.includes(marker)) throw new Error('renderJob insertion marker missing');
  source = source.replace(marker, helper + marker);
}

const renderStartOld = [
  '  const total = spec.frameCount;',
  '  const fps = spec.fps;',
  '  let cancelled = false;',
  '  j.cancel = () => { cancelled = true; };',
  "  setState(j, { state: 'rendering', progress: 0.01, message: 'Starting the renderer', updatedAt: Date.now() });"
].join('\n');
const renderStartNew = [
  '  const total = spec.frameCount;',
  '  const fps = spec.fps;',
  '  const renderStartedAt = Date.now();',
  '  let cancelled = false;',
  '  j.cancel = () => { cancelled = true; };',
  "  setState(j, { state: 'rendering', progress: 0.01, etaSeconds: null, startedAt: renderStartedAt, message: 'Starting the renderer', updatedAt: Date.now() });"
].join('\n');
if (source.includes(renderStartOld)) source = source.replace(renderStartOld, renderStartNew);
else if (!source.includes('const renderStartedAt = Date.now();')) throw new Error('render start marker missing');

const updateOld = [
  '      const d = done.reduce((a, b) => a + b, 0);',
  '      const pr = 0.05 + 0.85 * (d / total);',
  '      setState(j, { progress: pr, message: `Rendering frame ${d} of ${total}` });'
].join('\n');
const updateNew = [
  '      const d = done.reduce((a, b) => a + b, 0);',
  '      const pr = 0.05 + 0.85 * (d / total);',
  '      const elapsedSeconds = Math.max(0.001, (Date.now() - renderStartedAt) / 1000);',
  '      const framesPerSecond = d > 0 ? d / elapsedSeconds : 0;',
  '      const etaSeconds = framesPerSecond > 0 ? Math.max(0, Math.ceil((total - d) / framesPerSecond)) : null;',
  "      setState(j, { progress: pr, etaSeconds, message: 'Rendering frame ' + d + ' of ' + total, updatedAt: Date.now() });"
].join('\n');
if (source.includes(updateOld)) source = source.replace(updateOld, updateNew);
else if (!source.includes('const framesPerSecond = d > 0')) throw new Error('frame progress update marker missing');

const joinOld = [
  "    setState(j, { message: 'Joining video and audio', progress: 0.92 });",
  "    const list = path.join(j.dir, 'list.txt');"
].join('\n');
const joinNew = [
  '    const joinStartedAt = Date.now();',
  "    setState(j, { message: 'Joining video and audio', progress: 0.92, etaSeconds: null, updatedAt: Date.now() });",
  "    const list = path.join(j.dir, 'list.txt');"
].join('\n');
if (source.includes(joinOld)) source = source.replace(joinOld, joinNew);
else if (!source.includes('const joinStartedAt = Date.now();')) throw new Error('join phase marker missing');

const muxOld = [
  "    await run(j, 'ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list,",
  "      '-f', 's16le', '-ar', String(rate), '-ac', '2', '-i', rawAudio,",
  "      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', final]);"
].join('\n');
const muxNew = [
  '    const totalMs = Math.max(1, Number(spec.masterClockMs || (total / fps * 1000)));',
  '    let lastMuxUpdate = 0;',
  "    await runWithProgress(j, 'ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list,",
  "      '-f', 's16le', '-ar', String(rate), '-ac', '2', '-i', rawAudio,",
  "      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', final], totalMs, (outMs) => {",
  '        const now = Date.now(); if (now - lastMuxUpdate < 1000 && outMs < totalMs) return; lastMuxUpdate = now;',
  '        const ratio = Math.max(0, Math.min(1, outMs / totalMs));',
  '        const elapsedSeconds = Math.max(0.001, (now - joinStartedAt) / 1000);',
  '        const outputSeconds = outMs / 1000;',
  '        const speed = outputSeconds / elapsedSeconds;',
  '        const etaSeconds = speed > 0 ? Math.max(0, Math.ceil((totalMs / 1000 - outputSeconds) / speed)) : null;',
  "        setState(j, { progress: 0.92 + 0.07 * ratio, etaSeconds, message: 'Finalizing MP4 (' + Math.round(ratio * 100) + '%)', updatedAt: now });",
  '      });'
].join('\n');
if (source.includes(muxOld)) source = source.replace(muxOld, muxNew);
else if (!source.includes("runWithProgress(j, 'ffmpeg'")) throw new Error('final mux command marker missing');

source = source.replace("setState(j, { state: 'done', progress: 1, message: 'Video ready', size: fs.statSync(final).size, updatedAt: Date.now() });", "setState(j, { state: 'done', progress: 1, etaSeconds: 0, message: 'Video ready', size: fs.statSync(final).size, updatedAt: Date.now() });");
source = source.replace("setState(j, { state: 'failed', message: String(e?.message || e).slice(0, 300), updatedAt: Date.now() });", "setState(j, { state: 'failed', etaSeconds: null, message: String(e?.message || e).slice(0, 300), updatedAt: Date.now() });");
source = source.replace("state: j.state, progress: j.progress || 0,", "state: j.state === 'rendering' ? 'processing' : j.state === 'done' ? 'completed' : j.state, progress: j.progress || 0, etaSeconds: Number.isFinite(j.etaSeconds) ? j.etaSeconds : null,");
source = source.replace("state: j.state, progress: j.progress, message: j.message, size: j.size || 0,", "state: j.state === 'rendering' ? 'processing' : j.state === 'done' ? 'completed' : j.state, progress: j.progress, etaSeconds: Number.isFinite(j.etaSeconds) ? j.etaSeconds : null, message: j.message, size: j.size || 0,");
if (!source.includes("state: j.state === 'rendering' ? 'processing'")) throw new Error('public state mapping not applied');

fs.writeFileSync(file, source);
console.log('Patched actual Firebase-compatible render server with same-origin sessions, owner-scoped history, retry and non-expiring records.');
