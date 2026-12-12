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
// Primary Export stays local on the phone (server render is its own button).
app = app.replace('const hydrated = await hydrateProjectPayload(payload);', 'const hydrated = await hydrateProjectPayload(payload, (m) => say(m));');
fs.writeFileSync(appPath, app);

const mobilePath = path.join(root, 'src/components/MobileStudioView.tsx');
let mobile = fs.readFileSync(mobilePath, 'utf8');
const fields = /                <input\s+value=\{p\.cloudCfg\.url\}[\s\S]*?                <button\s+type="button"\s+disabled=\{!hasContent\}/;
if (!fields.test(mobile)) throw new Error('Could not find server address/token fields.');
mobile = mobile.replace(fields, "                <div className=\"mt-3 text-xs text-[#8d98a8]\">Server address and authentication are configured automatically.</div>\n                <button type=\"button\" disabled={!hasContent}");
mobile = mobile.replace('Uploads your project to your render server. You can close the app and come back to download. Same animations as the app.', 'Uploads your project to the background render server. Keep this screen open until upload finishes; rendering then continues on the server.');
fs.writeFileSync(mobilePath, mobile);

console.log('Patched automatic same-origin server export; removed manual URL/token fields.');


// ---------- Cloud Render History and saved-project restore performance ----------
const cloudPath2 = path.join(root, 'src/lib/cloudRender.ts');
let cloud2 = fs.readFileSync(cloudPath2, 'utf8');

if (!cloud2.includes('export interface CloudJobSummary')) {
  const marker = 'export const CLOUD_IDLE: CloudState = {';
  const addition = [
    'export interface CloudJobSummary {',
    '  id: string; title: string; state: CloudPhase; progress: number; message: string;',
    '  createdAt: number; updatedAt: number; durationMs: number; width: number; height: number;',
    '  fps: number; size: number; downloadable: boolean;',
    '}',
    ''
  ].join('\n');
  if (!cloud2.includes(marker)) throw new Error('Cloud state marker missing.');
  cloud2 = cloud2.replace(marker, addition + marker);
}

if (!cloud2.includes('export async function getCloudJobs')) {
  const marker = "const hdr = (cfg: CloudCfg): Record<string, string> => (cfg.token ? { 'X-Token': cfg.token } : {});";
  const addition = [
    '',
    'export async function getCloudJobs(cfg: CloudCfg): Promise<CloudJobSummary[]> {',
    '  await ensureCloudSession(cfg);',
    "  const r = await fetch(base(cfg) + '/api/render/jobs', { credentials: 'same-origin', cache: 'no-store', headers: hdr(cfg) });",
    "  if (!r.ok) throw new Error('Could not load render history (' + r.status + ').');",
    '  const d = await r.json();',
    '  return Array.isArray(d.jobs) ? d.jobs : [];',
    '}',
    '',
    'export async function deleteCloudJob(cfg: CloudCfg, id: string): Promise<void> {',
    '  await ensureCloudSession(cfg);',
    "  const r = await fetch(base(cfg) + '/api/render/jobs/' + encodeURIComponent(id), { method: 'DELETE', credentials: 'same-origin', headers: hdr(cfg) });",
    "  if (!r.ok) throw new Error('Could not delete render (' + r.status + ').');",
    '}',
    '',
    'export async function retryCloudJob(cfg: CloudCfg, id: string): Promise<void> {',
    '  await ensureCloudSession(cfg);',
    "  const r = await fetch(base(cfg) + '/api/render/jobs/' + encodeURIComponent(id) + '/retry', { method: 'POST', credentials: 'same-origin', headers: hdr(cfg) });",
    "  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || ('Retry failed (' + r.status + ').')); }",
    '}',
    ''
  ].join('\n');
  if (!cloud2.includes(marker)) throw new Error('Cloud request helper marker missing.');
  cloud2 = cloud2.replace(marker, marker + '\n' + addition);
}

// Use same-origin cookie authentication. Keep downloads as direct navigations so a long MP4 is not buffered in phone memory.
cloud2 = cloud2.replace(
  /export const cloudResultUrl = \(cfg: CloudCfg, id: string\) =>[\s\S]*?;\n/,
  "export const cloudResultUrl = (cfg: CloudCfg, id: string) => base(cfg) + '/api/render/jobs/' + encodeURIComponent(id) + '/result';\n"
);
fs.writeFileSync(cloudPath2, cloud2);

// App history state, polling refresh, and actions.
const appPath2 = path.join(root, 'src/App.tsx');
let app2 = fs.readFileSync(appPath2, 'utf8');

if (!app2.includes('  getCloudJobs,')) {
  app2 = app2.replace('  getCloudJob,\n', '  getCloudJob,\n  getCloudJobs,\n  deleteCloudJob,\n  retryCloudJob,\n');
}
if (!app2.includes('  type CloudJobSummary,')) {
  app2 = app2.replace('  type CloudState,\n', '  type CloudState,\n  type CloudJobSummary,\n');
}

if (!app2.includes('const [cloudHistory, setCloudHistory]')) {
  const marker = "  const [cloudTestMsg, setCloudTestMsg] = useState('');";
  const addition = [
    marker,
    '  const [cloudHistory, setCloudHistory] = useState<CloudJobSummary[]>([]);',
    '  const [cloudHistoryLoading, setCloudHistoryLoading] = useState(false);',
    "  const [cloudHistoryError, setCloudHistoryError] = useState('');",
    '  const refreshCloudHistory = useCallback(async () => {',
    '    setCloudHistoryLoading(true);',
    '    try {',
    '      setCloudHistory(await getCloudJobs(cloudCfg));',
    "      setCloudHistoryError('');",
    '    } catch (error) {',
    "      setCloudHistoryError(error instanceof Error ? error.message : 'Could not load render history.');",
    '    } finally {',
    '      setCloudHistoryLoading(false);',
    '    }',
    '  }, [cloudCfg]);',
    '  useEffect(() => { void refreshCloudHistory(); }, [refreshCloudHistory]);'
  ].join('\n');
  if (!app2.includes(marker)) throw new Error('Cloud state marker missing in App.');
  app2 = app2.replace(marker, addition);
}

if (!app2.includes('const handleCloudHistoryDownload')) {
  const marker = '  const startMp4Export = async () => {';
  const handlers = [
    '  const handleCloudHistoryDownload = (id: string) => {',
    '    const a = document.createElement("a");',
    '    a.href = cloudResultUrl({ ...cloudCfg, url: window.location.origin, token: "" }, id);',
    '    a.rel = "noopener";',
    '    document.body.appendChild(a); a.click(); a.remove();',
    '  };',
    '  const handleCloudHistoryDelete = async (id: string) => {',
    '    try {',
    '      await deleteCloudJob(cloudCfg, id);',
    '      if (cloud.jobId === id) { saveJob(null); setCloud(CLOUD_IDLE); }',
    '      await refreshCloudHistory(); say("Render deleted.");',
    '    } catch (error) { say(error instanceof Error ? error.message : "Could not delete render.", true); }',
    '  };',
    '  const handleCloudHistoryRetry = async (id: string) => {',
    '    try {',
    '      await retryCloudJob(cloudCfg, id); saveJob(id);',
    '      setCloud({ ...CLOUD_IDLE, phase: "queued", jobId: id, message: "Retry queued from saved server files." });',
    '      await refreshCloudHistory(); say("Retry queued using saved render files.");',
    '    } catch (error) { say(error instanceof Error ? error.message : "Could not retry render.", true); }',
    '  };',
    ''
  ].join('\n');
  if (!app2.includes(marker)) throw new Error('Cloud history handler marker missing.');
  app2 = app2.replace(marker, handlers + marker);
}

// Refresh history whenever a job completes and after a new job is queued.
if (!app2.includes('if (st.phase === \'done\') void refreshCloudHistory();')) {
  app2 = app2.replace(
    '        setCloud(st);\n',
    "        setCloud(st);\n        if (st.phase === 'done') void refreshCloudHistory();\n"
  );
}
app2 = app2.replace(
  '  }, [cloud.jobId, cloud.phase, cloudCfg]);',
  '  }, [cloud.jobId, cloud.phase, cloudCfg, refreshCloudHistory]);'
);
app2 = app2.replace(
  "      setCloud({ ...CLOUD_IDLE, phase: 'queued', jobId: id, message: 'Uploaded. The server is starting.' });",
  "      setCloud({ ...CLOUD_IDLE, phase: 'queued', jobId: id, message: 'Uploaded. The server is starting.' });\n      void refreshCloudHistory();"
);

// Put the project name into the render specification for history labels.
app2 = app2.replace(
  '          rest: {\n            motionClips:',
  '          rest: {\n            projectTitle: projectName,\n            motionClips:'
);

if (!app2.includes('cloudHistory={cloudHistory}')) {
  app2 = app2.replace(
    '            cloudTestMsg={cloudTestMsg}\n',
    '            cloudTestMsg={cloudTestMsg}\n            cloudHistory={cloudHistory}\n            cloudHistoryLoading={cloudHistoryLoading}\n            cloudHistoryError={cloudHistoryError}\n            onRefreshCloudHistory={refreshCloudHistory}\n            onDownloadCloudHistory={handleCloudHistoryDownload}\n            onDeleteCloudHistory={handleCloudHistoryDelete}\n            onRetryCloudHistory={handleCloudHistoryRetry}\n'
  );
}
fs.writeFileSync(appPath2, app2);

// Add a Cloud Renders page under Settings in the existing mobile editor.
const mobilePath2 = path.join(root, 'src/components/MobileStudioView.tsx');
let mobile2 = fs.readFileSync(mobilePath2, 'utf8');
if (!mobile2.includes('CloudJobSummary')) {
  mobile2 = mobile2.replace(
    "import type { CloudCfg, CloudState } from '../lib/cloudRender';",
    "import type { CloudCfg, CloudState, CloudJobSummary } from '../lib/cloudRender';"
  );
}
if (!mobile2.includes('cloudHistory: CloudJobSummary[]')) {
  mobile2 = mobile2.replace(
    '  cloudTestMsg: string;\n',
    '  cloudTestMsg: string;\n  cloudHistory: CloudJobSummary[];\n  cloudHistoryLoading: boolean;\n  cloudHistoryError: string;\n  onRefreshCloudHistory: () => void;\n  onDownloadCloudHistory: (id: string) => void;\n  onDeleteCloudHistory: (id: string) => void;\n  onRetryCloudHistory: (id: string) => void;\n'
  );
}
if (!mobile2.includes("  | 'settings';")) {
  mobile2 = mobile2.replace("  | 'match';", "  | 'match'\n  | 'settings';");
}
if (!mobile2.includes("label=\"Settings\" onClick={() => setSheet('settings')}")) {
  const projectsButton = '<Tool icon={<FolderOpen className="h-5 w-5" />} label="Projects" onClick={() => setSheet(\'projects\')} />';
  if (!mobile2.includes(projectsButton)) throw new Error('Mobile Projects toolbar button not found.');
  mobile2 = mobile2.replace(
    projectsButton,
    projectsButton + '\n            <Tool icon={<Settings className="h-5 w-5" />} label="Settings" onClick={() => setSheet(\'settings\')} />'
  );
}
if (!mobile2.includes("sheet === 'settings'")) {
  const settingsPanel = [
    "      {sheet === 'settings' && (",
    '        <SheetFrame title="Settings" onClose={() => setSheet(null)}>',
    '          <div className="rounded-xl border border-[#2a313c] bg-[#10141b] p-3">',
    '            <div className="text-sm font-bold text-white">Cloud Renders / Render History</div>',
    '            <p className="mt-1 text-[11px] text-[#8d98a8]">View server renders and download completed MP4 files without rendering again.</p>',
    '            <button type="button" onClick={p.onRefreshCloudHistory} className="mt-3 rounded-full border border-[#2a313c] bg-[#1c222c] px-4 py-2 text-xs font-semibold text-white">Refresh history</button>',
    '            {p.cloudHistoryLoading && <div className="mt-3 text-xs text-[#8d98a8]">Loading render history…</div>}',
    '            {p.cloudHistoryError && <div className="mt-3 text-xs text-[#ff9a88]">{p.cloudHistoryError}</div>}',
    '            <div className="mt-3 space-y-2">',
    '              {p.cloudHistory.map((job) => (',
    '                <div key={job.id} className="rounded-xl border border-[#2a313c] bg-[#1c222c] p-3">',
    '                  <div className="truncate text-sm font-semibold text-white">{job.title || "Untitled video"}</div>',
    '                  <div className="mt-1 text-[11px] text-[#aab3c1]">{fmt(job.durationMs)} · {job.width && job.height ? (job.width + "×" + job.height) : "Resolution pending"} · {job.fps ? (job.fps + " fps") : ""} · {job.size ? mb(job.size) : "File pending"}</div>',
    '                  <div className="mt-1 text-[10px] text-[#8d98a8]">{job.createdAt ? new Date(job.createdAt).toLocaleString() : ""} · {job.state}{job.state === "rendering" || job.state === "queued" ? (" · " + Math.round(job.progress * 100) + "%") : ""}</div>',
    '                  {job.state === "failed" && job.message && <div className="mt-1 text-[11px] text-[#ff9a88]">{job.message}</div>}',
    '                  <div className="mt-2 flex flex-wrap gap-2">',
    '                    {job.downloadable && <button type="button" onClick={() => p.onDownloadCloudHistory(job.id)} className="rounded-lg bg-[#ffb224] px-3 py-2 text-xs font-bold text-[#1a1200]"><Download className="mr-1 inline h-3.5 w-3.5" />Download MP4</button>}',
    '                    {job.state === "failed" && <button type="button" onClick={() => p.onRetryCloudHistory(job.id)} className="rounded-lg border border-[#ffb224] px-3 py-2 text-xs font-semibold text-[#ffb224]">Retry saved render</button>}',
    '                    <button type="button" onClick={() => p.onDeleteCloudHistory(job.id)} className="rounded-lg border border-[#5b3030] px-3 py-2 text-xs font-semibold text-[#ff9a88]">Delete</button>',
    '                  </div>',
    '                </div>',
    '              ))}',
    '              {!p.cloudHistoryLoading && p.cloudHistory.length === 0 && <div className="rounded-xl border border-dashed border-[#2a313c] p-3 text-xs text-[#8d98a8]">No cloud renders saved yet.</div>}',
    '            </div>',
    '          </div>',
    '        </SheetFrame>',
    '      )}',
    ''
  ].join('\n');
  const marker = "      {sheet === 'export' && (";
  if (!mobile2.includes(marker)) throw new Error('Export sheet insertion marker missing.');
  mobile2 = mobile2.replace(marker, settingsPanel + marker);
}
fs.writeFileSync(mobilePath2, mobile2);

// Decode project images in a small bounded pool instead of awaiting every image serially.
// The saved media blobs and project upload/import path are untouched.
const projectDbPath2 = path.join(root, 'src/lib/projectDb.ts');
let projectDb2 = fs.readFileSync(projectDbPath2, 'utf8');
if (!projectDb2.includes('const imageWorkers = Math.min')) {
  const start = projectDb2.indexOf('export async function hydrateProjectPayload');
  const end = projectDb2.indexOf('interface ArchiveManifest', start);
  if (start < 0 || end < 0) throw new Error('Saved-project hydration function not found.');
  const optimized = [
    'export async function hydrateProjectPayload(payload: SavedProjectPayload, onProgress?: (message: string) => void): Promise<{',
    '  images: ImageAsset[];',
    '  voiceAsset: AudioAsset | null;',
    '  musicAsset: AudioAsset | null;',
    '  customSfx: Record<string, { file: Blob; buf: AudioBuffer; meta?: SfxMetadata }>;',
    '}> {',
    '  const images = new Array<ImageAsset>(payload.images.length);',
    '  let imageCursor = 0;',
    '  const isPhone = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);',
    '  const imageWorkers = Math.min(isPhone ? 2 : 5, payload.images.length);',
    '  const total = payload.images.length;',
    '  let done = 0;',
    '  onProgress?.("Loading " + total + " images…");',
    '  const imageWorker = async () => {',
    '    while (true) {',
    '      const index = imageCursor++;',
    '      if (index >= payload.images.length) return;',
    '      const item = payload.images[index];',
    '      const loaded = await loadImageAsset(item.file, item.name, item.id);',
    '      loaded.prompt = item.prompt; loaded.cue = item.cue; loaded.conf = item.conf;',
    '      loaded.reason = item.reason; loaded.by = item.by;',
    '      images[index] = loaded;',
    '      done++;',
    '      if (done % 10 === 0 || done === total) onProgress?.("Loading images " + done + " of " + total + " (" + Math.round((done / total) * 100) + "%)…");',
    '    }',
    '  };',
    '  const audioPromise = Promise.all([',
    '    payload.voice ? createAudioAsset(payload.voice.file, payload.voice.name, payload.voice.id) : Promise.resolve(null),',
    '    payload.music ? createAudioAsset(payload.music.file, payload.music.name, payload.music.id) : Promise.resolve(null)',
    '  ]);',
    '  await Promise.all(Array.from({ length: imageWorkers }, () => imageWorker()));',
    '  onProgress?.("Loading voiceover and music…");',
    '  const [voiceAsset, musicAsset] = await audioPromise;',
    '  onProgress?.("Loading sound effects…");',
    '  const customSfx: Record<string, { file: Blob; buf: AudioBuffer; meta?: SfxMetadata }> = {};',
    '  const sfxItems = payload.customSfx || []; let sfxCursor = 0;',
    '  const sfxWorker = async () => {',
    '    while (true) {',
    '      const index = sfxCursor++; if (index >= sfxItems.length) return;',
    '      const item = sfxItems[index];',
    '      try { const buf = await decodeAudioBlob(item.file); customSfx[item.name] = { file: item.file, buf, meta: item.meta }; }',
    '      catch { /* Skip unreadable custom SFX. */ }',
    '    }',
    '  };',
    '  await Promise.all(Array.from({ length: Math.min(2, sfxItems.length) }, () => sfxWorker()));',
    '  return { images, voiceAsset, musicAsset, customSfx };',
    '}',
    '',
    ''
  ].join('\n');
  projectDb2 = projectDb2.slice(0, start) + optimized + projectDb2.slice(end);
}
fs.writeFileSync(projectDbPath2, projectDb2);

console.log('Added cloud render history and accelerated saved-project media hydration; upload logic unchanged.');

// ROOT CAUSE FIX (Session failed: 404 / Render job or session not found):
// The in-page API shim answered every unknown /api/* request with 404 "Not available in this build",
// so /api/session and /api/render/jobs never reached the real render server. Pass them through instead.
{
  const shimPath = path.join(root, 'shim/runtime.ts');
  let shim = fs.readFileSync(shimPath, 'utf8');
  const before = "    return json(404, { error: 'Not available in this build.' });";
  if (shim.includes(before)) {
    shim = shim.replace(before, '    return realFetch(input, init);');
    fs.writeFileSync(shimPath, shim);
    console.log('Fixed in-page API shim: unknown /api routes now reach the render server.');
  } else if (!shim.includes('return realFetch(input, init);\n  } catch')) {
    throw new Error('API shim catch-all not found; refusing unsafe partial patch.');
  }
}

// New project: one tap creates a named, auto-saved project and opens the editor (no name prompt, no forced upload sheet).
{
  const appPath2 = path.join(root, 'src/App.tsx');
  const mobilePath = path.join(root, 'src/components/MobileStudioView.tsx');
  let a = fs.readFileSync(appPath2, 'utf8');
  let m = fs.readFileSync(mobilePath, 'utf8');
  const need = (src, anchor, label) => { if (!src.includes(anchor)) throw new Error('New-project patch: anchor not found: ' + label); };
  need(a, '  // Project Load / Restore / Backup / Export / Import', 'project section marker');
  need(a, '            onManualSaveProject={handleManualSaveProject}', 'MobileStudioView manual-save prop');
  need(m, '  onManualSaveProject: () => void;', 'MobileStudioView props');
  need(m, "              setScreen('editor');\n              setSheet('media');", 'New project button handler');

  a = a.replace('  // Project Load / Restore / Backup / Export / Import', `  // Mobile "New project": creates a named project immediately and auto-saves it.
  const handleNewProjectMobile = async () => {
    haltActiveTask();
    try {
      const existing = await listProjectsFromDb();
      const fresh: SavedProjectPayload = {
        id: makeProjectId(),
        name: 'Project ' + (existing.length + 1),
        sample: false,
        promptsText: '',
        style: styleRef.current,
        timeline: createEmptyTimelineSnapshot(),
        images: [],
        voice: null,
        music: null,
        customSfx: [],
      };
      await saveProjectToDb(fresh);
      await loadPayloadIntoStudio(fresh, 'New project "' + fresh.name + '" created. It saves automatically.');
      await refreshProjectLists(fresh.id);
    } catch (error) {
      say(error instanceof Error ? error.message : 'Could not create a project.', true);
    }
  };

  // Project Load / Restore / Backup / Export / Import`);
  a = a.replace('            onManualSaveProject={handleManualSaveProject}', '            onManualSaveProject={handleManualSaveProject}\n            onNewProject={handleNewProjectMobile}');
  fs.writeFileSync(appPath2, a);

  m = m.replace('  onManualSaveProject: () => void;', '  onManualSaveProject: () => void;\n  onNewProject: () => void;');
  m = m.replace("              setScreen('editor');\n              setSheet('media');", "              p.onNewProject();\n              setScreen('editor');\n              setSheet(null);");
  fs.writeFileSync(mobilePath, m);
  console.log('Added one-tap New project (named, auto-saved, opens editor).');
}

// Add a visible "New project" button inside the Projects sheet (no name needed).
{
  const mobilePath2 = path.join(root, 'src/components/MobileStudioView.tsx');
  let m2 = fs.readFileSync(mobilePath2, 'utf8');
  const anchor = '            <button type="button" onClick={p.onManualSaveProject} className=';
  if (!m2.includes(anchor)) throw new Error('New-project patch: Projects sheet anchor not found.');
  m2 = m2.replace(anchor, '            <button type="button" onClick={() => { p.onNewProject(); setSheet(null); }} className="flex items-center justify-center gap-2 rounded-xl bg-[#ffb224] py-3 text-sm font-bold text-[#1a1200]">\n              New project\n            </button>\n' + anchor);
  fs.writeFileSync(mobilePath2, m2);
  console.log('Added New project button to the Projects sheet.');
}

// Full-screen export screen: square progress from the top-left corner, percentage, time left and step text.
{
  const mobilePathX = path.join(root, 'src/components/MobileStudioView.tsx');
  let mx = fs.readFileSync(mobilePathX, 'utf8');
  const hookAnchor = '  const [nameDraft, setNameDraft] = useState(p.projectName);';
  const overlayAnchor = '        {(p.exporting || p.busy) && (';
  if (!mx.includes(hookAnchor) || !mx.includes(overlayAnchor)) throw new Error('Export overlay patch: anchors not found.');
  if (!mx.includes('exportStartRef')) {
    mx = mx.replace(hookAnchor, hookAnchor + `
  const exportStartRef = useRef<number | null>(null);
  if (p.exporting && exportStartRef.current === null) exportStartRef.current = Date.now();
  if (!p.exporting) exportStartRef.current = null;
  const exportEtaSec = (() => {
    const start = exportStartRef.current;
    if (!start || p.progress < 0.01) return null;
    const elapsed = (Date.now() - start) / 1000;
    return Math.max(0, Math.round(elapsed / p.progress - elapsed));
  })();
  const fmtEta = (s: number) => (s >= 3600 ? Math.floor(s / 3600) + 'h ' : '') + Math.floor((s % 3600) / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's';`);
    mx = mx.replace(overlayAnchor, `        {p.exporting && (
          <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-black/95 px-6 text-white">
            <div className="relative h-64 w-64">
              <svg viewBox="0 0 100 100" className="h-full w-full">
                <rect x="6" y="6" width="88" height="88" rx="4" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="6" />
                <rect x="6" y="6" width="88" height="88" rx="4" fill="none" stroke="#ffb224" strokeWidth="6" pathLength={100} strokeDasharray={\`\${Math.round(p.progress * 100)} 100\`} />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-4xl font-bold">{Math.round(p.progress * 100)}%</span>
                <span className="mt-1 text-xs text-[#c9d0db]">{exportEtaSec === null ? 'Estimating time…' : 'About ' + fmtEta(exportEtaSec) + ' left'}</span>
              </div>
            </div>
            <div className="max-w-xs text-center text-sm text-[#c9d0db]">{p.status.text}</div>
            <div className="text-xs text-[#8d98a8]">Keep this screen open until the export finishes.</div>
            <button type="button" onClick={p.onCancel} className="rounded-full bg-[#ff7a66] px-6 py-2 font-bold text-black">Cancel</button>
          </div>
        )}
` + overlayAnchor);
  }
  fs.writeFileSync(mobilePathX, mx);
  console.log('Added full-screen export screen with percentage and time left.');
}
