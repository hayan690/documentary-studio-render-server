import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('App source directory is required.');

const cloudPath = path.join(root, 'src/lib/cloudRender.ts');
let cloud = fs.readFileSync(cloudPath, 'utf8');
const cfgOld = "return { url: String(v.url || ''), token: String(v.token || '') };";
const cfgNew = "const onRailway = typeof window !== 'undefined' && window.location.hostname.endsWith('.up.railway.app');\n    return { url: onRailway ? window.location.origin : String(v.url || ''), token: String(v.token || '') };";
if (!cloud.includes(cfgOld)) throw new Error('Could not find cloud config default to patch.');
cloud = cloud.replace(cfgOld, cfgNew);
fs.writeFileSync(cloudPath, cloud);

const appPath = path.join(root, 'src/App.tsx');
let app = fs.readFileSync(appPath, 'utf8');
const downloadPattern = /  const handleCloudDownload = \(\) => \{[\s\S]*?\n  \};\n  const handleCloudForget/;
if (!downloadPattern.test(app)) throw new Error('Could not find cloud download handler to patch.');
const downloadNew = [
  '  const handleCloudDownload = async () => {',
  '    if (!cloud.jobId) return;',
  '    try {',
  '      let server = cloudCfg.url.trim();',
  "      while (server.endsWith('/')) server = server.slice(0, -1);",
  '      const headers: Record<string, string> = {};',
  "      if (cloudCfg.token) headers['X-Token'] = cloudCfg.token;",
  "      const response = await fetch(server + '/api/render/jobs/' + cloud.jobId + '/result', { headers });",
  "      if (!response.ok) throw new Error('Download failed (' + response.status + ').');",
  '      const blob = await response.blob();',
  "      downloadBlob('documentary-' + cloud.jobId.slice(0, 6) + '.mp4', blob);",
  "      say('Video downloaded.');",
  '    } catch (error) {',
  "      say(error instanceof Error ? error.message : 'Video download failed.', true);",
  '    }',
  '  };',
  '  const handleCloudForget',
].join('\n');
app = app.replace(downloadPattern, downloadNew);

const exportMarker = '  const startMp4Export = async () => {\n    if (playing || exporting) return;';
const exportReplacement = '  const startMp4Export = async () => {\n    if (cloudCfg.url.trim()) {\n      await handleCloudRender();\n      return;\n    }\n    if (playing || exporting) return;';
if (!app.includes(exportMarker)) throw new Error('Could not find main MP4 export handler to route to server.');
app = app.replace(exportMarker, exportReplacement);
app = app.replace('  cloudResultUrl,\n', '');
fs.writeFileSync(appPath, app);

const mobilePath = path.join(root, 'src/components/MobileStudioView.tsx');
let mobile = fs.readFileSync(mobilePath, 'utf8');
mobile = mobile.replace('placeholder="Server password (token), if you set one"', 'placeholder="Railway RENDER_TOKEN (required)"');
fs.writeFileSync(mobilePath, mobile);

console.log('Patched app: Railway same-origin default, server-first export, authenticated MP4 download.');
