import fs from 'node:fs';
const file = process.argv[2] || '/app/render-server.mjs';
let source = fs.readFileSync(file, 'utf8');

function requestOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return host ? proto + '://' + host : '';
}
function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin) return origin === requestOrigin(req);
  return req.headers['sec-fetch-site'] === 'same-origin';
}
function cookieValue(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const item = part.trim(); const at = item.indexOf('=');
    if (at > 0 && item.slice(0, at) === name) return decodeURIComponent(item.slice(at + 1));
  }
  return '';
}
function sessionSignature(id) {
  return crypto.createHmac('sha256', TOKEN).update('docstudio-session:' + id).digest('base64url');
}
function verifyBrowserSession(req) {
  if (!TOKEN) return null;
  const parts = cookieValue(req, 'docstudio_session').split('.');
  if (parts.length !== 2 || !/^[a-f0-9]{48}$/.test(parts[0])) return null;
  const expected = Buffer.from(sessionSignature(parts[0]));
  const supplied = Buffer.from(parts[1]);
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;
  return { uid: 'browser:' + parts[0] };
}

if (!source.includes('function verifyBrowserSession')) {
  source = source.replace('async function authenticate(req) {', `${requestOrigin.toString()}\n${isSameOrigin.toString()}\n${cookieValue.toString()}\n${sessionSignature.toString()}\n${verifyBrowserSession.toString()}\nasync function authenticate(req) {\n  const browserSession = verifyBrowserSession(req);\n  if (browserSession) return browserSession;`);
}
source = source.replace(
  "const allow = ALLOWED_ORIGINS.includes('*') ? '*' : (ALLOWED_ORIGINS.includes(origin) ? origin : 'null');",
  "const allow = origin && origin === requestOrigin(req) ? origin : 'null';"
);
source = source.replace("'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Token',", "'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Token',\n  'Access-Control-Allow-Credentials': 'true',");

const marker = "    const p = url.pathname;\n";
const appRoute = `    if (p === '/' || p === '/index.html' || p === '/studio.html') {
      const appFile = path.join(HERE, 'public', 'index.html');
      if (!fs.existsSync(appFile)) return send(res, 404, 'app not built');
      res.writeHead(200, { ...corsHeaders(req), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return fs.createReadStream(appFile).pipe(res);
    }
`;
if (!source.includes("p === '/' || p === '/index.html'")) source = source.replace(marker, marker + appRoute);

const sessionRoute = `    if (p === '/api/session' && req.method === 'GET') {
      if (!isSameOrigin(req)) return send(res, 403, { error: 'Open Documentary Studio from its own website.' });
      if (!verifyBrowserSession(req)) {
        const id = crypto.randomBytes(24).toString('hex');
        const value = id + '.' + sessionSignature(id);
        res.setHeader('Set-Cookie', 'docstudio_session=' + encodeURIComponent(value) + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000');
      }
      return send(res, 200, { ok: true }, { 'Cache-Control': 'no-store' });
    }
`;
if (!source.includes("p === '/api/session'")) source = source.replace(marker, marker + sessionRoute);

const authMarker = '    const identity = await authenticate(req);\n';
if (!source.includes('Same-origin mutation check')) source = source.replace(authMarker, "    // Same-origin mutation check prevents third-party websites using a browser session.\n    if (['POST', 'PUT', 'DELETE'].includes(req.method) && !isSameOrigin(req)) return send(res, 403, { error: 'Cross-origin request blocked.' });\n" + authMarker);

if (!source.includes('const jobStarts = new Map();')) {
  source = source.replace('let activeWorkers = 0;\n', 'let activeWorkers = 0;\nconst jobStarts = new Map();\n');
  source = source.replace("    if (p === '/api/render/jobs' && req.method === 'POST') {\n      const id = crypto.randomBytes(8).toString('hex');", "    if (p === '/api/render/jobs' && req.method === 'POST') {\n      const now = Date.now();\n      const recent = (jobStarts.get(identity.uid) || []).filter(t => now - t < 3600000);\n      if (recent.length >= 4) return send(res, 429, { error: 'Render limit reached. Try again in an hour.' });\n      recent.push(now); jobStarts.set(identity.uid, recent);\n      const id = crypto.randomBytes(8).toString('hex');");
}
fs.writeFileSync(file, source);
console.log('Patched same-origin sessions, CSRF checks, render limit and hosted app root.');
