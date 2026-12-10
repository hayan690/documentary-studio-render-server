import { build, transform } from '/opt/npm-tools/node_modules/esbuild/lib/main.js';
import { compile } from '/opt/npm-tools/node_modules/tailwindcss/dist/lib.mjs';
import fs from 'fs'; import path from 'path';
const TW = '/opt/npm-tools/node_modules/tailwindcss';
const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)]);
const src = files('src').filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n') + fs.readFileSync('index.html', 'utf8');
const cands = new Set(); for (const t of src.split(/[\s"'`]+/)) { cands.add(t); for (const s of t.split(/[{}()<>,;=]+/)) if (s) cands.add(s); }
const css = fs.readFileSync('src/index.css', 'utf8');
const compiler = await compile(css, { base: TW, loadStylesheet: async (id, base) => { const p = id === 'tailwindcss' ? path.join(TW, 'index.css') : id.startsWith('tailwindcss/') ? path.join(TW, id.slice(12) + (id.endsWith('.css') ? '' : '.css')) : path.resolve(base, id); return { path: p, base: path.dirname(p), content: fs.readFileSync(p, 'utf8') }; } });
const styles = (await transform(compiler.build([...cands]), { loader: 'css', minify: true })).code;
const js = await build({ entryPoints: ['src/main.tsx'], bundle: true, write: false, minify: true, format: 'iife', target: 'es2022', jsx: 'automatic', charset: 'ascii',
  nodePaths: ['/opt/npm-tools/node_modules'], alias: { 'lucide-react': './shim/lucide.tsx', 'mp4-muxer': './shim/mp4-muxer.ts' }, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error' });
const code = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = `<title>AI Documentary Studio</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400..700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap">
<style>${styles}</style>
<div id="root"></div>
<script>document.documentElement.classList.add('dark');document.body.className='bg-[#0d0f13] text-[#edf0f5] antialiased';</script>
<script>${code}</script>
`;
fs.writeFileSync('studio.html', html);
console.log('studio.html', (html.length / 1048576).toFixed(2), 'MB, css', (styles.length / 1024).toFixed(0), 'KB');

// Server render page (headless Chromium on the render server)
const sr = await build({ entryPoints: ['src/serverRender.ts'], bundle: true, write: false, minify: true, format: 'iife', target: 'es2022', charset: 'ascii',
  nodePaths: ['/opt/npm-tools/node_modules'], alias: { 'lucide-react': './shim/lucide.tsx', 'mp4-muxer': './shim/mp4-muxer.ts' }, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error' });
fs.mkdirSync('server/public', { recursive: true });
fs.writeFileSync('server/public/render.js', sr.outputFiles[0].text);
fs.writeFileSync('server/public/render.html', '<!doctype html><meta charset="utf-8"><title>render</title><script src="render.js"></script>');
console.log('server/public/render.js', (sr.outputFiles[0].text.length / 1024).toFixed(0), 'KB');
