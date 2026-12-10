import fs from 'node:fs';

const file = process.argv[2] || '/app/render-server.mjs';
let source = fs.readFileSync(file, 'utf8');
const marker = "    const p = url.pathname;\n";
if (!source.includes(marker)) throw new Error('Render server route insertion point was not found.');
if (source.includes("p === '/' || p === '/index.html'")) {
  console.log('App route already exists.');
} else {
  const route = `    if (p === '/' || p === '/index.html' || p === '/studio.html') {
      const appFile = path.join(HERE, 'public', 'index.html');
      if (!fs.existsSync(appFile)) return send(res, 404, 'app not built');
      res.writeHead(200, { ...corsHeaders(req), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return fs.createReadStream(appFile).pipe(res);
    }
`;
  source = source.replace(marker, marker + route);
  fs.writeFileSync(file, source);
  console.log('Added app entry route to render server.');
}
