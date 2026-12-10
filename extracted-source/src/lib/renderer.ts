import type {
  AudioAsset,
  AudioClip,
  CameraKeyframe,
  Cue,
  ImageAdjustments,
  ImageAsset,
  MotionGraphicClip,
  PlanEntry,
  SfxClip,
  SubtitleStyle,
  TimelineClip,
  TimingMode,
  TransitionChoice,
  TransitionId,
  VideoClip,
  ZoomMotion,
} from '../types/studio';
import { drawMotionGraphicsFrame } from './motionGraphics';

export const TRANSITIONS: Record<TransitionId, string> = {
  cross: 'Smooth crossfade',
  fade: 'Fade through black',
  dissolveWarm: 'Warm film dissolve',
  wipeLeft: 'Wipe left',
  wipeRight: 'Wipe right',
  wipeUp: 'Wipe up',
  iris: 'Cinematic iris',
  zoomIn: 'Zoom in crossfade',
  zoomOut: 'Zoom out crossfade',
  left: 'Slide left',
  right: 'Slide right',
  up: 'Slide up',
  blur: 'Soft defocus',
  none: 'Hard cut',
};

export const CAMERA_MOTION_LABELS: Record<ZoomMotion, string> = {
  alt: 'Alternate: zoom in, then out',
  in: 'Zoom in',
  out: 'Zoom out',
  panLeft: 'Pan left',
  panRight: 'Pan right',
  panUp: 'Pan up',
  panDown: 'Pan down',
  kenBurns: 'Ken Burns (diagonal)',
  pushIn: 'Dramatic push-in',
  pullBack: 'Cinematic pull-back',
  shake: 'Gentle handheld shake',
  none: 'Static (no motion)',
};

export const DEFAULT_IMAGE_ADJUSTMENTS: ImageAdjustments = {
  cropX: 0,
  cropY: 0,
  scale: 1,
  rotationDeg: 0,
  opacity: 1,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  temperature: 0,
  sharpness: 0,
  blur: 0,
  vignette: 0,
};

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  fontFamily: 'Plus Jakarta Sans',
  fontSize: 40,
  fontWeight: '700',
  color: '#ffffff',
  highlightColor: '#ffb224',
  outlineColor: '#000000',
  outlineWidth: 7,
  shadowColor: '#000000',
  shadowBlur: 4,
  shadowOffsetY: 2,
  backgroundColor: '#000000',
  backgroundOpacity: 0,
  backgroundRadius: 8,
  position: 'bottom',
  marginY: 10,
  animation: 'none',
  wordHighlight: 'none',
};

export function hasCustomImageAdjustments(adj?: ImageAdjustments): boolean {
  if (!adj) return false;
  return (
    adj.cropX !== 0 ||
    adj.cropY !== 0 ||
    adj.scale !== 1 ||
    adj.rotationDeg !== 0 ||
    adj.opacity !== 1 ||
    adj.brightness !== 100 ||
    adj.contrast !== 100 ||
    adj.saturation !== 100 ||
    adj.temperature !== 0 ||
    adj.sharpness !== 0 ||
    adj.blur !== 0 ||
    adj.vignette !== 0
  );
}

let uidCounter = 1;
export function nextImageId(): string {
  return `img_${Date.now()}_${uidCounter++}`;
}
export function nextClipId(prefix = 'clip'): string {
  return `${prefix}_${Date.now()}_${uidCounter++}`;
}

async function decodeBlob(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob);
  } catch {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = (err) => reject(err);
        el.src = url;
      });
      return await createImageBitmap(img);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

async function shrink(bm: ImageBitmap, maxSide: number): Promise<ImageBitmap> {
  const big = Math.max(bm.width, bm.height);
  if (big <= maxSide) return bm;
  const small = await createImageBitmap(bm, {
    resizeWidth: Math.max(1, Math.round((bm.width * maxSide) / big)),
    resizeHeight: Math.max(1, Math.round((bm.height * maxSide) / big)),
    resizeQuality: 'high',
  });
  bm.close();
  return small;
}

/*
 * Memory plan: every image keeps only a small bitmap (`bm`, 512 px) in memory.
 * Full-size pictures (up to 1920 px) are decoded from the original file only when
 * a scene is close to the playhead, and a small cache closes the oldest ones.
 * This is what lets hundreds of images load on a phone.
 */
const FULL_MAX_SIDE = 1920;
const FULL_CAP = 14;
const fullCache = new Map<string, ImageBitmap>();
const fullPending = new Map<string, Promise<void>>();

export function dropFull(id: string): void {
  const b = fullCache.get(id);
  if (b) {
    b.close();
    fullCache.delete(id);
  }
}

export async function ensureFull(img: ImageAsset): Promise<boolean> {
  const hit = fullCache.get(img.id);
  if (hit) {
    fullCache.delete(img.id);
    fullCache.set(img.id, hit);
    return false;
  }
  let p = fullPending.get(img.id);
  if (!p) {
    p = (async () => {
      try {
        const bm = await shrink(await decodeBlob(img.file), FULL_MAX_SIDE);
        fullCache.set(img.id, bm);
        while (fullCache.size > FULL_CAP) {
          const k = fullCache.keys().next().value as string;
          fullCache.get(k)?.close();
          fullCache.delete(k);
        }
      } catch {
        /* keep the small preview if the file cannot be decoded again */
      }
    })().finally(() => fullPending.delete(img.id));
    fullPending.set(img.id, p);
  }
  await p;
  return true;
}

/** Make sure full-size pictures are ready for scenes near `ms`. Returns true if something new loaded. */
export async function prefetchClips(clips: TimelineClip[], ms: number, windowMs = 1500): Promise<boolean> {
  let any = false;
  for (const c of clips) {
    if (ms >= c.tMs - windowMs && ms <= c.endMs + windowMs) {
      if (await ensureFull(c.img)) any = true;
    }
  }
  return any;
}

const pickBm = (img: ImageAsset): ImageBitmap => fullCache.get(img.id) || img.bm;

let blankBm: ImageBitmap | null = null;
/** A 1x1 stand-in picture used until the real small preview of an image is ready. */
export async function getBlankBitmap(): Promise<ImageBitmap> {
  if (!blankBm) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 9;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1b2029';
    g.fillRect(0, 0, 16, 9);
    blankBm = await createImageBitmap(c);
  }
  return blankBm;
}

export async function loadImageAsset(
  blob: Blob,
  name: string,
  existingId?: string
): Promise<ImageAsset> {
  if (existingId) dropFull(existingId);
  // Decode and shrink in one step: the browser can read a JPEG at reduced size, which is much faster
  // than decoding the whole photo first.
  let bm: ImageBitmap;
  try {
    bm = await createImageBitmap(blob, { resizeWidth: 512, resizeQuality: 'low' });
  } catch {
    bm = await shrink(await decodeBlob(blob), 512);
  }

  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = 128;
  thumbCanvas.height = 80;
  const ctx = thumbCanvas.getContext('2d')!;
  const k = Math.max(128 / bm.width, 80 / bm.height);
  ctx.drawImage(
    bm,
    (128 - bm.width * k) / 2,
    (80 - bm.height * k) / 2,
    bm.width * k,
    bm.height * k
  );

  return {
    id: existingId || nextImageId(),
    bm,
    name,
    file: blob,
    thumb: thumbCanvas.toDataURL('image/jpeg', 0.72),
    prompt: null,
    cue: null,
    conf: null,
    reason: '',
    by: '',
  };
}

export async function resizeImageForClaude(
  asset: ImageAsset
): Promise<{ mimeType: 'image/jpeg'; base64: string }> {
  const k = Math.min(1, 512 / Math.max(asset.bm.width, asset.bm.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(asset.bm.width * k));
  c.height = Math.max(1, Math.round(asset.bm.height * k));
  const ctx = c.getContext('2d')!;
  ctx.drawImage(asset.bm, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL('image/jpeg', 0.8);
  const idx = dataUrl.indexOf('base64,');
  return {
    mimeType: 'image/jpeg',
    base64: idx >= 0 ? dataUrl.slice(idx + 7) : dataUrl,
  };
}

export async function createSampleAssets(): Promise<ImageAsset[]> {
  const looks: Array<[string, string, string]> = [
    ['#0b7a75', '#12324a', 'Sample 1'],
    ['#b4531f', '#3a1c3f', 'Sample 2'],
    ['#2f5fb3', '#0d2b24', 'Sample 3'],
  ];
  const made: ImageAsset[] = [];
  for (const [a, b, label] of looks) {
    const c = document.createElement('canvas');
    c.width = 1280;
    c.height = 720;
    const x = c.getContext('2d')!;
    const gr = x.createLinearGradient(0, 0, 1280, 720);
    gr.addColorStop(0, a);
    gr.addColorStop(1, b);
    x.fillStyle = gr;
    x.fillRect(0, 0, 1280, 720);
    x.fillStyle = '#fff';
    x.font = '700 96px system-ui,sans-serif';
    x.textAlign = 'center';
    x.fillText(label, 640, 360);
    const blob = await new Promise<Blob>((resolve) =>
      c.toBlob((res) => resolve(res || new Blob()), 'image/png')
    );
    made.push(await loadImageAsset(blob, label));
  }
  return made;
}

export function getMasterClockDurationMs(params: {
  voiceAsset: AudioAsset | null;
  voiceClips: AudioClip[];
  musicClips: AudioClip[];
  sfxClips: SfxClip[];
  videoClips: VideoClip[];
  motionClips?: MotionGraphicClip[];
  cues: Cue[];
  imagesCount: number;
}): number {
  const {
    voiceAsset,
    voiceClips,
    musicClips,
    sfxClips,
    videoClips,
    motionClips,
    cues,
    imagesCount,
  } = params;
  const maxMotionEnd = (motionClips || []).reduce((m, c) => Math.max(m, c.endMs), 0);
  if (voiceAsset) {
    const maxVoiceEnd = voiceClips.reduce((m, c) => Math.max(m, c.endMs), voiceAsset.durationMs);
    const maxVideoEnd = videoClips.reduce((m, c) => Math.max(m, c.endMs), 0);
    return Math.max(voiceAsset.durationMs, maxVoiceEnd, maxVideoEnd, maxMotionEnd);
  }
  const maxClipEnd = Math.max(
    0,
    ...videoClips.map((c) => c.endMs),
    ...musicClips.map((c) => c.endMs),
    ...sfxClips.map((c) => c.endMs),
    maxMotionEnd
  );
  if (maxClipEnd > 0) return maxClipEnd;
  if (cues.length) return cues[cues.length - 1].endMs + 500;
  return Math.max(1000, imagesCount * 3000);
}

export function computeStartTimesMs(
  images: ImageAsset[],
  cues: Cue[],
  durMs: number,
  mode: TimingMode,
  plan: PlanEntry[] | null
): number[] {
  if (plan) return plan.map((x) => Math.round(x.tMs));
  const n = images.length;
  if (!n) return [];
  let pts = cues.map((c) => c.startMs).filter((s) => s < durMs);
  pts = pts.length ? [0, ...pts.slice(1)] : [0];
  if (mode === 'line' && cues.length) return pts;

  if (n < pts.length) {
    const out = [0];
    let from = 1;
    for (let i = 1; i < n; i++) {
      const want = Math.round((durMs * i) / n);
      const last = pts.length - (n - i);
      let best = from;
      for (let j = from; j <= last; j++) {
        if (Math.abs(pts[j] - want) < Math.abs(pts[best] - want)) best = j;
      }
      out.push(pts[best]);
      from = best + 1;
    }
    return out;
  }

  const parts = pts.map(() => 1);
  const len = (i: number) => (i + 1 < pts.length ? pts[i + 1] : durMs) - pts[i];
  for (let extra = n - pts.length; extra > 0; extra--) {
    let b = 0;
    for (let i = 1; i < pts.length; i++) {
      if (len(i) / parts[i] > len(b) / parts[b]) b = i;
    }
    parts[b]++;
  }
  return pts.flatMap((p, i) =>
    Array.from({ length: parts[i] }, (_, k) => Math.round(p + (len(i) * k) / parts[i]))
  );
}

export function pickFromPool<T>(choice: T | 'mix', i: number, pool: T[]): T {
  return choice === 'mix' ? pool[i % pool.length] : choice;
}

export function buildAutoVideoClips(params: {
  images: ImageAsset[];
  cues: Cue[];
  durMs: number;
  mode: TimingMode;
  plan: PlanEntry[] | null;
  allIn: TransitionChoice;
  allOut: TransitionChoice;
}): VideoClip[] {
  const { images, cues, durMs, mode, plan, allIn, allOut } = params;
  if (!images.length) return [];
  const imageById = new Map(images.map((m) => [m.id, m]));
  const nonNoneTransitions = (Object.keys(TRANSITIONS) as TransitionId[]).filter((k) => k !== 'none');

  const entries: Array<{ startMs: number; imgId: string }> = plan
    ? plan.filter((p) => imageById.has(p.imgId)).map((p) => ({ startMs: p.tMs, imgId: p.imgId }))
    : computeStartTimesMs(images, cues, durMs, mode, null).map((startMs, i) => ({
        startMs,
        imgId: images[i % images.length].id,
      }));

  return entries.map((entry, i) => {
    const nextStart = entries[i + 1] ? entries[i + 1].startMs : Math.max(entry.startMs + 500, durMs);
    return {
      id: nextClipId('vid'),
      imgId: entry.imgId,
      startMs: entry.startMs,
      endMs: Math.max(entry.startMs + 100, nextStart),
      in: pickFromPool<TransitionId>(allIn, i, nonNoneTransitions),
      out: pickFromPool<TransitionId>(allOut, i + 3, nonNoneTransitions),
    };
  });
}

export function resolveRenderClips(
  videoClips: VideoClip[],
  images: ImageAsset[],
  sfxClips: SfxClip[]
): TimelineClip[] {
  const imgMap = new Map(images.map((m) => [m.id, m]));
  const sorted = videoClips
    .filter((vc) => imgMap.has(vc.imgId))
    .slice()
    .sort((a, b) => a.startMs - b.startMs);

  return sorted.map((vc) => {
    const nearSfx = sfxClips.find((s) => Math.abs(s.startMs - vc.startMs) <= 40);
    return {
      id: vc.id,
      tMs: vc.startMs,
      endMs: vc.endMs,
      img: imgMap.get(vc.imgId)!,
      in: vc.in,
      out: vc.out,
      sfx: nearSfx ? nearSfx.sfxName : '',
      cameraMode: vc.cameraMode,
      cameraKeyframes: vc.cameraKeyframes,
      cameraShake: vc.cameraShake,
      adjustments: vc.adjustments,
    };
  });
}

/** Generate default start/end keyframes representing a named preset so users can tweak them manually */
export function buildPresetKeyframes(mode: ZoomMotion, clipIndex = 0): CameraKeyframe[] {
  const altIn = clipIndex % 2 === 0;
  let start = { zoom: 1, x: 0.5, y: 0.5 };
  let end = { zoom: 1.14, x: 0.5, y: 0.5 };

  switch (mode) {
    case 'none':
      start = { zoom: 1, x: 0.5, y: 0.5 };
      end = { zoom: 1, x: 0.5, y: 0.5 };
      break;
    case 'in':
      start = { zoom: 1, x: 0.5, y: 0.5 };
      end = { zoom: 1.14, x: 0.5, y: 0.5 };
      break;
    case 'out':
      start = { zoom: 1.14, x: 0.5, y: 0.5 };
      end = { zoom: 1, x: 0.5, y: 0.5 };
      break;
    case 'alt':
      start = { zoom: altIn ? 1 : 1.14, x: 0.5, y: 0.5 };
      end = { zoom: altIn ? 1.14 : 1, x: 0.5, y: 0.5 };
      break;
    case 'pushIn':
      start = { zoom: 1, x: 0.5, y: 0.5 };
      end = { zoom: 1.26, x: 0.5, y: 0.45 };
      break;
    case 'pullBack':
      start = { zoom: 1.26, x: 0.5, y: 0.45 };
      end = { zoom: 1, x: 0.5, y: 0.5 };
      break;
    case 'panLeft':
      start = { zoom: 1.15, x: 0.78, y: 0.5 };
      end = { zoom: 1.15, x: 0.22, y: 0.5 };
      break;
    case 'panRight':
      start = { zoom: 1.15, x: 0.22, y: 0.5 };
      end = { zoom: 1.15, x: 0.78, y: 0.5 };
      break;
    case 'panUp':
      start = { zoom: 1.15, x: 0.5, y: 0.78 };
      end = { zoom: 1.15, x: 0.5, y: 0.22 };
      break;
    case 'panDown':
      start = { zoom: 1.15, x: 0.5, y: 0.22 };
      end = { zoom: 1.15, x: 0.5, y: 0.78 };
      break;
    case 'kenBurns':
      start = altIn ? { zoom: 1.04, x: 0.35, y: 0.42 } : { zoom: 1.22, x: 0.65, y: 0.58 };
      end = altIn ? { zoom: 1.22, x: 0.65, y: 0.58 } : { zoom: 1.04, x: 0.35, y: 0.42 };
      break;
    case 'shake':
      start = { zoom: 1.08, x: 0.5, y: 0.5 };
      end = { zoom: 1.1, x: 0.5, y: 0.5 };
      break;
  }

  return [
    { id: nextClipId('kf'), t: 0, ...start },
    { id: nextClipId('kf'), t: 1, ...end },
  ];
}

function smoothstep(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

interface CameraPose {
  zoom: number;
  anchorX: number;
  anchorY: number;
  shakeDxRatio: number;
  shakeDyRatio: number;
}

function evaluateCameraPose(
  clip: TimelineClip,
  clipIndex: number,
  kNorm: number,
  timeMs: number,
  globalMotion: ZoomMotion
): CameraPose {
  const clampedK = Math.max(0, Math.min(1, kNorm));
  const mode = clip.cameraMode || globalMotion;

  let zoom = 1;
  let anchorX = 0.5;
  let anchorY = 0.5;

  if (
    (mode === 'custom' || (clip.cameraKeyframes && clip.cameraKeyframes.length >= 2)) &&
    clip.cameraKeyframes &&
    clip.cameraKeyframes.length >= 2
  ) {
    const sorted = clip.cameraKeyframes.slice().sort((a, b) => a.t - b.t);
    if (clampedK <= sorted[0].t) {
      zoom = sorted[0].zoom;
      anchorX = sorted[0].x;
      anchorY = sorted[0].y;
    } else if (clampedK >= sorted[sorted.length - 1].t) {
      const last = sorted[sorted.length - 1];
      zoom = last.zoom;
      anchorX = last.x;
      anchorY = last.y;
    } else {
      let idx = 0;
      for (let j = 0; j < sorted.length - 1; j++) {
        if (clampedK >= sorted[j].t && clampedK <= sorted[j + 1].t) {
          idx = j;
          break;
        }
      }
      const a = sorted[idx];
      const b = sorted[idx + 1];
      const span = Math.max(0.0001, b.t - a.t);
      const u = smoothstep((clampedK - a.t) / span);
      zoom = a.zoom + (b.zoom - a.zoom) * u;
      anchorX = a.x + (b.x - a.x) * u;
      anchorY = a.y + (b.y - a.y) * u;
    }
  } else {
    const resolvedMode: ZoomMotion = mode === 'custom' ? globalMotion : mode;
    const altIn = clipIndex % 2 === 0;
    const s = smoothstep(clampedK);

    switch (resolvedMode) {
      case 'none':
        zoom = 1;
        break;
      case 'in':
        zoom = 1 + 0.14 * clampedK;
        break;
      case 'out':
        zoom = 1.14 - 0.14 * clampedK;
        break;
      case 'alt':
        zoom = 1 + 0.14 * (altIn ? clampedK : 1 - clampedK);
        break;
      case 'pushIn':
        zoom = 1 + 0.25 * s;
        anchorY = 0.5 - 0.04 * s;
        break;
      case 'pullBack':
        zoom = 1.25 - 0.25 * s;
        anchorY = 0.46 + 0.04 * s;
        break;
      case 'panLeft':
        zoom = 1.15;
        anchorX = 0.8 - 0.6 * s;
        break;
      case 'panRight':
        zoom = 1.15;
        anchorX = 0.2 + 0.6 * s;
        break;
      case 'panUp':
        zoom = 1.15;
        anchorY = 0.8 - 0.6 * s;
        break;
      case 'panDown':
        zoom = 1.15;
        anchorY = 0.2 + 0.6 * s;
        break;
      case 'kenBurns':
        zoom = altIn ? 1.04 + 0.18 * s : 1.22 - 0.18 * s;
        anchorX = altIn ? 0.34 + 0.32 * s : 0.66 - 0.32 * s;
        anchorY = altIn ? 0.4 + 0.2 * s : 0.6 - 0.2 * s;
        break;
      case 'shake':
        zoom = 1.06;
        break;
    }
  }

  const shakeAmount =
    mode === 'shake'
      ? Math.max(0.45, clip.cameraShake ?? 0.55)
      : Math.max(0, clip.cameraShake ?? 0);

  let shakeDxRatio = 0;
  let shakeDyRatio = 0;
  if (shakeAmount > 0) {
    const tSec = timeMs / 1000;
    const phase = clipIndex * 1.7;
    shakeDxRatio =
      (Math.sin(tSec * 2.3 + phase) * 0.007 + Math.sin(tSec * 5.1 + phase * 0.7) * 0.003) *
      shakeAmount;
    shakeDyRatio =
      (Math.cos(tSec * 1.9 + phase) * 0.005 + Math.cos(tSec * 4.3 + phase * 1.2) * 0.0025) *
      shakeAmount;
    zoom = Math.max(zoom, 1 + 0.04 * shakeAmount);
  }

  return { zoom, anchorX, anchorY, shakeDxRatio, shakeDyRatio };
}

// Fast cache for sharpened offscreen canvases keyed by `${imgId}_${sharpness}`
const sharpenedCache = new Map<string, HTMLCanvasElement>();
const MAX_SHARPEN_CACHE = 40;

function getSharpenedBitmap(
  img: ImageAsset,
  sharpness: number
): ImageBitmap | HTMLCanvasElement {
  const sRounded = Math.round(sharpness / 4) * 4;
  if (sRounded <= 0) return pickBm(img);
  const key = `${img.id}_${sRounded}`;
  const cached = sharpenedCache.get(key);
  if (cached) return cached;

  const w = pickBm(img).width;
  const h = pickBm(img).height;
  // Cap working size at 1920px longest side for responsive sharpening
  const scale = Math.min(1, 1920 / Math.max(w, h));
  const cw = Math.max(4, Math.round(w * scale));
  const ch = Math.max(4, Math.round(h * scale));

  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const cx = c.getContext('2d');
  if (!cx) return pickBm(img);
  cx.drawImage(pickBm(img), 0, 0, cw, ch);

  const srcData = cx.getImageData(0, 0, cw, ch);
  const src = srcData.data;
  const outData = cx.createImageData(cw, ch);
  const dst = outData.data;
  const amount = (sRounded / 100) * 0.9;

  for (let y = 0; y < ch; y++) {
    const yUp = Math.max(0, y - 1);
    const yDn = Math.min(ch - 1, y + 1);
    for (let x = 0; x < cw; x++) {
      const xLt = Math.max(0, x - 1);
      const xRt = Math.min(cw - 1, x + 1);
      const i = (y * cw + x) * 4;
      const up = (yUp * cw + x) * 4;
      const dn = (yDn * cw + x) * 4;
      const lt = (y * cw + xLt) * 4;
      const rt = (y * cw + xRt) * 4;

      for (let chIdx = 0; chIdx < 3; chIdx++) {
        const center = src[i + chIdx];
        const blur =
          (src[up + chIdx] + src[dn + chIdx] + src[lt + chIdx] + src[rt + chIdx]) * 0.25;
        const val = center + (center - blur) * amount * 1.8;
        dst[i + chIdx] = val < 0 ? 0 : val > 255 ? 255 : val;
      }
      dst[i + 3] = src[i + 3];
    }
  }
  cx.putImageData(outData, 0, 0);

  if (sharpenedCache.size >= MAX_SHARPEN_CACHE) {
    const oldest = sharpenedCache.keys().next().value;
    if (oldest) sharpenedCache.delete(oldest);
  }
  sharpenedCache.set(key, c);
  return c;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? line + ' ' + w : w;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function paintClip(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clip: TimelineClip,
  pose: CameraPose,
  extraScale: number,
  dx: number,
  dy: number,
  fill: boolean,
  extraBlurPx = 0
): void {
  const adj = clip.adjustments;
  const userScale = adj?.scale ?? 1;
  const bm = pickBm(clip.img);
  const source = adj && adj.sharpness > 0 ? getSharpenedBitmap(clip.img, adj.sharpness) : bm;

  const fit = (fill ? Math.max : Math.min)(W / bm.width, H / bm.height) * pose.zoom * extraScale * userScale;
  const drawW = bm.width * fit;
  const drawH = bm.height * fit;

  const panX = (W - drawW) * Math.max(0, Math.min(1, pose.anchorX));
  const panY = (H - drawH) * Math.max(0, Math.min(1, pose.anchorY));
  const cropOffsetX = (adj?.cropX ?? 0) * W;
  const cropOffsetY = (adj?.cropY ?? 0) * H;
  const shakeX = pose.shakeDxRatio * W;
  const shakeY = pose.shakeDyRatio * H;

  const filterParts: string[] = [];
  const totalBlur = (adj?.blur ?? 0) + extraBlurPx;
  if (totalBlur > 0.05) filterParts.push(`blur(${totalBlur.toFixed(1)}px)`);
  if (adj && adj.brightness !== 100) filterParts.push(`brightness(${adj.brightness}%)`);
  if (adj && adj.contrast !== 100) filterParts.push(`contrast(${adj.contrast}%)`);
  if (adj && adj.saturation !== 100) filterParts.push(`saturate(${adj.saturation}%)`);

  ctx.save();
  if (adj && adj.opacity < 1) {
    ctx.globalAlpha = ctx.globalAlpha * Math.max(0, Math.min(1, adj.opacity));
  }
  if (filterParts.length > 0) {
    ctx.filter = filterParts.join(' ');
  }

  const rot = adj?.rotationDeg ?? 0;
  if (rot !== 0) {
    ctx.translate(W / 2 + dx + cropOffsetX + shakeX, H / 2 + dy + cropOffsetY + shakeY);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(source, panX - W / 2, panY - H / 2, drawW, drawH);
  } else {
    ctx.drawImage(source, panX + dx + cropOffsetX + shakeX, panY + dy + cropOffsetY + shakeY, drawW, drawH);
  }

  // Temperature color tint (warm amber > 0, cool cyan-blue < 0)
  if (adj && adj.temperature !== 0) {
    ctx.filter = 'none';
    const mag = Math.min(1, Math.abs(adj.temperature) / 50);
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle =
      adj.temperature > 0
        ? `rgba(255, 148, 42, ${(mag * 0.55).toFixed(3)})`
        : `rgba(56, 152, 255, ${(mag * 0.55).toFixed(3)})`;
    if (rot !== 0) {
      ctx.fillRect(-W / 2, -H / 2, W, H);
    } else {
      ctx.fillRect(0, 0, W, H);
    }
  }
  ctx.restore();

  // Vignette overlay
  if (adj && adj.vignette > 0) {
    const strength = Math.min(0.92, (adj.vignette / 100) * 0.9);
    const outerR = Math.hypot(W / 2, H / 2);
    const grad = ctx.createRadialGradient(W / 2, H / 2, outerR * 0.34, W / 2, H / 2, outerR);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${strength.toFixed(3)})`);
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}

function isPrevCompositeTransition(kind: TransitionId): boolean {
  return (
    kind === 'cross' ||
    kind === 'dissolveWarm' ||
    kind === 'wipeLeft' ||
    kind === 'wipeRight' ||
    kind === 'wipeUp' ||
    kind === 'iris' ||
    kind === 'left' ||
    kind === 'right' ||
    kind === 'up' ||
    kind === 'blur'
  );
}

export function drawCanvasFrame(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  timeMs: number;
  clips: TimelineClip[];
  motionClips?: MotionGraphicClip[];
  cues: Cue[];
  totalDurationMs: number;
  motion: ZoomMotion;
  fill: boolean;
  showSubs: boolean;
  subtitleStyle?: SubtitleStyle;
}): void {
  const {
    ctx,
    width: W,
    height: H,
    timeMs,
    clips,
    motionClips,
    cues,
    motion,
    fill,
    showSubs,
    subtitleStyle,
  } = params;

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';

  let i = clips.findIndex((c) => timeMs >= c.tMs && timeMs < c.endMs);
  let inGap = !clips.length;
  if (!inGap && i < 0) {
    let prior = -1;
    for (let k = 0; k < clips.length; k++) {
      if (clips[k].tMs <= timeMs) prior = k;
    }
    if (prior < 0) {
      i = -1;
      inGap = true;
    } else if (timeMs >= clips[prior].endMs) {
      inGap = true;
    } else {
      i = prior;
    }
  }

  if (!inGap && i >= 0) {
    const c = clips[i];
    const endMs = c.endMs;
    const lenMs = Math.max(1, endMs - c.tMs);
    const atMs = Math.max(0, timeMs - c.tMs);
    const dMs = Math.min(600, lenMs / 3);

    let kind: TransitionId = 'none';
    let p = 1;
    let leaving = false;

    if (atMs < dMs) {
      kind = c.in;
      p = atMs / dMs;
    } else if (endMs - timeMs < dMs) {
      leaving = true;
      kind = c.out;
      if (kind === 'none' && i === clips.length - 1) kind = 'fade';
      p = Math.max(0, (endMs - timeMs) / dMs);
    }

    const q = p * p * (3 - 2 * p);
    const pose = evaluateCameraPose(c, i, Math.min(1, atMs / lenMs), timeMs, motion);
    let extraScale = 1;
    let dx = 0;
    let dy = 0;
    let transBlurPx = 0;

    // Render outgoing adjacent clip underneath incoming composite/wipe transitions
    if (
      !leaving &&
      i > 0 &&
      isPrevCompositeTransition(kind) &&
      clips[i - 1].endMs >= c.tMs - 50
    ) {
      const prevClip = clips[i - 1];
      const prevPose = evaluateCameraPose(prevClip, i - 1, 1, timeMs, motion);
      paintClip(ctx, W, H, prevClip, prevPose, 1, 0, 0, fill, 0);
    }

    ctx.save();
    if (kind === 'wipeLeft') {
      const revealW = leaving ? W * q : W * q;
      const x0 = leaving ? 0 : W - revealW;
      ctx.beginPath();
      ctx.rect(x0, 0, revealW, H);
      ctx.clip();
    } else if (kind === 'wipeRight') {
      const revealW = W * q;
      const x0 = leaving ? W - revealW : 0;
      ctx.beginPath();
      ctx.rect(x0, 0, revealW, H);
      ctx.clip();
    } else if (kind === 'wipeUp') {
      const revealH = H * q;
      const y0 = leaving ? 0 : H - revealH;
      ctx.beginPath();
      ctx.rect(0, y0, W, revealH);
      ctx.clip();
    } else if (kind === 'iris') {
      const maxR = Math.hypot(W / 2, H / 2);
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, Math.max(1, maxR * q), 0, Math.PI * 2);
      ctx.clip();
    } else if (kind !== 'none') {
      ctx.globalAlpha = q;
    }

    if (kind === 'zoomIn') extraScale = leaving ? 1 + 0.35 * (1 - q) : 0.7 + 0.3 * q;
    if (kind === 'zoomOut') extraScale = leaving ? 0.7 + 0.3 * q : 1 + 0.35 * (1 - q);
    if (kind === 'left') dx = (leaving ? -1 : 1) * W * (1 - q);
    if (kind === 'right') dx = (leaving ? 1 : -1) * W * (1 - q);
    if (kind === 'up') dy = (leaving ? -1 : 1) * H * (1 - q);
    if (kind === 'blur') transBlurPx = ((1 - q) * W) / 40;

    paintClip(ctx, W, H, c, pose, extraScale, dx, dy, fill, transBlurPx);

    if (kind === 'dissolveWarm') {
      const glow = Math.sin(Math.PI * q) * 0.28;
      if (glow > 0.01) {
        ctx.fillStyle = `rgba(255, 178, 36, ${glow.toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      }
    }
    ctx.restore();
  }

  if (motionClips && motionClips.length > 0) {
    drawMotionGraphicsFrame({ ctx, width: W, height: H, timeMs, clips: motionClips });
  }

  const cue = showSubs && cues.find((x) => timeMs >= x.startMs && timeMs < x.endMs);
  if (cue && cue.text) {
    const s = subtitleStyle || DEFAULT_SUBTITLE_STYLE;
    const scaleRef = Math.min(W, H) / 720;
    const size = Math.max(14, Math.round(s.fontSize * scaleRef));
    const lineHeight = size * 1.32;
    const fontFamily = s.fontFamily.includes(' ') ? `"${s.fontFamily}"` : s.fontFamily;
    const lines = (() => {
      ctx.save();
      ctx.font = `${s.fontWeight} ${size}px ${fontFamily}, system-ui, sans-serif`;
      const wrapped = wrapText(ctx, cue.text, W * 0.86);
      ctx.restore();
      return wrapped;
    })();

    if (lines.length > 0) {
      const animDur = 140;
      const inP = Math.min(1, Math.max(0, (timeMs - cue.startMs) / animDur));
      const outP = Math.min(1, Math.max(0, (cue.endMs - timeMs) / animDur));
      const enterEase = inP * inP * (3 - 2 * inP);
      const exitEase = outP * outP * (3 - 2 * outP);

      let alpha = 1;
      let animScale = 1;
      let animDy = 0;
      if (s.animation === 'fade') {
        alpha = Math.min(enterEase, exitEase);
      } else if (s.animation === 'pop') {
        alpha = Math.min(enterEase, exitEase);
        animScale = 0.88 + 0.12 * enterEase;
      } else if (s.animation === 'slideUp') {
        alpha = Math.min(enterEase, exitEase);
        animDy = (1 - enterEase) * size * 0.65;
      }

      const marginPx = (H * Math.max(4, Math.min(35, s.marginY))) / 100;
      const totalBlockH = lines.length * lineHeight;
      let baseTopY: number;
      if (s.position === 'top') {
        baseTopY = marginPx;
      } else if (s.position === 'middle') {
        baseTopY = (H - totalBlockH) / 2;
      } else {
        baseTopY = H - marginPx - totalBlockH;
      }

      const isRtl = /[\u0590-\u08FF]/.test(cue.text);

      // Compute estimated character-weighted word timings across [cue.startMs, cue.endMs]
      const wordsAll = cue.text.trim().split(/\s+/).filter(Boolean);
      const cueDur = Math.max(1, cue.endMs - cue.startMs);
      const cueProgress = Math.max(0, Math.min(0.9999, (timeMs - cue.startMs) / cueDur));
      let activeWordGlobalIdx = -1;
      if (s.wordHighlight !== 'none' && wordsAll.length > 0) {
        const weights = wordsAll.map((w) => Math.max(2, w.length + 1));
        const totalWeight = weights.reduce((acc, v) => acc + v, 0);
        let accum = 0;
        for (let wi = 0; wi < wordsAll.length; wi++) {
          accum += weights[wi] / totalWeight;
          if (cueProgress < accum) {
            activeWordGlobalIdx = wi;
            break;
          }
        }
        if (activeWordGlobalIdx < 0) activeWordGlobalIdx = wordsAll.length - 1;
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `${s.fontWeight} ${size}px ${fontFamily}, system-ui, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(0, s.outlineWidth * scaleRef);

      const centerY = baseTopY + totalBlockH / 2 + animDy;
      if (animScale !== 1) {
        ctx.translate(W / 2, centerY);
        ctx.scale(animScale, animScale);
        ctx.translate(-W / 2, -centerY);
      }

      if (s.backgroundOpacity > 0.01) {
        let maxW = 0;
        for (const line of lines) {
          const w = ctx.measureText(line).width;
          if (w > maxW) maxW = w;
        }
        const padX = size * 0.45;
        const padY = size * 0.22;
        const boxW = maxW + padX * 2;
        const boxH = totalBlockH + padY * 2;
        const boxX = (W - boxW) / 2;
        const boxY = baseTopY + animDy - padY;
        const rad = Math.min(boxH / 2, s.backgroundRadius * scaleRef);

        ctx.save();
        ctx.globalAlpha = alpha * Math.max(0, Math.min(1, s.backgroundOpacity));
        ctx.fillStyle = s.backgroundColor;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(boxX, boxY, boxW, boxH, rad);
        } else {
          ctx.rect(boxX, boxY, boxW, boxH);
        }
        ctx.fill();
        ctx.restore();
      }

      let globalWordCursor = 0;
      lines.forEach((line, lineIdx) => {
        const y = baseTopY + animDy + (lineIdx + 0.5) * lineHeight;
        const lineWords = line.split(/\s+/).filter(Boolean);

        const applyShadow = () => {
          if (s.shadowBlur > 0 || s.shadowOffsetY > 0) {
            ctx.shadowColor = s.shadowColor;
            ctx.shadowBlur = s.shadowBlur * scaleRef;
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = s.shadowOffsetY * scaleRef;
          } else {
            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
            ctx.shadowOffsetY = 0;
          }
        };

        if (s.wordHighlight === 'none' || isRtl || lineWords.length === 0) {
          ctx.textAlign = 'center';
          applyShadow();
          if (s.outlineWidth > 0) {
            ctx.strokeStyle = s.outlineColor;
            ctx.strokeText(line, W / 2, y);
          }
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = s.color;
          ctx.fillText(line, W / 2, y);
          globalWordCursor += lineWords.length;
        } else {
          ctx.textAlign = 'left';
          const spaceW = ctx.measureText(' ').width;
          const widths = lineWords.map((w) => ctx.measureText(w).width);
          const totalLineW =
            widths.reduce((a, b) => a + b, 0) + Math.max(0, lineWords.length - 1) * spaceW;
          let cursorX = (W - totalLineW) / 2;

          lineWords.forEach((word, wi) => {
            const gIdx = globalWordCursor++;
            const isHighlighted =
              s.wordHighlight === 'highlight'
                ? gIdx === activeWordGlobalIdx
                : gIdx <= activeWordGlobalIdx;

            applyShadow();
            if (s.outlineWidth > 0) {
              ctx.strokeStyle = s.outlineColor;
              ctx.strokeText(word, cursorX, y);
            }
            ctx.shadowBlur = 0;
            ctx.shadowOffsetY = 0;
            ctx.fillStyle = isHighlighted ? s.highlightColor : s.color;
            ctx.fillText(word, cursorX, y);
            cursorX += widths[wi] + spaceW;
          });
        }
      });

      ctx.restore();
    }
  }
}
