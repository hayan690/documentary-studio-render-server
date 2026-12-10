import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('App source directory is required.');

const cloudPath = path.join(root, 'src/lib/cloudRender.ts');
let cloud = fs.readFileSync(cloudPath, 'utf8');
cloud = cloud.replace("return { url: String(v.url || ''), token: String(v.token || '') };", "return { url: window.location.origin, token: '' };");
cloud = cloud.replace("return { url: '', token: '' };", "return { url: typeof window !== 'undefined' ? window.location.origin : '', token: '' };");
cloud = cloud.replace("localStorage.setItem(CFG_KEY, JSON.stringify(cfg));", "localStorage.setItem(CFG_KEY, JSON.stringify({ url: window.location.origin, token: '' }));");
cloud = cloud.replace("const base = (cfg: CloudCfg) => cfg.url.trim().replace(/\\/+$/, '');", "const base = (cfg: CloudCfg) => (typeof window !== 'undefined' ? window.location.origin : cfg.url.trim()).replace(/\\/+$/, '');\nlet sessionReady: Promise<void> | null = null;\nasync function ensureCloudSession(cfg: CloudCfg): Promise<void> {\n  if (!sessionReady) sessionReady = fetch(`${base(cfg)}/api/session`, { credentials: 'same-origin', cache: 'no-store' }).then(async r => { if (!r.ok) throw new Error(`Server session failed (${r.status}).`); }).catch(e => { sessionReady = null; throw e; });\n  return sessionReady;\n}");
cloud = cloud.replace("export async function cloudHealth(cfg: CloudCfg): Promise<string> {\n  const r = await fetch(`${base(cfg)}/api/health`);", "export async function cloudHealth(cfg: CloudCfg): Promise<string> {\n  await ensureCloudSession(cfg);\n  const r = await fetch(`${base(cfg)}/api/health`, { credentials: 'same-origin' });");
cloud = cloud.replace("const t = await fetch(`${base(cfg)}/api/render/jobs/0000000000000000`, { headers: hdr(cfg) });", "const t = await fetch(`${base(cfg)}/api/render/jobs/0000000000000000`, { headers: hdr(cfg), credentials: 'same-origin' });");
cloud = cloud.replace("export async function getCloudJob(cfg: CloudCfg, id: string): Promise<CloudState> {\n  const r = await fetch(`${base(cfg)}/api/render/jobs/${id}`, { headers: hdr(cfg) });", "export async function getCloudJob(cfg: CloudCfg, id: string): Promise<CloudState> {\n  await ensureCloudSession(cfg);\n  const r = await fetch(`${base(cfg)}/api/render/jobs/${id}`, { headers: hdr(cfg), credentials: 'same-origin' });");
cloud = cloud.replace("export async function cancelCloudJob(cfg: CloudCfg, id: string): Promise<void> {\n  await fetch(`${base(cfg)}/api/render/jobs/${id}`, { method: 'DELETE', headers: hdr(cfg) }).catch(() => {});", "export async function cancelCloudJob(cfg: CloudCfg, id: string): Promise<void> {\n  await ensureCloudSession(cfg);\n  await fetch(`${base(cfg)}/api/render/jobs/${id}`, { method: 'DELETE', headers: hdr(cfg), credentials: 'same-origin' }).catch(() => {});");
cloud = cloud.replace("  const r = await fetch(`${base(cfg)}/api/render/jobs`, { method: 'POST', headers: hdr(cfg), signal });", "  await ensureCloudSession(cfg);\n  const r = await fetch(`${base(cfg)}/api/render/jobs`, { method: 'POST', headers: hdr(cfg), credentials: 'same-origin', signal });");
cloud = cloud.replace("x.open('PUT', `${base(cfg)}${path}`);", "x.open('PUT', `${base(cfg)}${path}`);\n    x.withCredentials = true;");
cloud = cloud.replace("The password (token) is wrong.", "The server session expired. Reload Documentary Studio and try again.");
cloud = cloud.replace("The server password (token) is wrong.", "The server session expired. Reload Documentary Studio and try again.");
fs.writeFileSync(cloudPath, cloud);

const appPath = path.join(root, 'src/App.tsx');
let app = fs.readFileSync(appPath, 'utf8');
app = app.replace("    if (!cloudCfg.url.trim()) {\n      say('Enter your render server address first.', true);\n      return;\n    }", "    // Hosted Documentary Studio always uses its own same-origin render server.\n    if (!cloudCfg.url.trim()) handleCloudCfg({ url: window.location.origin, token: '' });");
const downloadPattern = /  const handleCloudDownload = \(\) => \{[\s\S]*?\n  \};\n  const handleCloudForget/;
if (downloadPattern.test(app)) app = app.replace(downloadPattern, `  const handleCloudDownload = async () => {\n    if (!cloud.jobId) return;\n    try {\n      const response = await fetch(cloudResultUrl({ ...cloudCfg, url: window.location.origin, token: '' }, cloud.jobId), { credentials: 'same-origin' });\n      if (!response.ok) throw new Error('Download failed (' + response.status + ').');\n      downloadBlob('documentary-' + cloud.jobId.slice(0, 6) + '.mp4', await response.blob());\n      say('Video downloaded.');\n    } catch (error) { say(error instanceof Error ? error.message : 'Download failed.', true); }\n  };\n  const handleCloudForget`);
const imageWorkerStart = "    const bgWorker = async () => {\n      while (cur < todo.length) {";
const imageWorkerEnd = "    await Promise.all([bgWorker(), bgWorker(), bgWorker(), bgWorker()]);";
if (!app.includes(imageWorkerStart) || !app.includes(imageWorkerEnd)) {
  throw new Error('Could not find the image preview worker block; refusing an unsafe partial patch.');
}
app = app.replace(imageWorkerStart, "    const bgWorker = async () => {\n      while (cur < todo.length && !cancelLoadRef.current) {");
app = app.replace("if (finished % 100 === 0 || finished === todo.length) flush();", "if (finished % 20 === 0 || finished === todo.length || cancelLoadRef.current) flush();");
app = app.replace("if (finished % 25 === 0 || finished === todo.length) {", "if (finished % 5 === 0 || finished === todo.length) {");
app = app.replace(imageWorkerEnd, "    // Decode fewer images at once on phones to prevent Android memory/CPU spikes with 600+ files.\n    const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);\n    const previewWorkers = isPhone ? 1 : 2;\n    await Promise.all(Array.from({ length: previewWorkers }, () => bgWorker()));");
const exportMarker = "  const startMp4Export = async () => {\n    if (playing || exporting) return;";
if (!app.includes(exportMarker)) throw new Error('Could not find main MP4 export handler.');
// Keep the main Export button on the original manual/local MP4 export path. Cloud rendering remains available separately.
fs.writeFileSync(appPath, app);

const mobilePath = path.join(root, 'src/components/MobileStudioView.tsx');
let mobile = fs.readFileSync(mobilePath, 'utf8');
const fields = /                <input\s+value=\{p\.cloudCfg\.url\}[\s\S]*?                <button\s+type="button"\s+disabled=\{!hasContent\}/;
if (!fields.test(mobile)) throw new Error('Could not find server address/token fields.');
mobile = mobile.replace(fields, "                <div className=\"mt-3 text-xs text-[#8d98a8]\">Server address and authentication are configured automatically.</div>\n                <button type=\"button\" disabled={!hasContent}");
mobile = mobile.replace('Uploads your project to your render server. You can close the app and come back to download. Same animations as the app.', 'Uploads your project to the background render server. Keep this screen open until upload finishes; rendering then continues on the server.');
fs.writeFileSync(mobilePath, mobile);

console.log('Patched automatic same-origin server export; removed manual URL/token fields.');
