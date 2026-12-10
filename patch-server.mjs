import fs from 'node:fs';

const file = process.argv[2] || '/app/render-server.mjs';
let source = fs.readFileSync(file, 'utf8');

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
  "  return crypto.createHmac('sha256', TOKEN || 'documentary-studio-session').update('docstudio-session:' + id).digest('base64url');",
  '}',
  'function verifyBrowserSession(req) {',
  "  const parts = cookieValue(req, 'docstudio_session').split('.');",
  "  if (parts.length !== 2 || !/^[a-f0-9]{48}$/.test(parts[0])) return null;",
  '  const expected = Buffer.from(sessionSignature(parts[0]));',
  '  const supplied = Buffer.from(parts[1]);',
  '  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;',
  "  return { uid: 'browser:' + parts[0] };",
  '}'
].join('\n');

if (!source.includes('function verifyBrowserSession(req)')) {
  const marker = 'const server = http.createServer(async (req, res) => {';
  if (!source.includes(marker)) throw new Error('Render server HTTP handler marker not found.');
  source = source.replace(marker, helpers + '\n\n' + marker);
}

const health = "    if (p === '/api/health') return send(res, 200, { ok: true, render: true, workers: WORKERS, tokenRequired: !!TOKEN });";
const sessionRoute = [
  "    if (p === '/api/session' && req.method === 'GET') {",
  "      if (!isSameOrigin(req)) return send(res, 403, { error: 'Open Documentary Studio from its own website.' });",
  "      if (!verifyBrowserSession(req)) {",
  "        const id = crypto.randomBytes(24).toString('hex');",
  "        const value = id + '.' + sessionSignature(id);",
  "        res.setHeader('Set-Cookie', 'docstudio_session=' + encodeURIComponent(value) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000');",
  '      }',
  "      return send(res, 200, { ok: true }, { 'Cache-Control': 'no-store' });",
  '    }'
].join('\n');
if (!source.includes("p === '/api/session'")) {
  const sessionAnchor = "    if (TOKEN && req.headers['x-token']";
  if (!source.includes(sessionAnchor)) throw new Error('Could not find the render API authentication guard.');
  source = source.replace(sessionAnchor, sessionRoute + '\n' + sessionAnchor);
}

const authBlock = "    if (TOKEN && req.headers['x-token'] !== TOKEN && url.searchParams.get('token') !== TOKEN) {\n      return send(res, 401, { error: 'Wrong or missing token.' });\n    }";
const authReplacement = [
  '    const browserSession = verifyBrowserSession(req);',
  "    const legacyTokenOk = Boolean(TOKEN && (req.headers['x-token'] === TOKEN || url.searchParams.get('token') === TOKEN));",
  "    const identity = browserSession || (legacyTokenOk ? { uid: 'legacy-shared-token' } : null);",
  "    if (!identity) return send(res, 401, { error: 'Browser session missing. Reload Documentary Studio.' });",
  "    if (browserSession && ['POST', 'PUT', 'DELETE'].includes(req.method) && !isSameOrigin(req)) return send(res, 403, { error: 'Cross-origin request blocked.' });"
].join('\n');
if (source.includes(authBlock)) {
  source = source.replace(authBlock, authReplacement);
} else if (!source.includes('const identity = browserSession')) {
  throw new Error('Could not find the renderer token check to replace; refusing a partial auth patch.');
}

const createMarker = "    if (p === '/api/render/jobs' && req.method === 'POST') {";
const historyRoute = [
  "    if (p === '/api/render/jobs' && req.method === 'GET') {",
  '      const list = Array.from(jobs.values())',
  '        .filter((j) => j.ownerId === identity.uid)',
  '        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))',
  '        .map((j) => ({',
  '          id: j.id, title: j.title || "Untitled video", state: j.state, progress: j.progress || 0,',
  '          message: j.message || "", createdAt: j.createdAt || 0, updatedAt: j.updatedAt || 0,',
  '          durationMs: j.durationMs || 0, width: j.width || 0, height: j.height || 0, fps: j.fps || 0,',
  '          size: j.size || 0, downloadable: j.state === "done" && fs.existsSync(path.join(j.dir, "result.mp4"))',
  '        }));',
  '      return send(res, 200, { jobs: list }, { "Cache-Control": "no-store" });',
  '    }'
].join('\n');
if (!source.includes("p === '/api/render/jobs' && req.method === 'GET'")) {
  if (!source.includes(createMarker)) throw new Error('Create render job route marker not found.');
  source = source.replace(createMarker, historyRoute + '\n\n' + createMarker);
}

const createLine = "      const j = { id, dir, state: 'uploading', progress: 0, message: 'Waiting for files', createdAt: Date.now(), updatedAt: Date.now(), bytes: 0, procs: new Set() };";
if (source.includes(createLine)) {
  source = source.replace(createLine, "      const j = { id, dir, ownerId: identity.uid, title: 'Untitled video', durationMs: 0, width: 0, height: 0, fps: 0, state: 'uploading', progress: 0, message: 'Waiting for files', createdAt: Date.now(), updatedAt: Date.now(), bytes: 0, procs: new Set() };");
} else if (!source.includes('ownerId: identity.uid')) {
  throw new Error('Render job creation line not found.');
}

const jobLookup = "    const j = jobOf(m[1]);\n    if (!j) return send(res, 404, { error: 'Unknown job (it may have expired).' });";
if (source.includes(jobLookup)) {
  source = source.replace(jobLookup, jobLookup + "\n    if (j.ownerId !== identity.uid) return send(res, 404, { error: 'Unknown job.' });");
} else if (!source.includes("j.ownerId !== identity.uid")) {
  throw new Error('Render job lookup marker not found.');
}

const statusLine = "      return send(res, 200, { id: j.id, state: j.state, progress: j.progress, message: j.message, size: j.size || 0, queue: queue.indexOf(j.id) + 1 });";
source = source.replace(statusLine, "      return send(res, 200, { id: j.id, title: j.title || 'Untitled video', state: j.state, progress: j.progress, message: j.message, size: j.size || 0, createdAt: j.createdAt || 0, durationMs: j.durationMs || 0, width: j.width || 0, height: j.height || 0, fps: j.fps || 0, queue: queue.indexOf(j.id) + 1 });");

const retryRoute = [
  "    if (sub === 'retry' && req.method === 'POST') {",
  "      if (j.state !== 'failed') return send(res, 409, { error: 'Only failed renders can be retried.' });",
  "      if (!fs.existsSync(path.join(j.dir, 'spec.json')) || !fs.existsSync(path.join(j.dir, 'assets'))) return send(res, 409, { error: 'The saved render inputs are incomplete; start a new render.' });",
  "      fs.rmSync(path.join(j.dir, 'result.mp4'), { force: true });",
  "      setState(j, { state: 'queued', progress: 0, message: 'Retry queued using the saved render inputs', updatedAt: Date.now() });",
  "      if (!queue.includes(j.id)) queue.push(j.id);",
  '      pump();',
  "      return send(res, 200, { ok: true, id: j.id, state: 'queued' });",
  '    }'
].join('\n');
if (!source.includes("sub === 'retry'")) {
  const subMarker = "    const sub = m[2] || '';";
  if (!source.includes(subMarker)) throw new Error('Render job sub-route marker not found.');
  source = source.replace(subMarker, subMarker + '\n\n' + retryRoute);
}

const specWrite = "      fs.writeFileSync(path.join(j.dir, 'spec.json'), JSON.stringify(spec));\n      return send(res, 200, { ok: true });";
const specWritePatched = [
  "      fs.writeFileSync(path.join(j.dir, 'spec.json'), JSON.stringify(spec));",
  "      setState(j, {",
  "        title: String(spec.projectTitle || spec.title || j.title || 'Untitled video').slice(0, 160),",
  "        durationMs: Number(spec.masterClockMs || 0), width: Number(spec.width || 0),",
  "        height: Number(spec.height || 0), fps: Number(spec.fps || 0), updatedAt: Date.now()",
  "      });",
  "      return send(res, 200, { ok: true });"
].join('\n');
if (source.includes(specWrite)) {
  source = source.replace(specWrite, specWritePatched);
} else if (!source.includes('projectTitle || spec.title')) {
  throw new Error('Render spec persistence marker not found.');
}

const loadStart = source.indexOf('function loadExisting() {');
const saveStart = source.indexOf('const saveMeta =', loadStart);
if (loadStart < 0 || saveStart < 0) throw new Error('Could not locate persistent job loader.');
const loadReplacement = [
  'function loadExisting() {',
  '  for (const id of fs.readdirSync(DATA)) {',
  '    const dir = path.join(DATA, id);',
  "    if (!fs.statSync(dir).isDirectory()) continue;",
  "    const meta = path.join(dir, 'job.json');",
  '    if (!fs.existsSync(meta)) continue;',
  '    try {',
  "      const j = JSON.parse(fs.readFileSync(meta, 'utf8'));",
  "      if (j.state === 'rendering' || j.state === 'queued') {",
  "        j.state = 'queued';",
  "        j.message = 'Resuming render after server restart';",
  '        j.updatedAt = Date.now();',
  '      }',
  '      const loaded = { ...j, dir, procs: new Set() };',
  '      jobs.set(id, loaded);',
  "      if (loaded.state === 'queued' && fs.existsSync(path.join(dir, 'spec.json')) && fs.existsSync(path.join(dir, 'assets'))) queue.push(id);",
  '      saveMeta(loaded);',
  '    } catch (e) { console.error("Could not restore render job " + id + ":", e?.message || e); }',
  '  }',
  '}',
  ''
].join('\n');
source = source.slice(0, loadStart) + loadReplacement + source.slice(saveStart);

const retentionStart = source.indexOf('setInterval(() => {\n  const now = Date.now();');
if (retentionStart >= 0) {
  const retentionEnd = source.indexOf('// ---------- HTTP ----------', retentionStart);
  if (retentionEnd < 0) throw new Error('Could not locate render cleanup block end.');
  source = source.slice(0, retentionStart) + '// Render jobs and completed MP4s are retained until the owner explicitly deletes them.\n\n' + source.slice(retentionEnd);
}

const loadCall = 'loadExisting();\nserver.listen(';
if (source.includes(loadCall)) {
  source = source.replace(loadCall, 'loadExisting();\npump();\nserver.listen(');
} else if (!source.includes('loadExisting();\npump();')) {
  throw new Error('Could not locate server startup block.');
}

fs.writeFileSync(file, source);
console.log('Patched browser-session authentication, private render history, retry, restart recovery and no automatic render deletion.');
