/**
 * Client side of "Render on server".
 * Uploads the project (small pictures, audio, a JSON description) to the render server,
 * which renders it with the same drawing code and FFmpeg, and later returns the MP4.
 */
import type { TimelineClip } from './renderer';

export interface CloudCfg {
  url: string;
  token: string;
}
export type CloudPhase = 'idle' | 'uploading' | 'queued' | 'rendering' | 'done' | 'failed' | 'cancelled';
export interface CloudState {
  phase: CloudPhase;
  progress: number;
  message: string;
  jobId: string;
  size: number;
}
export const CLOUD_IDLE: CloudState = { phase: 'idle', progress: 0, message: '', jobId: '', size: 0 };

const CFG_KEY = 'docstudio.cloudCfg';
const JOB_KEY = 'docstudio.cloudJob';

export function loadCloudCfg(): CloudCfg {
  try {
    const v = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
    return { url: String(v.url || ''), token: String(v.token || '') };
  } catch {
    return { url: '', token: '' };
  }
}
export function saveCloudCfg(cfg: CloudCfg): void {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
  } catch {
    /* ignore */
  }
}
export function loadSavedJob(): { id: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(JOB_KEY) || 'null');
    return v && v.id ? v : null;
  } catch {
    return null;
  }
}
export function saveJob(id: string | null): void {
  try {
    if (id) localStorage.setItem(JOB_KEY, JSON.stringify({ id }));
    else localStorage.removeItem(JOB_KEY);
  } catch {
    /* ignore */
  }
}

const base = (cfg: CloudCfg) => cfg.url.trim().replace(/\/+$/, '');
const hdr = (cfg: CloudCfg): Record<string, string> => (cfg.token ? { 'X-Token': cfg.token } : {});

export async function cloudHealth(cfg: CloudCfg): Promise<string> {
  const r = await fetch(`${base(cfg)}/api/health`);
  if (!r.ok) throw new Error(`Server answered ${r.status}`);
  const d = await r.json();
  if (!d.render) throw new Error('That address is not a render server.');
  // token check
  const t = await fetch(`${base(cfg)}/api/render/jobs/0000000000000000`, { headers: hdr(cfg) });
  if (t.status === 401) throw new Error('The password (token) is wrong.');
  return `Connected. ${d.workers} worker${d.workers === 1 ? '' : 's'}.`;
}

export async function getCloudJob(cfg: CloudCfg, id: string): Promise<CloudState> {
  const r = await fetch(`${base(cfg)}/api/render/jobs/${id}`, { headers: hdr(cfg) });
  if (r.status === 404) return { ...CLOUD_IDLE, phase: 'failed', jobId: id, message: 'The server no longer has this job (it expires after a day).' };
  if (!r.ok) throw new Error(`Server answered ${r.status}`);
  const d = await r.json();
  const phase: CloudPhase = d.state === 'uploading' ? 'uploading' : d.state;
  return {
    phase,
    progress: d.progress || 0,
    message: d.state === 'queued' && d.queue > 1 ? `Waiting in line (${d.queue})` : d.message || '',
    jobId: id,
    size: d.size || 0,
  };
}

export const cloudResultUrl = (cfg: CloudCfg, id: string) =>
  `${base(cfg)}/api/render/jobs/${id}/result${cfg.token ? `?token=${encodeURIComponent(cfg.token)}` : ''}`;

export async function cancelCloudJob(cfg: CloudCfg, id: string): Promise<void> {
  await fetch(`${base(cfg)}/api/render/jobs/${id}`, { method: 'DELETE', headers: hdr(cfg) }).catch(() => {});
}

function put(cfg: CloudCfg, path: string, body: Blob | string, onBytes: (n: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `${base(cfg)}${path}`);
    for (const [k, v] of Object.entries(hdr(cfg))) x.setRequestHeader(k, v);
    let last = 0;
    x.upload.onprogress = (e) => {
      onBytes(e.loaded - last);
      last = e.loaded;
    };
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) {
        const size = body instanceof Blob ? body.size : body.length;
        onBytes(size - last);
        resolve();
      } else reject(new Error(`Upload failed (${x.status}) ${x.responseText.slice(0, 120)}`));
    };
    x.onerror = () => reject(new Error('Network error while uploading.'));
    x.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
    signal.addEventListener('abort', () => x.abort(), { once: true });
    x.send(body);
  });
}

async function putRetry(cfg: CloudCfg, path: string, body: Blob | string, onBytes: (n: number) => void, signal: AbortSignal) {
  let err: unknown;
  for (let i = 0; i < 4; i++) {
    let sent = 0;
    try {
      await put(cfg, path, body, (n) => { sent += n; onBytes(n); }, signal);
      return;
    } catch (e) {
      err = e;
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      onBytes(-sent);
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw err;
}

/** Make big pictures smaller before sending (the app itself never uses more than 1920 px). */
async function lighten(file: Blob): Promise<Blob> {
  if (file.size <= 1_500_000) return file;
  try {
    let bm = await createImageBitmap(file);
    const big = Math.max(bm.width, bm.height);
    if (big > 1920) {
      const k = 1920 / big;
      const sm = await createImageBitmap(bm, { resizeWidth: Math.round(bm.width * k), resizeHeight: Math.round(bm.height * k), resizeQuality: 'high' });
      bm.close();
      bm = sm;
    }
    const c = document.createElement('canvas');
    c.width = bm.width;
    c.height = bm.height;
    c.getContext('2d')!.drawImage(bm, 0, 0);
    bm.close();
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

export interface CloudSubmitParams {
  width: number;
  height: number;
  fps: number;
  masterClockMs: number;
  frameCount: number;
  clips: TimelineClip[];
  voice: { file: Blob; name: string } | null;
  music: { file: Blob; name: string } | null;
  sfxFiles: Record<string, Blob>;
  rest: Record<string, unknown>; // motionClips, cues, voiceClips, musicClips, sfxClips, mutes, ducking, motion, fill, showSubs, subtitleStyle
}

export async function submitCloudJob(
  cfg: CloudCfg,
  p: CloudSubmitParams,
  onProgress: (ratio: number, message: string) => void,
  signal: AbortSignal
): Promise<string> {
  const r = await fetch(`${base(cfg)}/api/render/jobs`, { method: 'POST', headers: hdr(cfg), signal });
  if (r.status === 401) throw new Error('The server password (token) is wrong.');
  if (!r.ok) throw new Error(`Could not start a job (${r.status}).`);
  const { id } = (await r.json()) as { id: string };
  saveJob(id);

  type Item = { name: string; blob: () => Promise<Blob>; size: number };
  const items: Item[] = [];
  const seen = new Set<string>();
  for (const c of p.clips) {
    const name = `img_${c.img.id}`;
    if (seen.has(name)) continue;
    seen.add(name);
    const f = c.img.file as Blob;
    items.push({ name, blob: () => lighten(f), size: Math.min(f.size, 700_000) });
  }
  if (p.voice) items.push({ name: 'voice', blob: async () => p.voice!.file, size: p.voice.file.size });
  if (p.music) items.push({ name: 'music', blob: async () => p.music!.file, size: p.music.file.size });
  const sfxMap: Record<string, string> = {};
  let i = 0;
  for (const [name, blob] of Object.entries(p.sfxFiles)) {
    const fn = `sfx_${i++}`;
    sfxMap[name] = fn;
    items.push({ name: fn, blob: async () => blob, size: blob.size });
  }
  const totalBytes = Math.max(1, items.reduce((a, b) => a + b.size, 0));
  let sent = 0;
  const bump = (n: number) => {
    sent += n;
    onProgress(Math.min(0.99, Math.max(0, sent / totalBytes)), `Uploading ${(Math.max(0, sent) / 1048576).toFixed(0)} of ~${(totalBytes / 1048576).toFixed(0)} MB`);
  };

  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      const it = items[cursor++];
      const blob = await it.blob();
      const before = it.size;
      // correct the estimate for this item once the real size is known
      await putRetry(cfg, `/api/render/jobs/${id}/assets/${it.name}`, blob, bump, signal);
      void before;
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  const spec = {
    width: p.width,
    height: p.height,
    fps: p.fps,
    masterClockMs: p.masterClockMs,
    frameCount: p.frameCount,
    clips: p.clips.map((c) => ({
      id: c.id,
      tMs: c.tMs,
      endMs: c.endMs,
      imgFile: `img_${c.img.id}`,
      in: c.in,
      out: c.out,
      sfx: c.sfx,
      cameraMode: c.cameraMode,
      cameraKeyframes: c.cameraKeyframes,
      cameraShake: c.cameraShake,
      adjustments: c.adjustments,
    })),
    voice: p.voice ? { file: 'voice', name: p.voice.name } : null,
    music: p.music ? { file: 'music', name: p.music.name } : null,
    sfxFiles: sfxMap,
    ...p.rest,
  };
  await putRetry(cfg, `/api/render/jobs/${id}/spec`, JSON.stringify(spec), () => {}, signal);
  const s = await fetch(`${base(cfg)}/api/render/jobs/${id}/start`, { method: 'POST', headers: hdr(cfg), signal });
  if (!s.ok) throw new Error(`Could not start rendering (${s.status}).`);
  return id;
}
