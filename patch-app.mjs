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
const renderServerOrigin = 'https://documentary-studio-render-server-production.up.railway.app';
cloud = cloud.replace(/const base = \(cfg: CloudCfg\) => [^\n]+;/, "const base = (cfg: CloudCfg) => '" + renderServerOrigin + "';");
if (!cloud.includes('async function ensureCloudSession(cfg: CloudCfg)')) {
  const baseLine = cloud.match(/const base = \(cfg: CloudCfg\) => [^\n]+;/);
  if (!baseLine) throw new Error('Could not locate cloud render base URL declaration.');
  const sessionCode = [
    '',
    'let sessionReady: Promise<void> | null = null;',
    'async function ensureCloudSession(cfg: CloudCfg): Promise<void> {',
    "  if (!sessionReady) sessionReady = fetch(base(cfg) + '/api/session', { credentials: 'same-origin', cache: 'no-store' }).then(async r => {",
    "    if (!r.ok) throw new Error('Server session failed (' + r.status + ') at ' + base(cfg) + '/api/session.');",
    '  }).catch(e => { sessionReady = null; throw e; });',
    '  return sessionReady;',
    '}'
  ].join('\\n');
  cloud = cloud.replace(baseLine[0], baseLine[0] + sessionCode);
}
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
// Route the primary Export action to the server renderer instead of saturating Android with local encoding.
const exportBlock = /  const startMp4Export = async \(\) => \{[\s\S]*?\n  \};\n\n  const handleSaveVideo = \(\) => \{/;
if (!exportBlock.test(app)) throw new Error('Could not safely replace the primary export handler.');
app = app.replace(exportBlock, `  const startMp4Export = async () => {
    if (playing || exporting || cloud.phase === 'uploading') return;
    await handleCloudRender();
  };

  const handleSaveVideo = () => {`);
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

// Live server-export progress: clamp to 1–99% until the server confirms completion.
if (!mobile2.includes('Server render progress')) {
  const exportMarker = "      {sheet === 'export' && (";
  if (!mobile2.includes(exportMarker)) throw new Error('Export sheet marker missing for progress UI.');
  const progressUi = `
        {p.cloud.phase !== 'idle' && (
          <div className="mx-4 mb-3 rounded-xl border border-[#35404d] bg-[#101820] p-3" aria-live="polite">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-xs font-semibold text-white">Server render progress</div>
              <div className="shrink-0 text-sm font-bold tabular-nums text-[#ffb224]">
                {p.cloud.phase === 'done' ? 100 : p.cloud.phase === 'failed' ? 0 : Math.min(99, Math.max(1, Math.round((p.cloud.progress || 0) * 100)))}%
              </div>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#27313d]">
              <div className="h-full rounded-full bg-[#ffb224] transition-[width] duration-500"
                style={{ width: (p.cloud.phase === 'done' ? 100 : p.cloud.phase === 'failed' ? 0 : Math.min(99, Math.max(1, Math.round((p.cloud.progress || 0) * 100)))) + '%' }} />
            </div>
            <div className="mt-2 text-[11px] text-[#aab3c1]">
              {p.cloud.phase === 'done' ? 'Export completed — your video is ready.' :
               p.cloud.phase === 'failed' ? (p.cloud.message || 'Server export failed.') :
               p.cloud.phase === 'uploading' ? 'Uploading project files to the server…' :
               p.cloud.phase === 'queued' ? 'Queued on the render server…' :
               (p.cloud.message || 'Rendering on the server…')}
            </div>
          </div>
        )}
`;
  const exportAt = mobile2.indexOf(exportMarker);
  const exportSheetTag = mobile2.indexOf('<SheetFrame', exportAt);
  const exportSheetTagClose = mobile2.indexOf(')}>', exportSheetTag);
  const exportSheetTagEnd = exportSheetTagClose < 0 ? -1 : exportSheetTagClose + 2;
  if (exportAt < 0 || exportSheetTag < 0 || exportSheetTagEnd < 0) throw new Error('Could not locate Export sheet frame closing bracket for progress UI.');
  mobile2 = mobile2.slice(0, exportSheetTagEnd + 1) + progressUi + mobile2.slice(exportSheetTagEnd + 1);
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
    'export async function hydrateProjectPayload(payload: SavedProjectPayload): Promise<{',
    '  images: ImageAsset[];',
    '  voiceAsset: AudioAsset | null;',
    '  musicAsset: AudioAsset | null;',
    '  customSfx: Record<string, { file: Blob; buf: AudioBuffer; meta?: SfxMetadata }>;',
    '}> {',
    '  const images = new Array<ImageAsset>(payload.images.length);',
    '  let imageCursor = 0;',
    '  const isPhone = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);',
    '  const imageWorkers = Math.min(isPhone ? 3 : 5, payload.images.length);',
    '  const imageWorker = async () => {',
    '    while (true) {',
    '      const index = imageCursor++;',
    '      if (index >= payload.images.length) return;',
    '      const item = payload.images[index];',
    '      const loaded = await loadImageAsset(item.file, item.name, item.id);',
    '      loaded.prompt = item.prompt; loaded.cue = item.cue; loaded.conf = item.conf;',
    '      loaded.reason = item.reason; loaded.by = item.by;',
    '      images[index] = loaded;',
    '    }',
    '  };',
    '  const audioPromise = Promise.all([',
    '    payload.voice ? createAudioAsset(payload.voice.file, payload.voice.name, payload.voice.id) : Promise.resolve(null),',
    '    payload.music ? createAudioAsset(payload.music.file, payload.music.name, payload.music.id) : Promise.resolve(null)',
    '  ]);',
    '  await Promise.all(Array.from({ length: imageWorkers }, () => imageWorker()));',
    '  const [voiceAsset, musicAsset] = await audioPromise;',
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


/* ---------- Durable ETA, content-addressed asset reuse, and persisted thumbnails ---------- */
const typesPath3 = path.join(root, 'src/types/studio.ts');
let types3 = fs.readFileSync(typesPath3, 'utf8');
types3 = types3.replace('  thumb: string;\n  prompt:', '  thumb: string;\n  assetHash?: string;\n  prompt:');
types3 = types3.replace('  peaks: number[];\n}', '  peaks: number[];\n  assetHash?: string;\n}');
fs.writeFileSync(typesPath3, types3);

const projectDbPath3 = path.join(root, 'src/lib/projectDb.ts');
let projectDb3 = fs.readFileSync(projectDbPath3, 'utf8');
projectDb3 = projectDb3.replace(
  '  file: Blob;\n  prompt: number | null;',
  '  file: Blob;\n  thumb?: string;\n  assetHash?: string;\n  prompt: number | null;'
);
projectDb3 = projectDb3.replace(
  'export interface SerializedAudioMeta {\n  id: string;\n  name: string;\n  file: Blob;\n}',
  'export interface SerializedAudioMeta {\n  id: string;\n  name: string;\n  file: Blob;\n  assetHash?: string;\n}'
);
projectDb3 = projectDb3.replace(
  'export interface SerializedSfxMeta {\n  name: string;\n  file: Blob;\n  meta?: SfxMetadata;\n}',
  'export interface SerializedSfxMeta {\n  name: string;\n  file: Blob;\n  assetHash?: string;\n  meta?: SfxMetadata;\n}'
);
projectDb3 = projectDb3.replace(/(images:\s*Array<\{\s*id: string;\s*name: string;\s*archivePath: string;)/, '$1\n    thumb?: string;\n    assetHash?: string;');
projectDb3 = projectDb3.replace(
  '    archivePath: string;\n    prompt: number | null;',
  '    archivePath: string;\n    thumb?: string;\n    assetHash?: string;\n    prompt: number | null;'
);
projectDb3 = projectDb3.replace(
  'voice: { id: string; name: string; archivePath: string } | null;',
  'voice: { id: string; name: string; archivePath: string; assetHash?: string } | null;'
);
projectDb3 = projectDb3.replace(
  'music: { id: string; name: string; archivePath: string } | null;',
  'music: { id: string; name: string; archivePath: string; assetHash?: string } | null;'
);
projectDb3 = projectDb3.replace(
  'customSfx: Array<{ name: string; archivePath: string; meta?: SfxMetadata }>',
  'customSfx: Array<{ name: string; archivePath: string; assetHash?: string; meta?: SfxMetadata }>'
);
projectDb3 = projectDb3.replace(
  '      archivePath,\n      prompt: img.prompt,',
  '      archivePath,\n      thumb: img.thumb,\n      assetHash: img.assetHash,\n      prompt: img.prompt,'
);
projectDb3 = projectDb3.replace(
  'manifest.voice = { id: payload.voice.id, name: payload.voice.name, archivePath };',
  'manifest.voice = { id: payload.voice.id, name: payload.voice.name, archivePath, assetHash: payload.voice.assetHash };'
);
projectDb3 = projectDb3.replace(
  'manifest.music = { id: payload.music.id, name: payload.music.name, archivePath };',
  'manifest.music = { id: payload.music.id, name: payload.music.name, archivePath, assetHash: payload.music.assetHash };'
);
projectDb3 = projectDb3.replace(
  'manifest.customSfx.push({ name: s.name, archivePath, meta: s.meta });',
  'manifest.customSfx.push({ name: s.name, archivePath, assetHash: s.assetHash, meta: s.meta });'
);
projectDb3 = projectDb3.replace(
  '      file: blob,\n      prompt: item.prompt,',
  '      file: blob,\n      thumb: item.thumb,\n      assetHash: item.assetHash,\n      prompt: item.prompt,'
);
projectDb3 = projectDb3.replace(
  '{ id: manifest.voice.id, name: manifest.voice.name, file: voiceBlob }',
  '{ id: manifest.voice.id, name: manifest.voice.name, file: voiceBlob, assetHash: manifest.voice.assetHash }'
);
projectDb3 = projectDb3.replace(
  '{ id: manifest.music.id, name: manifest.music.name, file: musicBlob }',
  '{ id: manifest.music.id, name: manifest.music.name, file: musicBlob, assetHash: manifest.music.assetHash }'
);
projectDb3 = projectDb3.replace(
  'customSfx.push({ name: s.name, file: blob, meta: s.meta });',
  'customSfx.push({ name: s.name, file: blob, assetHash: s.assetHash, meta: s.meta });'
);

if (!projectDb3.includes('async function persistProjectImageMeta')) {
  const marker = 'export async function hydrateProjectPayload';
  const helper = [
    'async function persistProjectImageMeta(projectId: string, images: ImageAsset[]): Promise<void> {',
    '  const db = await openStudioDb();',
    '  try {',
    '    const tx = db.transaction("projects", "readwrite");',
    '    const store = tx.objectStore("projects");',
    '    const record = (await txPromise(store.get(projectId))) as SavedProjectRecord | undefined;',
    '    if (!record) return;',
    '    const byId = new Map(images.map((img) => [img.id, { thumb: img.thumb, assetHash: img.assetHash }]));',
    '    record.images = record.images.map((item) => { const meta = byId.get(item.id); return meta ? { ...item, ...meta } : item; });',
    '    await txPromise(store.put(record));',
    '  } finally { db.close(); }',
    '}',
    ''
  ].join('\n');
  if (!projectDb3.includes(marker)) throw new Error('Project hydration marker missing for thumbnail persistence.');
  projectDb3 = projectDb3.replace(marker, helper + marker);
}
projectDb3 = projectDb3.replace(
  'const loaded = await loadImageAsset(item.file, item.name, item.id);',
  'const loaded = await loadImageAsset(item.file, item.name, item.id, item.thumb);\n      loaded.assetHash = item.assetHash;\n      item.thumb = loaded.thumb;'
);
projectDb3 = projectDb3.replace(
  '  await Promise.all(Array.from({ length: imageWorkers }, () => imageWorker()));\n  const [voiceAsset, musicAsset] = await audioPromise;',
  '  await Promise.all(Array.from({ length: imageWorkers }, () => imageWorker()));\n  await persistProjectImageMeta(payload.id, images);\n  const [voiceAsset, musicAsset] = await audioPromise;\n  if (voiceAsset) voiceAsset.assetHash = payload.voice?.assetHash;\n  if (musicAsset) musicAsset.assetHash = payload.music?.assetHash;'
);
projectDb3 = projectDb3.replace('const imageWorkers = Math.min(isPhone ? 3 : 5, payload.images.length);', 'const imageWorkers = Math.min(isPhone ? 2 : 4, payload.images.length);');
fs.writeFileSync(projectDbPath3, projectDb3);

const rendererPath3 = path.join(root, 'src/lib/renderer.ts');
let renderer3 = fs.readFileSync(rendererPath3, 'utf8');
renderer3 = renderer3.replace(
  '  existingId?: string\n): Promise<ImageAsset> {',
  '  existingId?: string,\n  cachedThumb?: string\n): Promise<ImageAsset> {'
);
renderer3 = renderer3.replace(
  '  if (existingId) dropFull(existingId);\n  // Decode and shrink in one step:',
  [
    '  if (existingId) dropFull(existingId);',
    '  if (cachedThumb && cachedThumb.startsWith("data:image/")) {',
    '    try {',
    '      const comma = cachedThumb.indexOf(",");',
    '      const mime = cachedThumb.slice(5, cachedThumb.indexOf(";")) || "image/jpeg";',
    '      const raw = atob(cachedThumb.slice(comma + 1));',
    '      const bytes = new Uint8Array(raw.length);',
    '      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);',
    '      const bm = await createImageBitmap(new Blob([bytes], { type: mime }));',
    '      return { id: existingId || nextImageId(), bm, name, file: blob, thumb: cachedThumb, prompt: null, cue: null, conf: null, reason: "", by: "" };',
    '    } catch { /* Regenerate a missing or invalid cached thumbnail. */ }',
    '  }',
    '  const isPhone = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);',
    '  const maxSide = isPhone ? 256 : 384;',
    '  // Decode and shrink in one step:'
  ].join('\n')
);
renderer3 = renderer3.replace(
  'createImageBitmap(blob, { resizeWidth: 512, resizeQuality: \'low\' })',
  'createImageBitmap(blob, { resizeWidth: maxSide, resizeQuality: \'low\' })'
);
renderer3 = renderer3.replace('shrink(await decodeBlob(blob), 512)', 'shrink(await decodeBlob(blob), maxSide)');
fs.writeFileSync(rendererPath3, renderer3);

/* Preserve thumbnail and asset hashes in both normal autosaves and newly-created projects. */
const appPath3 = path.join(root, 'src/App.tsx');
let app3 = fs.readFileSync(appPath3, 'utf8');
app3 = app3.replace(
  '        by: img.by,\n      })),\n      voice: v ? { id: v.id, name: v.name, file: v.file } : null,\n      music: m ? { id: m.id, name: m.name, file: m.file } : null,',
  '        by: img.by,\n        thumb: img.thumb,\n        assetHash: img.assetHash,\n      })),\n      voice: v ? { id: v.id, name: v.name, file: v.file, assetHash: v.assetHash } : null,\n      music: m ? { id: m.id, name: m.name, file: m.file, assetHash: m.assetHash } : null,'
);
app3 = app3.replace(
  '            by: \'\' as const,\n          })),\n          voice: vAsset ? { id: vAsset.id, name: vAsset.name, file: vAsset.file } : null,\n          music: mAsset ? { id: mAsset.id, name: mAsset.name, file: mAsset.file } : null,',
  '            by: \'\' as const,\n            thumb: p.thumb,\n            assetHash: p.assetHash,\n          })),\n          voice: vAsset ? { id: vAsset.id, name: vAsset.name, file: vAsset.file, assetHash: vAsset.assetHash } : null,\n          music: mAsset ? { id: mAsset.id, name: mAsset.name, file: mAsset.file, assetHash: mAsset.assetHash } : null,'
);
app3 = app3.replace(
  'voice: voiceAsset ? { file: voiceAsset.file, name: voiceAsset.name } : null,',
  'voice: voiceAsset ? { id: voiceAsset.id, file: voiceAsset.file, name: voiceAsset.name, assetHash: voiceAsset.assetHash } : null,'
);
app3 = app3.replace(
  'music: musicAsset ? { file: musicAsset.file, name: musicAsset.name } : null,',
  'music: musicAsset ? { id: musicAsset.id, file: musicAsset.file, name: musicAsset.name, assetHash: musicAsset.assetHash } : null,'
);
app3 = app3.replace(
  '      );\n      setCloud({ ...CLOUD_IDLE, phase: \'queued\', jobId: id, message: \'Uploaded. The server is starting.\' });\n      void refreshCloudHistory();',
  '      );\n      await saveProjectToDb(buildPayloadFromRefs());\n      setCloud({ ...CLOUD_IDLE, phase: \'queued\', jobId: id, message: \'Uploaded. The server is starting.\' });\n      void refreshCloudHistory();'
);
const downloadPattern3 = /  const handleCloudDownload = async \(\) => \{[\s\S]*?\n  \};/;
if (downloadPattern3.test(app3)) {
  const directDownload = [
    '  const handleCloudDownload = () => {',
    '    if (!cloud.jobId) return;',
    '    const a = document.createElement("a");',
    '    a.href = cloudResultUrl({ ...cloudCfg, url: window.location.origin, token: "" }, cloud.jobId);',
    '    a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();',
    '  };'
  ].join('\n');
  app3 = app3.replace(downloadPattern3, directDownload);
}
const cloudImportPattern3 = /import\s*\{([^}]+)\}\s*from\s*(['"])([^'"]*cloudRender(?:\.ts)?)\2\s*;?/;
if (!app3.includes("ensureCloudPushSubscription")) {
  if (!cloudImportPattern3.test(app3)) throw new Error("Could not locate App cloudRender import for push notifications.");
  app3 = app3.replace(cloudImportPattern3, (full, names, quote, modulePath) => {
    const imports = names.split(",").map((name) => name.trim()).filter(Boolean);
    if (!imports.includes("ensureCloudPushSubscription")) imports.push("ensureCloudPushSubscription");
    return "import { " + imports.join(", ") + " } from " + quote + modulePath + quote + ";";
  });
}
const notificationPattern3 = /    try \{\s*if \('Notification' in window && Notification\.permission === 'default'\) void Notification\.requestPermission\(\);\s*\} catch \{\s*\/\* ignore \*\/\s*\}/;
if (notificationPattern3.test(app3)) {
  app3 = app3.replace(notificationPattern3, [
    '    try {',
    '      await ensureCloudPushSubscription(cloudCfg).catch(() => false);',
    '    } catch {',
    '      /* ignore */',
    '    }'
  ].join('\n'));
}
if (!app3.includes('await ensureCloudPushSubscription(cloudCfg)')) throw new Error('Cloud render handler did not register background notifications.');


const submitCallMarker3 = "      const id = await submitCloudJob({";
if (app3.includes(submitCallMarker3) && !app3.includes("await ensureCloudPushSubscription(cloudCfg)")) {
  app3 = app3.replace(submitCallMarker3, "      await ensureCloudPushSubscription(cloudCfg).catch(() => false);\n" + submitCallMarker3);
}

fs.writeFileSync(appPath3, app3);

/* Cloud status now reports truthful 0–100 progress, ETA, and normalized server states. */
const cloudPath3 = path.join(root, 'src/lib/cloudRender.ts');
let cloud3 = fs.readFileSync(cloudPath3, 'utf8');
cloud3 = cloud3.replace('  size: number;\n}', '  size: number;\n  etaSeconds: number | null;\n}');
cloud3 = cloud3.replace(
  "export const CLOUD_IDLE: CloudState = { phase: 'idle', progress: 0, message: '', jobId: '', size: 0 };",
  "export const CLOUD_IDLE: CloudState = { phase: 'idle', progress: 0, message: '', jobId: '', size: 0, etaSeconds: null };"
);
cloud3 = cloud3.replace(
  'id: string; title: string; state: CloudPhase; progress: number; message: string;',
  'id: string; title: string; state: CloudPhase | "processing" | "completed"; progress: number; message: string;'
);
cloud3 = cloud3.replace(
  '  fps: number; size: number; downloadable: boolean;',
  '  fps: number; size: number; downloadable: boolean; etaSeconds: number | null;'
);
cloud3 = cloud3.replace(
  "The server no longer has this job (it expires after a day).",
  "This render is not available in this browser session. It may be missing or belong to another session."
);
cloud3 = cloud3.replace(
  "const phase: CloudPhase = d.state === 'uploading' ? 'uploading' : d.state;",
  "const phase: CloudPhase = d.state === 'processing' ? 'rendering' : d.state === 'completed' ? 'done' : d.state === 'uploading' ? 'uploading' : d.state;"
);
cloud3 = cloud3.replace(
  '    size: d.size || 0,\n  };',
  '    size: d.size || 0,\n    etaSeconds: typeof d.etaSeconds === "number" ? d.etaSeconds : null,\n  };'
);
cloud3 = cloud3.replace(
  '  return Array.isArray(d.jobs) ? d.jobs : [];',
  '  return Array.isArray(d.jobs) ? d.jobs.map((job: CloudJobSummary) => ({ ...job, state: job.state === "processing" ? "rendering" : job.state === "completed" ? "done" : job.state })) : [];'
);
cloud3 = cloud3.replace(
  '    for (const [k, v] of Object.entries(hdr(cfg))) x.setRequestHeader(k, v);',
  '    for (const [k, v] of Object.entries(hdr(cfg))) x.setRequestHeader(k, v);\n    if (body instanceof Blob && body.type) x.setRequestHeader("Content-Type", body.type);'
);
cloud3 = cloud3.replace(
  '  voice: { file: Blob; name: string } | null;',
  '  voice: { file: Blob; name: string; id?: string; assetHash?: string } | null;'
);
cloud3 = cloud3.replace(
  '  music: { file: Blob; name: string } | null;',
  '  music: { file: Blob; name: string; id?: string; assetHash?: string } | null;'
);
const pushClient3 = [
  'function decodeVapidKey(value: string): Uint8Array {',
  '  const padding = "=".repeat((4 - (value.length % 4)) % 4);',
  '  const raw = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));',
  '  const bytes = new Uint8Array(raw.length);',
  '  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);',
  '  return bytes;',
  '}',
  'export async function ensureCloudPushSubscription(cfg: CloudCfg): Promise<boolean> {',
  '  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return false;',
  '  if (Notification.permission === "default") { const permission = await Notification.requestPermission(); if (permission !== "granted") return false; }',
  '  if (Notification.permission !== "granted") return false;',
  '  await ensureCloudSession(cfg);',
  '  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });',
  '  let subscription = await registration.pushManager.getSubscription();',
  '  if (!subscription) {',
  '    const keyResponse = await fetch(base(cfg) + "/api/push/public-key", { credentials: "same-origin", cache: "no-store" });',
  '    if (!keyResponse.ok) throw new Error("Could not load notification settings (" + keyResponse.status + ").");',
  '    const keyData = await keyResponse.json() as { publicKey: string };',
  '    subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeVapidKey(keyData.publicKey) as unknown as BufferSource });',
  '  }',
  '  const response = await fetch(base(cfg) + "/api/push/subscribe", { method: "POST", credentials: "same-origin", headers: { ...hdr(cfg), "Content-Type": "application/json" }, body: JSON.stringify(subscription) });',
  '  if (!response.ok) throw new Error("Could not enable background notifications (" + response.status + ").");',
  '  return true;',
  '}',
  ''
].join('\n');
if (!cloud3.includes("export async function submitCloudJob(")) throw new Error("submitCloudJob marker missing for push helper");
cloud3 = cloud3.replace("export async function submitCloudJob(", pushClient3 + "export async function submitCloudJob(");
const submitPattern3 = /export async function submitCloudJob\([\s\S]*$/;
const submitReplacement3 = [
  'export async function submitCloudJob(cfg: CloudCfg, p: CloudSubmitParams, onProgress: (ratio: number, message: string) => void, signal: AbortSignal): Promise<string> {',
  '  await ensureCloudSession(cfg);',
  '  type Item = { name: string; blob: Blob; hash: string; applyHash?: (hash: string) => void };',
  '  const items: Item[] = []; const seen = new Set<string>();',
  '  for (const c of p.clips) {',
  '    const name = "img_" + c.img.id; if (seen.has(name)) continue; seen.add(name);',
  '    const img = c.img; items.push({ name, blob: img.file, hash: img.assetHash || "", applyHash: (hash) => { img.assetHash = hash; } });',
  '  }',
  '  if (p.voice) items.push({ name: "voice", blob: p.voice.file, hash: p.voice.assetHash || "", applyHash: (hash) => { p.voice!.assetHash = hash; } });',
  '  if (p.music) items.push({ name: "music", blob: p.music.file, hash: p.music.assetHash || "", applyHash: (hash) => { p.music!.assetHash = hash; } });',
  '  const sfxMap: Record<string, string> = {}; let sfxIndex = 0;',
  '  let hashCache: Record<string, string> = {};',
  '  try { hashCache = JSON.parse(localStorage.getItem("docstudio.assetHashCache") || "{}"); } catch { hashCache = {}; }',
  '  for (const [name, blob] of Object.entries(p.sfxFiles)) {',
  '    const file = blob as File; const cacheKey = "sfx:" + name + ":" + blob.size + ":" + blob.type + ":" + Number(file.lastModified || 0);',
  '    const fn = "sfx_" + sfxIndex++; sfxMap[name] = fn;',
  '    items.push({ name: fn, blob, hash: hashCache[cacheKey] || "", applyHash: (hash) => { hashCache[cacheKey] = hash; } });',
  '  }',
  '  const sha256 = async (blob: Blob): Promise<string> => {',
  '    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());',
  '    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");',
  '  };',
  '  let hashCursor = 0; let hashed = 0;',
  '  const hashWorker = async () => {',
  '    while (true) {',
  '      const index = hashCursor++; if (index >= items.length) return;',
  '      const item = items[index];',
  '      if (!/^[a-f0-9]{64}$/.test(item.hash)) { item.hash = await sha256(item.blob); item.applyHash?.(item.hash); }',
  '      hashed++; onProgress(items.length ? 0.05 * hashed / items.length : 0.05, "Preparing media " + hashed + " of " + items.length);',
  '      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");',
  '    }',
  '  };',
  '  await Promise.all([hashWorker(), hashWorker()]);',
  '  try { localStorage.setItem("docstudio.assetHashCache", JSON.stringify(Object.fromEntries(Object.entries(hashCache).slice(-1500)))); } catch { /* optional cache */ }',
  '  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");',
  '  const lookup = await fetch(base(cfg) + "/api/assets/lookup", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { ...hdr(cfg), "Content-Type": "application/json" }, body: JSON.stringify({ hashes: items.map((item) => item.hash) }), signal });',
  '  if (!lookup.ok) throw new Error("Could not check the server media library (" + lookup.status + ").");',
  '  const lookupData = await lookup.json(); const existing = new Set<string>(Array.isArray(lookupData.existing) ? lookupData.existing : []);',
  '  const totalBytes = Math.max(1, items.reduce((sum, item) => sum + item.blob.size, 0)); let sent = 0;',
  '  const bump = (n: number) => { sent += n; const ratio = Math.max(0.05, Math.min(0.95, 0.05 + 0.9 * sent / totalBytes)); onProgress(ratio, "Uploading or reusing " + (Math.max(0, sent) / 1048576).toFixed(0) + " of " + (totalBytes / 1048576).toFixed(0) + " MB"); };',
  '  for (const item of items) if (existing.has(item.hash)) bump(item.blob.size);',
  '  let uploadCursor = 0;',
  '  const uploadWorker = async () => {',
  '    while (true) {',
  '      const index = uploadCursor++; if (index >= items.length) return;',
  '      const item = items[index]; if (existing.has(item.hash)) continue;',
  '      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");',
  '      await putRetry(cfg, "/api/assets/" + item.hash, item.blob, bump, signal);',
  '    }',
  '  };',
  '  await Promise.all([uploadWorker(), uploadWorker()]);',
  '  onProgress(0.96, "Media ready. Creating render job…");',
  '  const created = await fetch(base(cfg) + "/api/render/jobs", { method: "POST", headers: hdr(cfg), credentials: "same-origin", signal });',
  '  if (created.status === 401) throw new Error("The server session expired. Reload Documentary Studio and try again.");',
  '  if (!created.ok) throw new Error("Could not start a render job (" + created.status + ").");',
  '  const data = await created.json() as { id: string }; const id = data.id; saveJob(id);',
  '  try {',
  '    const spec = {',
  '      width: p.width, height: p.height, fps: p.fps, masterClockMs: p.masterClockMs, frameCount: p.frameCount,',
  '      clips: p.clips.map((c) => ({ id: c.id, tMs: c.tMs, endMs: c.endMs, imgFile: "img_" + c.img.id, in: c.in, out: c.out, sfx: c.sfx, cameraMode: c.cameraMode, cameraKeyframes: c.cameraKeyframes, cameraShake: c.cameraShake, adjustments: c.adjustments })),',
  '      voice: p.voice ? { file: "voice", name: p.voice.name } : null,',
  '      music: p.music ? { file: "music", name: p.music.name } : null,',
  '      sfxFiles: sfxMap, ...p.rest, assetRefs: Object.fromEntries(items.map((item) => [item.name, item.hash]))',
  '    };',
  '    await putRetry(cfg, "/api/render/jobs/" + id + "/spec", JSON.stringify(spec), () => {}, signal);',
  '    const started = await fetch(base(cfg) + "/api/render/jobs/" + id + "/start", { method: "POST", headers: hdr(cfg), credentials: "same-origin", signal });',
  '    if (!started.ok) { const detail = await started.json().catch(() => ({})); throw new Error(detail.error || ("Could not start rendering (" + started.status + ").")); }',
  '    return id;',
  '  } catch (error) {',
  '    await fetch(base(cfg) + "/api/render/jobs/" + id, { method: "DELETE", headers: hdr(cfg), credentials: "same-origin" }).catch(() => {});',
  '    saveJob(null); throw error;',
  '  }',
  '}'
].join('\n');
if (!submitPattern3.test(cloud3)) throw new Error('Could not locate submitCloudJob for replacement.');
cloud3 = cloud3.replace(submitPattern3, submitReplacement3);
fs.writeFileSync(cloudPath3, cloud3);

/* Correct 404 copy, stream downloads directly, and persist hashes after the first render. */
app3 = app3.replace(
  '      );\n      setCloud({ ...CLOUD_IDLE, phase: \'queued\', jobId: id, message: \'Uploaded. The server is starting.\' });',
  '      );\n      await saveProjectToDb(buildPayloadFromRefs());\n      setCloud({ ...CLOUD_IDLE, phase: \'queued\', jobId: id, message: \'Uploaded. The server is starting.\' });'
);
fs.writeFileSync(appPath3, app3);

const mobilePath3 = path.join(root, 'src/components/MobileStudioView.tsx');
let mobile3 = fs.readFileSync(mobilePath3, 'utf8');
mobile3 = mobile3.replaceAll('Math.max(1, Math.round((p.cloud.progress || 0) * 100))', 'Math.max(0, Math.round((p.cloud.progress || 0) * 100))');
mobile3 = mobile3.replace(
  "            </div>\n          </div>\n        )}",
  "            </div>\n            <div className=\"mt-1 text-[10px] text-[#8d98a8]\">{p.cloud.phase === 'done' ? 'Completed' : p.cloud.etaSeconds !== null ? ('Estimated remaining: ' + (p.cloud.etaSeconds >= 60 ? (Math.floor(p.cloud.etaSeconds / 60) + 'm ' + (p.cloud.etaSeconds % 60) + 's') : (p.cloud.etaSeconds + 's'))) : p.cloud.phase === 'queued' ? 'Waiting for a render worker' : 'Calculating ETA…'}</div>\n          </div>\n        )}"
);
fs.writeFileSync(mobilePath3, mobile3);

console.log('Added persistent per-session asset reuse, server-side image optimization, cached project thumbnails, accurate ETA and memory-safe MP4 downloads.');

// ---------- Stage 4: Desktop & Mobile unified 1-100% progress card, session 401/404 resilience, background reattach & audio RAM fix ----------
{
  const srPath4 = path.join(root, 'src/serverRender.ts');
  let sr4 = fs.readFileSync(srPath4, 'utf8');
  sr4 = sr4.replace(
    '  if (f % 10 === 0) await prefetchClips(clips, timeMs, 1500);',
    '  if (f % 5 === 0) await prefetchClips(clips, timeMs, 1500);'
  );
  sr4 = sr4.replace(
    'async function mixAudio(base: string): Promise<{ samples: number; rate: number }> {\n  const voiceAsset = spec.voice',
    'async function mixAudio(base: string): Promise<{ samples: number; rate: number }> {\n  if (!spec) spec = await (await fetch(`${base}/spec.json`)).json();\n  const voiceAsset = spec.voice'
  );
  fs.writeFileSync(srPath4, sr4);

  const cloudPath4 = path.join(root, 'src/lib/cloudRender.ts');
  let cloud4 = fs.readFileSync(cloudPath4, 'utf8');
  cloud4 = cloud4.replace(
    "const base = (cfg: CloudCfg) => 'https://documentary-studio-render-server-production.up.railway.app';",
    "const RAILWAY_ORIGIN = 'https://documentary-studio-render-server-production.up.railway.app';\nconst base = (cfg: CloudCfg) => (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol) ? window.location.origin : (cfg.url.trim() || RAILWAY_ORIGIN)).replace(/\\/+$/, '');"
  );
  cloud4 = cloud4.replace(
    /let sessionReady: Promise<void> \| null = null;\s*async function ensureCloudSession\(cfg: CloudCfg\): Promise<void> \{[\s\S]*?\n\}/,
    [
      'let sessionReady: Promise<void> | null = null;',
      'export async function ensureCloudSession(cfg: CloudCfg, force = false): Promise<void> {',
      '  if (force) sessionReady = null;',
      '  if (!sessionReady) {',
      "    const url = base(cfg) + '/api/session';",
      "    sessionReady = (async () => {",
      "      let r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });",
      "      if (r.status === 404) {",
      "        r = await fetch(url, { method: 'POST', credentials: 'same-origin', cache: 'no-store' });",
      "      }",
      "      if (r.status === 404) {",
      "        const jobsCheck = await fetch(base(cfg) + '/api/render/jobs', { credentials: 'same-origin', cache: 'no-store' });",
      "        if (jobsCheck.ok) return;",
      "      }",
      '      if (!r.ok) {',
      "        if (r.status === 404 && base(cfg) !== RAILWAY_ORIGIN) throw new Error('Server session failed (404) at ' + url + '. Open Documentary Studio at ' + RAILWAY_ORIGIN + '.');",
      "        throw new Error('Server session failed (' + r.status + ') at ' + url + '.');",
      '      }',
      "    })().catch(e => { sessionReady = null; throw e; });",
      '  }',
      '  return sessionReady;',
      '}'
    ].join('\n')
  );
  cloud4 = cloud4.replace(
    "  const r = await fetch(`${base(cfg)}/api/render/jobs/${id}`, { headers: hdr(cfg), credentials: 'same-origin' });",
    "  let r = await fetch(`${base(cfg)}/api/render/jobs/${encodeURIComponent(id)}`, { headers: hdr(cfg), credentials: 'same-origin', cache: 'no-store' });\n  if (r.status === 401) { await ensureCloudSession(cfg, true); r = await fetch(`${base(cfg)}/api/render/jobs/${encodeURIComponent(id)}`, { headers: hdr(cfg), credentials: 'same-origin', cache: 'no-store' }); }"
  );
  cloud4 = cloud4.replace(
    "  if (r.status === 404) return { ...CLOUD_IDLE, phase: 'failed', jobId: id, message: 'This render is not available in this browser session. It may be missing or belong to another session.' };",
    "  if (r.status === 404) { saveJob(null); return { ...CLOUD_IDLE, phase: 'failed', jobId: id, message: 'This render is not available in this browser session. It may be missing or belong to another session.' }; }"
  );
  if (!cloud4.includes('export function formatEta(')) {
    cloud4 += [
      '',
      'export function formatEta(seconds: number | null | undefined): string {',
      '  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return "";',
      '  const s = Math.max(1, Math.round(seconds));',
      '  const h = Math.floor(s / 3600);',
      '  const m = Math.floor((s % 3600) / 60);',
      '  const rem = s % 60;',
      '  if (h > 0) return "~" + h + "h " + String(m).padStart(2, "0") + "m left";',
      '  if (m > 0) return "~" + m + "m " + String(rem).padStart(2, "0") + "s left";',
      '  return "~" + rem + "s left";',
      '}',
      'export function getDisplayPercent(c: Pick<CloudState, "phase" | "progress">): number {',
      '  if (c.phase === "done") return 100;',
      '  if (c.phase === "idle" || c.phase === "failed" || c.phase === "cancelled") return 0;',
      '  return Math.min(99, Math.max(1, Math.round((c.progress || 0) * 100)));',
      '}',
      ''
    ].join('\n');
  }
  fs.writeFileSync(cloudPath4, cloud4);

  const cardCode = [
    "import React from 'react';",
    "import { AlertTriangle, CheckCircle2, Clock, Download, RotateCcw, X } from 'lucide-react';",
    "import { formatEta, getDisplayPercent, type CloudState } from '../lib/cloudRender';",
    '',
    'interface ServerExportCardProps {',
    '  cloud: CloudState;',
    '  onCancel: () => void;',
    '  onDownload: () => void;',
    '  onRetry?: (jobId: string) => void;',
    '  onForget: () => void;',
    '  compact?: boolean;',
    '}',
    '',
    "const mb = (n: number) => (n / 1048576).toFixed(1) + ' MB';",
    '',
    'function stageTitle(cloud: CloudState): string {',
    "  if (cloud.phase === 'done') return 'Completed';",
    "  if (cloud.phase === 'failed') return 'Failed';",
    "  if (cloud.phase === 'cancelled') return 'Cancelled';",
    "  if (cloud.phase === 'uploading') return 'Uploading';",
    "  if (cloud.phase === 'queued') return 'Queued';",
    "  if (cloud.progress >= 0.92) return 'Finalizing';",
    "  return 'Rendering';",
    '}',
    '',
    'export function ServerExportCard({ cloud, onCancel, onDownload, onRetry, onForget, compact = false }: ServerExportCardProps) {',
    "  if (cloud.phase === 'idle') return null;",
    '  const pct = getDisplayPercent(cloud);',
    '  const stage = stageTitle(cloud);',
    '  const eta = formatEta(cloud.etaSeconds);',
    "  const isDone = cloud.phase === 'done';",
    "  const isFailed = cloud.phase === 'failed';",
    "  const isCancelled = cloud.phase === 'cancelled';",
    '  const isActive = !isDone && !isFailed && !isCancelled;',
    "  const borderCls = isDone ? 'border-emerald-500/50 bg-emerald-500/10' : isFailed ? 'border-[#ff7a66]/50 bg-[#2a1515]' : isCancelled ? 'border-[#3a424e] bg-[#161a21]' : 'border-[#ffb224]/40 bg-[#101820]';",
    "  const barCls = isDone ? 'bg-emerald-400' : isFailed ? 'bg-[#ff7a66]' : 'bg-[#ffb224]';",
    '  return (',
    '    <div className={`rounded-xl border ${borderCls} ${compact ? "p-3" : "p-4"}`} aria-live="polite">',
    '      <div className="flex items-center justify-between gap-3">',
    '        <div className="flex min-w-0 items-center gap-2">',
    '          {isDone ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> : isFailed ? <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff8a6b]" /> : <Clock className="h-4 w-4 shrink-0 text-[#ffb224]" />}',
    '          <span className="truncate text-xs font-bold uppercase tracking-wider text-white">Server Export · {stage}</span>',
    '        </div>',
    '        <div className="flex items-center gap-2">',
    '          {!isFailed && !isCancelled && <span className={`shrink-0 text-sm font-bold tabular-nums ${isDone ? "text-emerald-300" : "text-[#ffb224]"}`}>{pct}%</span>}',
    '          {(isDone || isFailed || isCancelled) && <button type="button" aria-label="Dismiss" onClick={onForget} className="rounded-full p-1 text-[#8d98a8] hover:bg-white/10 hover:text-white"><X className="h-3.5 w-3.5" /></button>}',
    '        </div>',
    '      </div>',
    '      {!isCancelled && (',
    '        <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-[#27313d]">',
    '          <div className={`h-full rounded-full transition-[width] duration-500 ${barCls}`} style={{ width: `${isFailed ? 100 : pct}%` }} />',
    '        </div>',
    '      )}',
    '      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">',
    '        <span className={`min-w-0 ${isFailed ? "text-[#ff9a88]" : "text-[#c9d0db]"}`}>',
    '          {isDone ? ("Export completed — ready to download" + (cloud.size ? " (" + mb(cloud.size) + ")" : "")) : (cloud.message || stage)}',
    '        </span>',
    '        {isActive && <span className="shrink-0 font-mono text-[11px] text-[#8d98a8]">{eta || (cloud.phase === "rendering" ? "Calculating ETA…" : "")}</span>}',
    '      </div>',
    '      {isActive && cloud.phase !== "uploading" && <div className="mt-1.5 text-[11px] text-[#8d98a8]">Rendering runs on the server. You can close the app or lock your phone and return later to download.</div>}',
    '      {isActive && cloud.phase === "uploading" && <div className="mt-1.5 text-[11px] text-[#8d98a8]">Keep this screen open until upload finishes; rendering then continues on the server.</div>}',
    '      <div className="mt-3 flex flex-wrap items-center gap-2">',
    '        {isDone && <button type="button" onClick={onDownload} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-black hover:bg-emerald-400"><Download className="h-3.5 w-3.5" />Download MP4</button>}',
    '        {isActive && <button type="button" onClick={onCancel} className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#ff7a66] px-3 py-1.5 text-xs font-bold text-black hover:bg-[#ff9483]">Cancel export</button>}',
    '        {isFailed && cloud.jobId && onRetry && !String(cloud.message).includes("not available in this browser session") && (',
    '          <button type="button" onClick={() => onRetry(cloud.jobId)} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#ffb224] px-3 py-1.5 text-xs font-semibold text-[#ffb224] hover:bg-[#ffb224]/10"><RotateCcw className="h-3.5 w-3.5" />Retry saved render</button>',
    '        )}',
    '      </div>',
    '    </div>',
    '  );',
    '}',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(root, 'src/components/ServerExportCard.tsx'), cardCode);

  const appPath4 = path.join(root, 'src/App.tsx');
  let app4 = fs.readFileSync(appPath4, 'utf8');
  if (!app4.includes('  History,\n')) {
    app4 = app4.replace('  FolderKanban,\n', '  FolderKanban,\n  History,\n');
  }
  if (!app4.includes("from './components/ServerExportCard'")) {
    app4 = app4.replace(
      "import { SmartMatchPanel } from './components/SmartMatchPanel';",
      "import { SmartMatchPanel } from './components/SmartMatchPanel';\nimport { ServerExportCard } from './components/ServerExportCard';"
    );
  }
  if (!app4.includes('formatEta,')) {
    app4 = app4.replace('  getCloudJob,\n', '  getCloudJob,\n  formatEta,\n');
  }
  if (!app4.includes('const [desktopRendersOpen, setDesktopRendersOpen]')) {
    app4 = app4.replace(
      "  const [cloudHistoryError, setCloudHistoryError] = useState('');",
      "  const [cloudHistoryError, setCloudHistoryError] = useState('');\n  const [desktopRendersOpen, setDesktopRendersOpen] = useState(false);\n  const cloudPhaseRef = useRef(cloud.phase);\n  cloudPhaseRef.current = cloud.phase;"
    );
  }
  // Automatically reattach to active server job if reopened without localStorage jobId
  app4 = app4.replace(
    '      setCloudHistory(await getCloudJobs(cloudCfg));',
    '      const list = await getCloudJobs(cloudCfg);\n      setCloudHistory(list);\n      if (cloudPhaseRef.current === "idle") {\n        const active = list.find((j) => j.state === "rendering" || j.state === "queued");\n        if (active) {\n          saveJob(active.id);\n          setCloud({ ...CLOUD_IDLE, phase: active.state as any, progress: active.progress || 0, message: active.message || "", jobId: active.id, size: active.size || 0, etaSeconds: active.etaSeconds ?? null });\n        }\n      }'
  );
  // Poll history periodically while any queued/rendering job is active
  if (!app4.includes('Poll cloudHistory while any job is active')) {
    app4 = app4.replace(
      '  useEffect(() => { void refreshCloudHistory(); }, [refreshCloudHistory]);',
      '  useEffect(() => { void refreshCloudHistory(); }, [refreshCloudHistory]);\n  // Poll cloudHistory while any job is active\n  useEffect(() => {\n    if (!cloudHistory.some((j) => j.state === "queued" || j.state === "rendering")) return;\n    const t = window.setInterval(() => { void refreshCloudHistory(); }, 5000);\n    return () => window.clearInterval(t);\n  }, [cloudHistory, refreshCloudHistory]);'
    );
  }
  // Desktop header button + ServerExportCard + Desktop history panel
  if (!app4.includes('Server renders{cloudHistory.length')) {
    app4 = app4.replace(
      `            <button
              type="button"
              disabled={controlsDisabled || !hasVisualContent}
              onClick={startMp4Export}
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#ffb224] bg-[#ffb224] px-4 py-2 text-xs font-bold text-[#1a1200] hover:bg-[#ffc14a] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Film className="h-3.5 w-3.5" />
              Create video (MP4)
            </button>`,
      `            <button
              type="button"
              onClick={() => { setDesktopRendersOpen((v) => !v); void refreshCloudHistory(); }}
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-2 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8] whitespace-nowrap shrink-0"
            >
              <History className="h-3.5 w-3.5 text-[#ffb224]" />
              Server renders{cloudHistory.length > 0 ? \` (\${cloudHistory.length})\` : ''}
            </button>

            <button
              type="button"
              disabled={controlsDisabled || !hasVisualContent || cloud.phase === 'uploading'}
              onClick={startMp4Export}
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#ffb224] bg-[#ffb224] px-4 py-2 text-xs font-bold text-[#1a1200] hover:bg-[#ffc14a] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Film className="h-3.5 w-3.5" />
              {cloud.phase === 'uploading' ? 'Uploading…' : 'Create video (MP4)'}
            </button>`
    );
  }
  if (!app4.includes('desktopRendersOpen &&')) {
    const target = '        {/* Crash recovery banner if previous session ended with unsaved changes */}';
    const banner = [
      '        {!mobileViewMode && cloud.phase !== "idle" && (',
      '          <ServerExportCard cloud={cloud} onCancel={handleCloudCancel} onDownload={handleCloudDownload} onRetry={handleCloudHistoryRetry} onForget={handleCloudForget} />',
      '        )}',
      '        {!mobileViewMode && desktopRendersOpen && (',
      '          <section className="rounded-[10px] border border-[#2a313c] bg-[#161a21] p-4">',
      '            <div className="flex flex-wrap items-center justify-between gap-2">',
      '              <div><h2 className="text-xs font-semibold uppercase tracking-wider text-[#8d98a8]">Server Render Queue &amp; Completed Downloads</h2><p className="mt-0.5 text-[11px] text-[#8d98a8]">Completed MP4 videos stay on the server until deleted.</p></div>',
      '              <div className="flex items-center gap-2">',
      '                <button type="button" onClick={() => void refreshCloudHistory()} className="rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-3 py-1 text-xs font-medium text-[#edf0f5]">Refresh</button>',
      '                <button type="button" onClick={() => setDesktopRendersOpen(false)} className="rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs text-[#8d98a8]">Close</button>',
      '              </div>',
      '            </div>',
      '            {cloudHistoryLoading && <div className="mt-3 text-xs text-[#8d98a8]">Loading server renders…</div>}',
      '            {cloudHistoryError && <div className="mt-3 text-xs text-[#ff9a88]">{cloudHistoryError}</div>}',
      '            <div className="mt-3 grid gap-2 md:grid-cols-2">',
      '              {cloudHistory.map((job) => {',
      '                const jobPct = job.state === "done" && job.downloadable ? 100 : (job.state === "failed" || job.state === "cancelled") ? 0 : Math.min(99, Math.max(1, Math.round((job.progress || 0) * 100)));',
      '                const jobEta = formatEta(job.etaSeconds);',
      '                return (',
      '                  <div key={job.id} className="rounded-[8px] border border-[#2a313c] bg-[#10141b] p-3">',
      '                    <div className="flex items-center justify-between gap-2"><div className="truncate text-xs font-bold text-white">{job.title || "Untitled video"}</div><span className="shrink-0 font-mono text-[11px] font-bold text-[#ffb224]">{jobPct}%</span></div>',
      '                    <div className="mt-1 text-[11px] text-[#8d98a8]">{job.width && job.height ? (job.width + "×" + job.height) : "Pending"} · {job.fps ? (job.fps + " fps · ") : ""}{job.size ? ((job.size / 1048576).toFixed(1) + " MB") : job.state}{jobEta ? (" · " + jobEta) : ""}</div>',
      '                    {job.message && <div className="mt-1 truncate text-[11px] text-[#aab3c1]">{job.message}</div>}',
      '                    <div className="mt-2 flex flex-wrap gap-2">',
      '                      {job.downloadable && <button type="button" onClick={() => handleCloudHistoryDownload(job.id)} className="inline-flex items-center gap-1 rounded-[6px] bg-[#ffb224] px-3 py-1.5 text-xs font-bold text-[#1a1200]"><Download className="h-3.5 w-3.5" />Download MP4</button>}',
      '                      {job.state === "failed" && <button type="button" onClick={() => void handleCloudHistoryRetry(job.id)} className="rounded-[6px] border border-[#ffb224] px-3 py-1.5 text-xs font-semibold text-[#ffb224]">Retry saved render</button>}',
      '                      <button type="button" onClick={() => void handleCloudHistoryDelete(job.id)} className="rounded-[6px] border border-[#5b3030] px-3 py-1.5 text-xs font-semibold text-[#ff9a88]">Delete</button>',
      '                    </div>',
      '                  </div>',
      '                );',
      '              })}',
      '              {!cloudHistoryLoading && cloudHistory.length === 0 && <div className="rounded-[8px] border border-dashed border-[#2a313c] p-3 text-xs text-[#8d98a8]">No server renders saved yet.</div>}',
      '            </div>',
      '          </section>',
      '        )}',
      ''
    ].join('\n');
    app4 = app4.replace(target, banner + target);
  }
  fs.writeFileSync(appPath4, app4);

  // MobileStudioView: add live top-bar status pill and use ServerExportCard cleanly inside Export sheet
  const mobPath4 = path.join(root, 'src/components/MobileStudioView.tsx');
  let mob4 = fs.readFileSync(mobPath4, 'utf8');
  if (!mob4.includes('getDisplayPercent')) {
    mob4 = mob4.replace(
      "import type { CloudCfg, CloudState, CloudJobSummary } from '../lib/cloudRender';",
      "import { formatEta, getDisplayPercent, type CloudCfg, type CloudState, type CloudJobSummary } from '../lib/cloudRender';\nimport { ServerExportCard } from './ServerExportCard';"
    );
  }
  if (!mob4.includes('getDisplayPercent(p.cloud)')) {
    mob4 = mob4.replace(
      "        <button\n          type=\"button\"\n          onClick={() => setSheet('export')}",
      "        {p.cloud.phase !== 'idle' && (\n          <button\n            type=\"button\"\n            onClick={() => setSheet('export')}\n            className={`flex h-9 items-center gap-1 rounded-full border px-3 text-xs font-bold tabular-nums ${p.cloud.phase === 'done' ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300' : p.cloud.phase === 'failed' ? 'border-[#ff7a66]/60 bg-[#ff7a66]/15 text-[#ff9a88]' : 'border-[#ffb224]/60 bg-[#ffb224]/15 text-[#ffb224]'}`}\n          >\n            {p.cloud.phase === 'done' ? 'MP4 Ready' : p.cloud.phase === 'failed' ? 'Export Failed' : p.cloud.phase === 'cancelled' ? 'Cancelled' : `${getDisplayPercent(p.cloud)}%`}\n          </button>\n        )}\n        <button\n          type=\"button\"\n          onClick={() => setSheet('export')}"
    );
  }
  // Replace old Server render progress block + redundant lower progress bar with clean ServerExportCard
  const oldProgressStart = "        {p.cloud.phase !== 'idle' && (\n          <div className=\"mx-4 mb-3 rounded-xl border border-[#35404d]";
  const oldProgressEnd = "          </div>\n        )}\n";
  const opStartIdx = mob4.indexOf(oldProgressStart);
  if (opStartIdx >= 0) {
    const opEndIdx = mob4.indexOf(oldProgressEnd, opStartIdx);
    if (opEndIdx > opStartIdx) {
      mob4 = mob4.slice(0, opStartIdx) +
        "        <div className=\"mb-3\"><ServerExportCard compact cloud={p.cloud} onCancel={p.onCloudCancel} onDownload={p.onCloudDownload} onRetry={p.onRetryCloudHistory} onForget={p.onCloudForget} /></div>\n" +
        mob4.slice(opEndIdx + oldProgressEnd.length);
    }
  }
  // Also clamp Settings history percentage to 1-99% while active and show ETA
  mob4 = mob4.replace(
    '{job.state === "rendering" || job.state === "queued" ? (" · " + Math.round(job.progress * 100) + "%") : ""}',
    '{job.state === "rendering" || job.state === "queued" ? (" · " + Math.min(99, Math.max(1, Math.round((job.progress || 0) * 100))) + "%" + (formatEta(job.etaSeconds) ? " · " + formatEta(job.etaSeconds) : "")) : ""}'
  );
  fs.writeFileSync(mobPath4, mob4);
}

console.log('Added cloud render history and accelerated saved-project media hydration; asset reuse, ETA and thumbnail caching.');
