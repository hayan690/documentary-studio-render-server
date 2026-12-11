import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2] || '/app/render-server.mjs';
let source = fs.readFileSync(file, 'utf8');
source = source.replace("import { spawn } from 'node:child_process';", "import { spawn } from 'node:child_process';\nimport webpush from 'web-push';");
const packageFile = path.join(path.dirname(file), 'package.json');
if (fs.existsSync(packageFile)) {
  const packageJson = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
  packageJson.dependencies = packageJson.dependencies || {};
  packageJson.dependencies['web-push'] = packageJson.dependencies['web-push'] || '^3.6.7';
  fs.writeFileSync(packageFile, JSON.stringify(packageJson, null, 2) + '\n');
}

function replaceOnce(needle, replacement, label) {
  if (!source.includes(needle)) {
    if (source.includes(replacement)) return;
    throw new Error('Render server patch marker missing: ' + label);
  }
  source = source.replace(needle, replacement);
}

const helpers = [
  'function requestOrigin(req) {',
  "  const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();",
  "  const proto = protoHeader || (req.socket && req.socket.encrypted ? 'https' : 'http');",
  "  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();",
  "  return host ? proto + '://' + host : '';",
  '}',
  'function isSameOrigin(req, allowNoHeaderGet = false) {',
  '  const expected = requestOrigin(req);',
  '  const origin = req.headers.origin;',
  "  if (typeof origin === 'string' && origin) return origin === expected;",
  "  const sfs = String(req.headers['sec-fetch-site'] || '').toLowerCase();",
  "  if (sfs === 'same-origin' || sfs === 'none') return true;",
  "  if (sfs === 'cross-site') return false;",
  '  const ref = req.headers.referer;',
  "  if (typeof ref === 'string' && ref) { try { return new URL(ref).origin === expected; } catch { return false; } }",
  "  return allowNoHeaderGet && req.method === 'GET' && !!expected;",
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
  'const VAPID_FILE = path.join(DATA, ".web-push-vapid.json");',
  'let VAPID_KEYS;',
  'try { VAPID_KEYS = JSON.parse(fs.readFileSync(VAPID_FILE, "utf8")); } catch {',
  '  const generated = webpush.generateVAPIDKeys();',
  '  try { fs.writeFileSync(VAPID_FILE, JSON.stringify(generated), { flag: "wx", mode: 0o600 }); VAPID_KEYS = generated; }',
  '  catch { VAPID_KEYS = JSON.parse(fs.readFileSync(VAPID_FILE, "utf8")); }',
  '}',
  "webpush.setVapidDetails('https://documentary-studio-render-server-production.up.railway.app/', VAPID_KEYS.publicKey, VAPID_KEYS.privateKey);",
  'const PUSH_DIR = path.join(DATA, "push");',
  'function pushFileFor(uid) { const ownerKey = crypto.createHash("sha256").update(String(uid)).digest("hex"); return path.join(PUSH_DIR, ownerKey + ".json"); }',
  'async function sendOwnerPush(uid, title, body, jobId) {',
  '  try {',
  '    if (!uid) return; const file = pushFileFor(uid); if (!fs.existsSync(file)) return;',
  '    let subscriptions = []; try { subscriptions = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return; }',
  '    if (!Array.isArray(subscriptions) || !subscriptions.length) return;',
  '    const keep = [];',
  '    for (const subscription of subscriptions) {',
  '      try { await webpush.sendNotification(subscription, JSON.stringify({ title, body, url: "/", tag: "docstudio-render-" + String(jobId || "job") }), { TTL: 86400 }); keep.push(subscription); }',
  '      catch (error) { if (error.statusCode !== 404 && error.statusCode !== 410) keep.push(subscription); }',
  '    }',
  '    fs.mkdirSync(PUSH_DIR, { recursive: true }); const temp = file + ".tmp"; fs.writeFileSync(temp, JSON.stringify(keep)); fs.renameSync(temp, file);',
  '  } catch (error) { console.warn("Push notification delivery failed:", String(error?.message || error).slice(0, 180)); }',
  '}',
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
    "    if ((p === '/' || p === '/index.html' || p === '/studio.html') && (req.method === 'GET' || req.method === 'HEAD')) {",
    "      const appFile = path.join(HERE, 'public', 'index.html');",
    "      if (!fs.existsSync(appFile)) return send(res, 404, 'app not built');",
    "      const headers = { ...corsHeaders(req), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };",
    "      if (!FIREBASE_PROJECT_ID && !verifyBrowserSession(req)) {",
    "        const id = crypto.randomBytes(24).toString('hex');",
    "        const value = id + '.' + sessionSignature(id);",
    "        const secureAttr = requestOrigin(req).startsWith('https://') ? '; Secure' : '';",
    "        headers['Set-Cookie'] = 'docstudio_session=' + encodeURIComponent(value) + '; Path=/; HttpOnly' + secureAttr + '; SameSite=Lax; Max-Age=31536000';",
    "      }",
    "      res.writeHead(200, headers);",
    "      if (req.method === 'HEAD') return res.end();",
    "      return fs.createReadStream(appFile).pipe(res);",
    "    }",
    "    if (p === '/favicon.ico' && (req.method === 'GET' || req.method === 'HEAD')) {",
    "      res.writeHead(204, corsHeaders(req));",
    "      return res.end();",
    "    }",
    ''
  ].join('\n');
  replaceOnce(renderStaticMarker, appRoute + renderStaticMarker, 'static render-page route');
}

// Establish a signed same-origin browser session before the normal API authentication check.
if (!source.includes("p === '/api/session'")) {
  const authCall = '    const identity = await authenticate(req);';
  const sessionRoute = [
    "    if (p === '/api/session' && (req.method === 'GET' || req.method === 'POST')) {",
    "      if (FIREBASE_PROJECT_ID) return send(res, 403, { error: 'Firebase sign-in is required for this server.' });",
    "      if (!isSameOrigin(req, req.method === 'GET')) return send(res, 403, { error: 'Open Documentary Studio from its own website.' });",
    "      if (!verifyBrowserSession(req)) {",
    "        const id = crypto.randomBytes(24).toString('hex');",
    "        const value = id + '.' + sessionSignature(id);",
    "        const secureAttr = requestOrigin(req).startsWith('https://') ? '; Secure' : '';",
    "        res.setHeader('Set-Cookie', 'docstudio_session=' + encodeURIComponent(value) + '; Path=/; HttpOnly' + secureAttr + '; SameSite=Lax; Max-Age=31536000');",
    '      }',
    "      return send(res, 200, { ok: true }, { 'Cache-Control': 'no-store' });",
    '    }',
    ''
  ].join('\n');
  replaceOnce(authCall, sessionRoute + authCall, 'normal API authentication call');
}

const swRoute = [
  "    if (p === '/sw.js' && req.method === 'GET') {",
  "      const swFile = path.join(HERE, 'public', 'sw.js');",
  "      if (!fs.existsSync(swFile)) return send(res, 404, 'not found');",
  "      res.writeHead(200, { ...corsHeaders(req), 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' });",
  "      return fs.createReadStream(swFile).pipe(res);",
  "    }",
  ''
].join('\n');
const renderStaticMarker = "    // static render page (used by headless Chromium on this machine only)\n";
if (!source.includes("p === '/sw.js'")) replaceOnce(renderStaticMarker, swRoute + renderStaticMarker, 'service worker route');
const identityLine = '    if (identity.error) return send(res, 401, { error: identity.error });';
if (!source.includes('Same-origin browser-session CSRF guard')) {
  replaceOnce(
    identityLine,
    identityLine + "\n    // Same-origin browser-session CSRF guard.\n    if (identity.browserSession && ['POST', 'PUT', 'DELETE'].includes(req.method) && !isSameOrigin(req, false)) return send(res, 403, { error: 'Cross-origin request blocked.' });",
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
    '          if (["image/jpeg", "image/png", "image/webp"].includes(storedType.split(";")[0].toLowerCase()) && size > 1500000) {',
    '            const optimized = temp + ".jpg";',
    '            await run({ procs: new Set() }, "ffmpeg", ["-y", "-v", "error", "-i", temp, "-vf", "scale=w=\'min(1920,iw)\':h=\'min(1920,ih)\':force_original_aspect_ratio=decrease", "-q:v", "2", "-frames:v", "1", "-threads", "1", optimized], { onSpawn: (pr) => pr.stdin.end() });',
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
  ].join('\n');
  if (!source.includes(marker)) throw new Error('Asset API insertion marker missing');
  source = source.replace(marker, routes + marker);
}

/* Owner-scoped Web Push subscriptions. */
if (!source.includes("p === '/api/push/subscribe'")) {
  const marker = "    if (p === '/api/render/jobs' && req.method === 'GET') {";
  const routes = [
    "    if (p === '/api/push/public-key' && req.method === 'GET') return send(res, 200, { publicKey: VAPID_KEYS.publicKey }, { 'Cache-Control': 'public, max-age=3600' });",
    "    if (p === '/api/push/subscribe' && req.method === 'POST') {",
    '      const chunks = []; let bytes = 0;',
    '      for await (const chunk of req) { bytes += chunk.length; if (bytes > 65536) return send(res, 413, { error: "Push subscription is too large." }); chunks.push(chunk); }',
    '      let sub; try { sub = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(res, 400, { error: "Invalid push subscription." }); }',
    '      if (!sub || typeof sub.endpoint !== "string" || !sub.keys || typeof sub.keys.p256dh !== "string" || typeof sub.keys.auth !== "string") return send(res, 400, { error: "Invalid push subscription." });',
    '      let endpoint; try { endpoint = new URL(sub.endpoint); } catch { return send(res, 400, { error: "Invalid push endpoint." }); }',
    '      const allowedHost = endpoint.hostname === "fcm.googleapis.com" || endpoint.hostname === "web.push.apple.com" || endpoint.hostname === "push.services.mozilla.com" || endpoint.hostname.endsWith(".push.services.mozilla.com");',
    '      if (endpoint.protocol !== "https:" || !allowedHost) return send(res, 400, { error: "Unsupported push service endpoint." });',
    '      fs.mkdirSync(PUSH_DIR, { recursive: true }); const file = pushFileFor(identity.uid); let list = [];',
    '      try { list = JSON.parse(fs.readFileSync(file, "utf8")); } catch { list = []; }',
    '      if (!Array.isArray(list)) list = []; const next = [...list.filter((item) => item.endpoint !== sub.endpoint), sub].slice(-5);',
    '      const temp = file + ".tmp"; fs.writeFileSync(temp, JSON.stringify(next)); fs.renameSync(temp, file);',
    '      return send(res, 201, { ok: true });',
    '    }',
    "    if (p === '/api/push/unsubscribe' && req.method === 'POST') {",
    '      const chunks = []; let bytes = 0; for await (const chunk of req) { bytes += chunk.length; if (bytes > 8192) return send(res, 413, { error: "Invalid request." }); chunks.push(chunk); }',
    '      let body; try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(res, 400, { error: "Invalid request." }); }',
    '      const file = pushFileFor(identity.uid); let list = []; try { list = JSON.parse(fs.readFileSync(file, "utf8")); } catch { list = []; }',
    '      const next = Array.isArray(list) ? list.filter((item) => item.endpoint !== body.endpoint) : [];',
    '      fs.mkdirSync(PUSH_DIR, { recursive: true }); const temp = file + ".tmp"; fs.writeFileSync(temp, JSON.stringify(next)); fs.renameSync(temp, file);',
    '      return send(res, 200, { ok: true });',
    '    }',
    ''
  ].join('\n');
  if (!source.includes(marker)) throw new Error('Push API insertion marker missing');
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
  ].join('\n');
  if (!source.includes(marker)) throw new Error('Spec file write marker missing for asset linking');
  source = source.replace(marker, linkCode + '\n' + marker);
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

/* Make chunk progress reflect frames FFmpeg actually encoded, not merely frames written to stdin. */
if (!source.includes('function spawnWithFrameProgress(j, args, onFrame)')) {
  const marker = 'async function renderJob(j) {';
  const helper = [
    'function spawnWithFrameProgress(j, args, onFrame) {',
    "  const pr = spawn('ffmpeg', args, { stdio: ['pipe', 'pipe', 'pipe'] });",
    '  j.procs.add(pr);',
    "  let err = ''; let buffer = '';",
    "  pr.stdout.on('data', (chunk) => { buffer += chunk.toString('utf8'); let at; while ((at = buffer.indexOf('\\n')) >= 0) { const line = buffer.slice(0, at).trim(); buffer = buffer.slice(at + 1); const split = line.indexOf('='); if (split < 1) continue; const key = line.slice(0, split); const value = line.slice(split + 1); if (key === 'frame') { const n = Number(value); if (Number.isFinite(n)) onFrame(Math.max(0, n)); } } });",
    "  pr.stderr.on('data', (d) => { err = (err + d).slice(-1500); });",
    "  const finished = new Promise((resolve, reject) => {",
    "    pr.on('error', (e) => { j.procs.delete(pr); reject(e); });",
    "    pr.on('close', (code) => { j.procs.delete(pr); code === 0 ? resolve() : reject(new Error('ffmpeg failed: ' + err.slice(-400))); });",
    '  });',
    '  return { process: pr, finished };',
    '}',
    ''
  ].join('\n');
  if (!source.includes(marker)) throw new Error('renderJob insertion marker missing for frame progress');
  source = source.replace(marker, helper + marker);
}

const chunkOld = [
  '      let ff;',
  "      const finished = run(j, 'ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',",
  "        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-g', String(fps * 2), '-keyint_min', String(fps * 2),",
  "        '-threads', String(Math.max(1, Math.floor(os.cpus().length / W))), '-an', '-movflags', '+faststart', out], { onSpawn: (p) => { ff = p; } });",
  '      await new Promise((r) => setImmediate(r));',
  "      ff.stdin.on('error', () => {});",
  '      for (let f = a; f < b; f++) {',
  "        if (cancelled) throw new Error('cancelled');",
  '        const b64 = await page.evaluate((n) => window.R.frame(n), f);',
  "        const buf = Buffer.from(b64, 'base64');",
  "        if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));",
  '        done[w]++;',
  '        if (done[w] % 20 === 0) update();',
  '      }',
  '      ff.stdin.end();',
  '      await finished;',
  '      await page.close();'
].join('\n');
const chunkNew = [
  '      const encoder = spawnWithFrameProgress(j, [\'-y\', \'-v\', \'error\', \'-f\', \'image2pipe\', \'-framerate\', String(fps), \'-c:v\', \'mjpeg\', \'-i\', \'-\',',
  "        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-g', String(fps * 2), '-keyint_min', String(fps * 2),",
  "        '-threads', String(Math.min(4, Math.max(1, Math.floor(os.cpus().length / W)))), '-an', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', out],",
  '        (frame) => { done[w] = Math.max(done[w], Math.min(b - a, frame)); update(); });',
  '      const ff = encoder.process;',
  '      await new Promise((r) => setImmediate(r));',
  "      ff.stdin.on('error', () => {});",
  '      for (let f = a; f < b; f++) {',
  "        if (cancelled) throw new Error('cancelled');",
  '        const b64 = await page.evaluate((n) => window.R.frame(n), f);',
  "        const buf = Buffer.from(b64, 'base64');",
  "        if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));",
  '      }',
  '      ff.stdin.end();',
  '      await encoder.finished;',
  '      done[w] = b - a; update();',
  '      await page.close();'
].join('\n');
if (source.includes(chunkOld)) source = source.replace(chunkOld, chunkNew);
else if (!source.includes('spawnWithFrameProgress(j, [')) throw new Error('chunk encoder block marker missing');

/* Durable progress and ETA. Frame progress is measured from frames delivered to FFmpeg; final mux progress uses FFmpeg out_time_ms. */
if (!source.includes('function runWithProgress(j, cmd, args, totalMs, onProgress)')) {
  const marker = 'async function renderJob(j) {';
  const helper = [
    'function runWithProgress(j, cmd, args, totalMs, onProgress) {',
    '  return new Promise((resolve, reject) => {',
    "    const pr = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });",
    '    j.procs.add(pr);',
    "    let err = ''; let buffer = '';",
    "    pr.stdout.on('data', (chunk) => { buffer += chunk.toString('utf8'); let at; while ((at = buffer.indexOf('\\n')) >= 0) { const line = buffer.slice(0, at).trim(); buffer = buffer.slice(at + 1); const split = line.indexOf('='); if (split < 1) continue; const key = line.slice(0, split); const value = line.slice(split + 1); if (key === 'out_time_ms') { const n = Number(value); if (Number.isFinite(n)) onProgress(Math.max(0, n / 1000)); } } });",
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

/* Notify the owner after completion, failure, or an interrupted render. */
source = source.replace(
  "setState(j, { state: 'done', progress: 1, etaSeconds: 0, message: 'Video ready', size: fs.statSync(final).size, updatedAt: Date.now() });",
  "setState(j, { state: 'done', progress: 1, etaSeconds: 0, message: 'Video ready', size: fs.statSync(final).size, updatedAt: Date.now() });\n    void sendOwnerPush(j.ownerUid, 'Your video is ready', 'Your documentary export has finished. Open Documentary Studio to download it.', j.id);"
);
source = source.replace(
  ".catch((e) => { if (j.state !== 'cancelled') setState(j, { state: 'failed', etaSeconds: null, message: String(e?.message || e).slice(0, 300), updatedAt: Date.now() }); })",
  ".catch((e) => { if (j.state !== 'cancelled') { setState(j, { state: 'failed', etaSeconds: null, message: String(e?.message || e).slice(0, 300), updatedAt: Date.now() }); void sendOwnerPush(j.ownerUid, 'Your render failed', String(e?.message || e).slice(0, 180), j.id); } })"
);
source = source.replace(
  "    await audioPage.evaluate((b) => window.R.init(b), base);\n    const { samples, rate } = await audioPage.evaluate((b) => window.R.mixAudio(b), base);",
  "    const { samples, rate } = await audioPage.evaluate((b) => window.R.mixAudio(b), base);"
);
source = source.replace(
  "if (j.state === 'rendering') { j.state = 'failed'; j.message = 'The server restarted during rendering. Start this render again.'; }",
  "if (j.state === 'rendering') {\n        if (fs.existsSync(path.join(dir, 'spec.json')) && fs.existsSync(path.join(dir, 'assets'))) {\n          for (const entry of fs.readdirSync(dir)) { if (/^(chunk_\\d+\\.mp4|audio\\.raw|list\\.txt)$/.test(entry)) fs.rmSync(path.join(dir, entry), { force: true }); }\n          j.state = 'queued'; j.progress = 0; j.etaSeconds = null; j.message = 'Server restarted; resuming render in queue';\n        } else {\n          j.state = 'failed'; j.message = 'The server restarted during rendering. Start this render again.'; void sendOwnerPush(j.ownerUid, 'Your render was interrupted', 'The render server restarted. Reopen Documentary Studio and retry.', j.id);\n        }\n      }"
);
source = source.replace(
  "if (j.state === 'failed') saveMeta(restored);",
  "if (j.state === 'failed' || j.state === 'queued') saveMeta(restored);"
);
const publicDir = path.join(path.dirname(file), 'public');
fs.mkdirSync(publicDir, { recursive: true });
const serviceWorker = [
  "self.addEventListener('push', (event) => {",
  '  let data = {}; try { data = event.data ? event.data.json() : {}; } catch {}',
  "  const title = data.title || 'Documentary Studio';",
  "  const options = { body: data.body || 'Your video export is ready.', tag: data.tag || 'docstudio-render', data: { url: data.url || '/' } };",
  '  event.waitUntil(self.registration.showNotification(title, options));',
  '});',
  "self.addEventListener('notificationclick', (event) => {",
  '  event.notification.close(); const target = (event.notification.data && event.notification.data.url) || "/";',
  '  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {',
  '    for (const client of clients) { if ("focus" in client) { client.navigate(target); return client.focus(); } }',
  '    return self.clients.openWindow(target);',
  '  }));',
  '});'
].join('\n');
fs.writeFileSync(path.join(publicDir, 'sw.js'), serviceWorker);

fs.writeFileSync(file, source);
console.log('Patched actual Firebase-compatible render server with same-origin sessions, asset reuse, real ETA and Web Push notifications.');
