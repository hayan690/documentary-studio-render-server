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
  'function sessionSignature(id) {',
  "  return crypto.createHmac('sha256', TOKEN || 'documentary-studio-session-secret').update('docstudio-session:' + id).digest('base64url');",
  '}',
  'function verifyBrowserSession(req) {',
  "  const parts = cookieValue(req, 'docstudio_session').split('.');",
  "  if (parts.length !== 2 || !/^[a-f0-9]{48}$/.test(parts[0])) return null;",
  '  const expected = Buffer.from(sessionSignature(parts[0]));',
  '  const supplied = Buffer.from(parts[1]);',
  '  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;',
  "  return { uid: 'browser:' + parts[0], browserSession: true };",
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

// Repeat uploads (a retried or parallel asset PUT) must not fail the whole render.
replaceOnce(
  "      if (fs.existsSync(f)) return send(res, 409, { error: 'This asset name was already uploaded for this job.' });",
  "      if (fs.existsSync(f)) {\n        if (String(fs.statSync(f).size) === String(req.headers['content-length'])) { req.resume(); return send(res, 200, { ok: true, existing: true }); }\n        fs.rmSync(f, { force: true });\n      }",
  'duplicate asset upload'
);

// Free disk space: finished or cancelled renders keep only their MP4/record; abandoned uploads (never started, over 1 hour old) are cleared and marked failed.
replaceOnce(
  "      if (j.state === 'rendering') { j.state = 'failed'; j.message = 'The server restarted during rendering. Start this render again.'; }",
  "      if (j.state === 'rendering') { j.state = 'failed'; j.message = 'The server restarted during rendering. Start this render again.'; }\n      if (j.state === 'done' || j.state === 'cancelled') fs.rmSync(path.join(dir, 'assets'), { recursive: true, force: true });\n      if (j.state === 'uploading' && Date.now() - Number(j.createdAt || 0) > 60 * 60 * 1000) { fs.rmSync(path.join(dir, 'assets'), { recursive: true, force: true }); j.state = 'failed'; j.message = 'The upload was not finished and was cleared to free server space. Start a new render.'; }",
  'startup cleanup of stale uploads'
);

// Disk sweeper: frees render inputs that are no longer needed, so the volume cannot fill up.
source += `
(function sweepRenderInputs() {
  const DAY = 24 * 3600e3;
  const run = () => {
    try {
      const now = Date.now();
      for (const id of fs.readdirSync(DATA)) {
        const dir = path.join(DATA, id);
        const assets = path.join(dir, 'assets');
        if (!fs.existsSync(assets)) continue;
        let meta = {};
        try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'job.json'), 'utf8')); } catch (e) {}
        const age = now - Number(meta.updatedAt || meta.createdAt || 0);
        const stale = meta.state === 'done'
          || (meta.state === 'failed' && age > DAY)
          || (meta.state === 'uploading' && age > 30 * 60e3);
        if (stale) fs.rmSync(assets, { recursive: true, force: true });
      }
    } catch (e) { console.error('Input sweep failed:', e && e.message); }
  };
  run();
  setInterval(run, 10 * 60e3).unref();
})();
`;

// Installable app: web manifest, icons and a minimal service worker so Chrome offers "Install app".
{
  const ICON192 = "iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAIAAADdvvtQAAAB00lEQVR42u3SsQkAIAwAwfRi4Q7uX7ig2SCFlYGDn+C5uGdLz4UFAkgACSABJAEkgASQAJIAEkACSABJAAkgASSAJIAEkAASQAJIAkgACSABJAEkgASQAJIAEkACSABJAAkgASSABJAEkAASQAJIAkgACSABJLUCNOZSEUAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQSQAAIIIIAAAggggAQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQAABJIAAAggggAACCCABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAFECEEAAAQQQQAABJIAAAggggAACCCABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAkggAACCCCAAAJIAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEACCCCAAAIIIIAAEkAAAQQQQAABBBBAAAEEEEAA/QlIvQJIAAkgASSAJIAEkAASQBJAAkgACSAJIAEkgASQBJAAEkACSABJAAkgASSAJIAEkAASQBJAAkgACSAJIAEkgASQAJIAEkACSABJAAkgASSApLIEc+Gr5o6qeBoAAAAASUVORK5CYII=";
  const ICON512 = "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAIAAAB7GkOtAAAIL0lEQVR42u3VoREAIAwEwfgMgh7oX6RB0gACn53ZCl78xa0DwEBhAgABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAABsAKAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACACAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACACAAFgBQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAHnJtGMsDCIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgADgAhAABEAAQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEQABMIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgAAuAEBEAAQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEAAEQABAAAUAAQAAEAAEAARAABAAEQAAQABAAAUAAQAAEAAEAARAABAAEQAAQABAAAUAAQAAEAAEAARAABAAEQAAEwAsgAAiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACIAAWEEAQAAEAAEAARAABAAEQAAQABAAAUAAQAAEAAEAARAABAAEQAAQABAAAUAAQAAEAAEAARAABAAEQAAQAATACQiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAACIAXQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEAAEQABAAAbCCAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAAIAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAAAgACgAAIAAgAAiAAIAAIgACAACAAAgACgAAIAAgAAiAAIAAIgACAACAAAgACgAAIAAgAAiAAIAAIgACAAAgAAgACIAAIAAiAACAAIAACgACAAAgAAgACIAAIAAiAACAAIAACgACAAAgAAgACIAAIAAiAACAAIAACgAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAKAACAAAgACgAAIAAgAAiAAIAAIgACAACAAAgACgAAIAAgAAiAAIAAIgACAACAAAgACgAAIAAgAAiAAIAAIgACAAAgAAgACIAAIAAiAACAAIAACgACAAAgAAgACIAAIAAiAACAAIAACgACAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAACIAJAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAAATACgACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAAfGvbd1TZ2CWBEAAAAABJRU5ErkJggg==";
  const headTags = '<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#0b0d11"><link rel="apple-touch-icon" href="/app-icon-192.png"><script>if("serviceWorker" in navigator){navigator.serviceWorker.register("/sw.js").catch(function(){});}</script>';
  const installRoutes = [
    "    if (p === '/manifest.webmanifest' && req.method === 'GET') {",
    "      res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-store' });",
    "      return res.end(JSON.stringify({ name: 'Documentary Studio', short_name: 'DocStudio', start_url: '/', scope: '/', display: 'standalone', background_color: '#0b0d11', theme_color: '#0b0d11', icons: [{ src: '/app-icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/app-icon-512.png', sizes: '512x512', type: 'image/png' }] }));",
    "    }",
    "    if (p === '/app-icon-192.png' && req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }); return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAIAAADdvvtQAAAB00lEQVR42u3SsQkAIAwAwfRi4Q7uX7ig2SCFlYGDn+C5uGdLz4UFAkgACSABJAEkgASQAJIAEkACSABJAAkgASSAJIAEkAASQAJIAkgACSABJAEkgASQAJIAEkACSABJAAkgASSABJAEkAASQAJIAkgACSABJLUCNOZSEUAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQSQAAIIIIAAAggggAQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQAABJIAAAggggAACCCABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAFECEEAAAQQQQAABJIAAAggggAACCCABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAkggAACCCCAAAJIAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEACCCCAAAIIIIAAEkAAAQQQQAABBBBAAAEEEEAA/QlIvQJIAAkgASSAJIAEkAASQBJAAkgACSAJIAEkgASQBJAAEkACSABJAAkgASSAJIAEkAASQBJAAkgACSAJIAEkgASQAJIAEkACSABJAAkgASSApLIEc+Gr5o6qeBoAAAAASUVORK5CYII=', 'base64')); }",
    "    if (p === '/app-icon-512.png' && req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }); return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAIAAAB7GkOtAAAIL0lEQVR42u3VoREAIAwEwfgMgh7oX6RB0gACn53ZCl78xa0DwEBhAgABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAABsAKAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACACAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACACAAFgBQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAHnJtGMsDCIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgADgAhAABEAAQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEQABMIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgAAuAEBEAAQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEAAEQABAAAUAAQAAEAAEAARAABAAEQAAQABAAAUAAQAAEAAEAARAABAAEQAAQABAAAUAAQAAEAAEAARAABAAEQAAEwAsgAAiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACIAAWEEAQAAEAAEAARAABAAEQAAQABAAAUAAQAAEAAEAARAABAAEQAAQABAAAUAAQAAEAAEAARAABAAEQAAQAATACQiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAACIAXQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEAAEQABAABEAAQAAQAAEAAUAABAAEAAEQABAAAbCCAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAAIAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAAAgACgAAIAAgAAiAAIAAIgACAACAAAgACgAAIAAgAAiAAIAAIgACAACAAAgACgAAIAAgAAiAAIAAIgACAAAgAAgACIAAIAAiAACAAIAACgACAAAgAAgACIAAIAAiAACAAIAACgACAAAgAAgACIAAIAAiAACAAIAACgAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAiAAIAAIAACAAKAAAgACAACIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAAIAAgAAKAAIAACAACAAIgAAgACIAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAoAACAAIAAIgACAACIAAgAAgAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAIAAiAACAAIgAAgACAAAoAAgAAIAAKAACAAAgACgAAIAAgAAiAAIAAIgACAACAAAgACgAAIAAgAAiAAIAAIgACAACAAAgACgAAIAAgAAiAAIAAIgACAAAgAAgACIAAIAAiAACAAIAACgACAAAgAAgACIAAIAAiAACAAIAACgACAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAACIAJAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAAATACgACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAAfGvbd1TZ2CWBEAAAAABJRU5ErkJggg==', 'base64')); }",
    "    if (p === '/sw.js' && req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }); return res.end(\"self.addEventListener('fetch', function () {});\"); }",
    ''
  ].join('\n');
  const renderMarker = "    // static render page (used by headless Chromium on this machine only)\n";
  if (!source.includes("installRoutes") && !source.includes("/manifest.webmanifest")) {
    replaceOnce(renderMarker, installRoutes + renderMarker, 'install routes');
  }
  const pipeLine = "      return fs.createReadStream(appFile).pipe(res);";
  if (source.includes(pipeLine)) {
    replaceOnce(pipeLine, "      return res.end(fs.readFileSync(appFile, 'utf8').replace('<title>', " + JSON.stringify(headTags) + " + '<title>'));", 'inject install tags');
  }
}

fs.writeFileSync(file, source);
console.log('Patched actual Firebase-compatible render server with same-origin sessions, owner-scoped history, retry and non-expiring records.');
