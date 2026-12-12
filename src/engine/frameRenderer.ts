import {
  CameraKeyframe,
  Cue,
  ImageAsset,
  MotionGraphicClip,
  SubtitleStyle,
  VideoClip,
} from '../types/studio';
import { drawMotionGraphicsFrame } from './motionGraphicsRenderer';

export function buildPresetKeyframes(motion: string, clipIndex: number): CameraKeyframe[] {
  const m = motion === 'alt' ? (clipIndex % 2 === 0 ? 'in' : 'out') : motion;
  switch (m) {
    case 'in':
      return [
        { id: 'kf_0', t: 0, zoom: 1.0, x: 0.5, y: 0.5 },
        { id: 'kf_1', t: 1, zoom: 1.1, x: 0.5, y: 0.5 },
      ];
    case 'out':
      return [
        { id: 'kf_0', t: 0, zoom: 1.1, x: 0.5, y: 0.5 },
        { id: 'kf_1', t: 1, zoom: 1.0, x: 0.5, y: 0.5 },
      ];
    case 'panLeft':
      return [
        { id: 'kf_0', t: 0, zoom: 1.12, x: 0.64, y: 0.5 },
        { id: 'kf_1', t: 1, zoom: 1.12, x: 0.36, y: 0.5 },
      ];
    case 'panRight':
      return [
        { id: 'kf_0', t: 0, zoom: 1.12, x: 0.36, y: 0.5 },
        { id: 'kf_1', t: 1, zoom: 1.12, x: 0.64, y: 0.5 },
      ];
    case 'panUp':
      return [
        { id: 'kf_0', t: 0, zoom: 1.12, x: 0.5, y: 0.64 },
        { id: 'kf_1', t: 1, zoom: 1.12, x: 0.5, y: 0.36 },
      ];
    case 'panDown':
      return [
        { id: 'kf_0', t: 0, zoom: 1.12, x: 0.5, y: 0.36 },
        { id: 'kf_1', t: 1, zoom: 1.12, x: 0.5, y: 0.64 },
      ];
    case 'kenBurns':
      return [
        { id: 'kf_0', t: 0, zoom: 1.04, x: 0.42, y: 0.44 },
        { id: 'kf_1', t: 1, zoom: 1.18, x: 0.58, y: 0.56 },
      ];
    case 'pushIn':
      return [
        { id: 'kf_0', t: 0, zoom: 1.0, x: 0.5, y: 0.5 },
        { id: 'kf_1', t: 1, zoom: 1.24, x: 0.5, y: 0.46 },
      ];
    case 'pullBack':
      return [
        { id: 'kf_0', t: 0, zoom: 1.24, x: 0.5, y: 0.46 },
        { id: 'kf_1', t: 1, zoom: 1.0, x: 0.5, y: 0.5 },
      ];
    default:
      return [
        { id: 'kf_0', t: 0, zoom: 1.0, x: 0.5, y: 0.5 },
        { id: 'kf_1', t: 1, zoom: 1.0, x: 0.5, y: 0.5 },
      ];
  }
}

function evalCameraAt(
  clip: VideoClip,
  clipIndex: number,
  defaultMotion: string,
  t: number,
  timeMs: number
): [number, number, number] {
  const kfs =
    clip.cameraKeyframes && clip.cameraKeyframes.length >= 2
      ? [...clip.cameraKeyframes].sort((a, b) => a.t - b.t)
      : buildPresetKeyframes(clip.cameraMode && clip.cameraMode !== 'custom' ? clip.cameraMode : defaultMotion, clipIndex);

  const u = Math.max(0, Math.min(1, t));
  let zoom = 1;
  let fx = 0.5;
  let fy = 0.5;

  if (u <= kfs[0].t) {
    zoom = kfs[0].zoom;
    fx = kfs[0].x;
    fy = kfs[0].y;
  } else if (u >= kfs[kfs.length - 1].t) {
    zoom = kfs[kfs.length - 1].zoom;
    fx = kfs[kfs.length - 1].x;
    fy = kfs[kfs.length - 1].y;
  } else {
    for (let i = 0; i < kfs.length - 1; i++) {
      const a = kfs[i];
      const b = kfs[i + 1];
      if (u >= a.t && u <= b.t) {
        const s = (u - a.t) / Math.max(1e-4, b.t - a.t);
        const e = s * s * (3 - 2 * s);
        zoom = a.zoom + (b.zoom - a.zoom) * e;
        fx = a.x + (b.x - a.x) * e;
        fy = a.y + (b.y - a.y) * e;
        break;
      }
    }
  }

  const shakeAmt =
    clip.cameraShake && clip.cameraShake > 0
      ? clip.cameraShake
      : (clip.cameraMode ?? defaultMotion) === 'shake'
        ? 0.4
        : 0;

  if (shakeAmt > 0) {
    const sec = timeMs / 1000;
    fx += Math.sin(sec * 7.3) * 0.008 * shakeAmt;
    fy += Math.cos(sec * 5.9) * 0.008 * shakeAmt;
    zoom += 0.02 * shakeAmt;
  }

  return [zoom, fx, fy];
}

export function drawCanvasFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeMs: number,
  clips: VideoClip[],
  imagesById: Map<string, ImageAsset>,
  imageElementProvider: (img: ImageAsset) => HTMLImageElement | HTMLCanvasElement | null,
  motionClips: MotionGraphicClip[],
  cues: Cue[],
  defaultMotion: string,
  fillFrame: boolean,
  showSubs: boolean,
  subtitleStyle: SubtitleStyle
) {
  // Clear with background color
  ctx.save();
  ctx.fillStyle = '#080A0E';
  ctx.fillRect(0, 0, width, height);

  const activeIdx = clips.findIndex((c) => timeMs >= c.startMs && timeMs < c.endMs);
  if (activeIdx >= 0) {
    const clip = clips[activeIdx];
    const prevClip = activeIdx > 0 ? clips[activeIdx - 1] : null;
    const transMs = Math.min(500, Math.max(120, (clip.endMs - clip.startMs) / 3));
    const intoMs = timeMs - clip.startMs;
    const inProgress = intoMs < transMs && clip.in !== 'none' ? Math.max(0, Math.min(1, intoMs / transMs)) : 1;

    if (inProgress < 1 && prevClip) {
      const prevSpan = Math.max(1, prevClip.endMs - prevClip.startMs);
      const prevT = (prevSpan - 1) / prevSpan;
      drawSingleClip(
        ctx,
        width,
        height,
        prevClip,
        activeIdx - 1,
        prevT,
        timeMs,
        imagesById.get(prevClip.imgId),
        imageElementProvider,
        defaultMotion,
        fillFrame,
        1,
        0,
        0,
        1
      );
    }

    const clipSpan = Math.max(1, clip.endMs - clip.startMs);
    const clipT = (timeMs - clip.startMs) / clipSpan;
    drawClipWithTransition(
      ctx,
      width,
      height,
      clip,
      activeIdx,
      clipT,
      timeMs,
      inProgress,
      imagesById.get(clip.imgId),
      imageElementProvider,
      defaultMotion,
      fillFrame
    );
  }

  // Track 6: Motion graphics
  if (motionClips.length > 0) {
    drawMotionGraphicsFrame(ctx, width, height, timeMs, motionClips);
  }

  // Track 2: Subtitles
  if (showSubs && cues.length > 0) {
    const activeCue = cues.find((c) => timeMs >= c.startMs && timeMs < c.endMs);
    if (activeCue) {
      drawSubtitleOverlay(ctx, width, height, activeCue, timeMs, subtitleStyle);
    }
  }

  ctx.restore();
}

function drawClipWithTransition(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  clip: VideoClip,
  idx: number,
  clipT: number,
  timeMs: number,
  progress: number,
  img: ImageAsset | undefined,
  imageElementProvider: (img: ImageAsset) => HTMLImageElement | HTMLCanvasElement | null,
  defaultMotion: string,
  fillFrame: boolean
) {
  if (progress >= 1 || clip.in === 'none') {
    drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, 1, 0, 0, 1);
    return;
  }

  const ease = 1 - Math.pow(1 - progress, 3);

  switch (clip.in) {
    case 'fade': {
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, ease, 0, 0, 1);
      ctx.fillStyle = `rgba(0, 0, 0, ${1 - ease})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }
    case 'dissolveWarm': {
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, ease, 0, 0, 1);
      ctx.fillStyle = `rgba(255, 178, 36, ${(Math.sin(Math.PI * ease) * 0.35).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }
    case 'wipeLeft': {
      ctx.save();
      ctx.beginPath();
      ctx.rect(w * (1 - ease), 0, w * ease, h);
      ctx.clip();
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, 1, 0, 0, 1);
      ctx.restore();
      break;
    }
    case 'wipeRight': {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w * ease, h);
      ctx.clip();
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, 1, 0, 0, 1);
      ctx.restore();
      break;
    }
    case 'wipeUp': {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, h * (1 - ease), w, h * ease);
      ctx.clip();
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, 1, 0, 0, 1);
      ctx.restore();
      break;
    }
    case 'iris': {
      ctx.save();
      const r = Math.hypot(w, h) * 0.6 * ease;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.clip();
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, 1, 0, 0, 1);
      ctx.restore();
      break;
    }
    case 'zoomIn':
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, ease, 0, 0, 0.85 + 0.15 * ease);
      break;
    case 'zoomOut':
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, ease, 0, 0, 1.25 - 0.25 * ease);
      break;
    case 'left':
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, 1, w * (1 - ease), 0, 1);
      break;
    case 'right':
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, 1, -w * (1 - ease), 0, 1);
      break;
    case 'up':
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, 1, 0, h * (1 - ease), 1);
      break;
    default:
      drawSingleClip(ctx, w, h, clip, idx, clipT, timeMs, img, imageElementProvider, defaultMotion, fillFrame, ease, 0, 0, 1);
      break;
  }
}

function drawSingleClip(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  clip: VideoClip,
  idx: number,
  clipT: number,
  timeMs: number,
  img: ImageAsset | undefined,
  imageElementProvider: (img: ImageAsset) => HTMLImageElement | HTMLCanvasElement | null,
  defaultMotion: string,
  fillFrame: boolean,
  alpha: number,
  extraTx: number,
  extraTy: number,
  extraScale: number
) {
  const adj = clip.adjustments;
  const finalAlpha = Math.max(0, Math.min(1, alpha * (adj?.opacity ?? 1)));
  if (finalAlpha <= 0.01) return;

  const [camZoom, focusX, focusY] = evalCameraAt(clip, idx, defaultMotion, clipT, timeMs);
  const totalScale = camZoom * (adj?.scale ?? 1) * extraScale;

  ctx.save();
  ctx.globalAlpha = finalAlpha;
  ctx.translate(extraTx, extraTy);

  const imgEl = img && img.sampleIndex === null || img?.sampleIndex === undefined ? imageElementProvider(img!) : null;

  if (imgEl && imgEl.width > 0 && imgEl.height > 0) {
    const bw = imgEl.width;
    const bh = imgEl.height;
    const baseScale = fillFrame ? Math.max(w / bw, h / bh) : Math.min(w / bw, h / bh);
    const drawW = bw * baseScale;
    const drawH = bh * baseScale;

    const pivotX = w * 0.5 + (focusX - 0.5) * w * 0.45;
    const pivotY = h * 0.5 + (focusY - 0.5) * h * 0.45;

    ctx.translate(w / 2 + (adj?.cropX ?? 0) * w, h / 2 + (adj?.cropY ?? 0) * h);
    if (adj && adj.rotationDeg !== 0) {
      ctx.rotate((adj.rotationDeg * Math.PI) / 180);
    }
    ctx.scale(totalScale, totalScale);
    ctx.translate(-pivotX, -pivotY);

    // Apply CSS filter for brightness, contrast, saturation, blur
    if (adj) {
      const b = adj.brightness !== 100 ? `brightness(${adj.brightness / 100}) ` : '';
      const c = adj.contrast !== 100 ? `contrast(${adj.contrast / 100}) ` : '';
      const s = adj.saturation !== 100 ? `saturate(${adj.saturation / 100}) ` : '';
      const bl = adj.blur > 0 ? `blur(${adj.blur}px) ` : '';
      ctx.filter = `${b}${c}${s}${bl}`.trim() || 'none';
    }

    ctx.drawImage(imgEl, (w - drawW) / 2, (h - drawH) / 2, drawW, drawH);
    ctx.filter = 'none';
  } else {
    // Sample slide card
    drawSampleSlideCard(
      ctx,
      w,
      h,
      img?.sampleIndex ?? (idx % 3),
      img?.name ?? `Slide ${idx + 1}`,
      totalScale
    );
  }

  ctx.restore();

  // Optional Vignette
  if (adj && adj.vignette > 0) {
    ctx.save();
    const vAlpha = ((adj.vignette / 100) * 0.85).toFixed(3);
    const rad = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.max(w, h) * 0.35,
      w / 2,
      h / 2,
      Math.max(w, h) * 0.72
    );
    rad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rad.addColorStop(1, `rgba(0, 0, 0, ${vAlpha})`);
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

export function drawSampleSlideCard(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sampleIdx: number,
  title: string,
  scale: number
) {
  const palettes = [
    { bg: '#131C2E', accent: '#FFB224' },
    { bg: '#1B241E', accent: '#58D6A0' },
    { bg: '#251A2E', accent: '#B794F6' },
  ];
  const { bg, accent } = palettes[Math.abs(sampleIdx) % palettes.length];

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-w / 2, -h / 2);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, '#0A0D14');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(3, Math.min(w, h) * 0.006);
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.44, Math.min(w, h) * 0.22, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 0.95;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold ${Math.max(24, Math.floor(h * 0.06))}px sans-serif`;
  ctx.textAlign = 'center';
  const cleanTitle = title.includes('.') ? title.slice(0, title.lastIndexOf('.')) : title;
  ctx.fillText(cleanTitle, w / 2, h * 0.46);

  ctx.fillStyle = accent;
  ctx.font = `bold ${Math.max(14, Math.floor(h * 0.028))}px sans-serif`;
  ctx.fillText('DOCUMENTARY STUDIO SAMPLE', w / 2, h * 0.54);

  ctx.restore();
}

function drawSubtitleOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cue: Cue,
  timeMs: number,
  style: SubtitleStyle
) {
  const text = cue.text.trim();
  if (!text) return;

  const dur = Math.max(1, cue.endMs - cue.startMs);
  const local = Math.max(0, timeMs - cue.startMs);
  const fadeWindow = Math.min(180, dur * 0.25);
  const enterU = fadeWindow > 0 ? Math.max(0, Math.min(1, local / fadeWindow)) : 1;

  const animAlpha = style.animation === 'none' ? 1 : enterU;
  const animScale = style.animation === 'pop' && enterU < 1 ? 0.9 + 0.1 * enterU : 1;
  const animDy = style.animation === 'slideUp' && enterU < 1 ? (1 - enterU) * h * 0.03 : 0;

  const fontPx = Math.max(14, Math.min(h * 0.14, h * (style.fontSizePct / 100)));
  const fontWeight = style.fontWeight >= 600 ? 'bold' : 'normal';

  ctx.save();
  ctx.globalAlpha = animAlpha;
  ctx.translate(0, animDy);

  ctx.font = `${fontWeight} ${fontPx}px sans-serif`;
  const metrics = ctx.measureText(text);
  const textW = metrics.width;
  const boxW = textW + fontPx * 1.4;
  const boxH = fontPx * 1.8;
  const boxX = (w - boxW) / 2;

  let boxY: number;
  if (style.position === 'top') {
    boxY = h * 0.08;
  } else if (style.position === 'middle') {
    boxY = (h - boxH) / 2;
  } else {
    boxY = h * 0.88 - boxH;
  }

  if (animScale !== 1) {
    ctx.translate(w / 2, boxY + boxH / 2);
    ctx.scale(animScale, animScale);
    ctx.translate(-w / 2, -(boxY + boxH / 2));
  }

  // Background pill box
  if (style.boxEnabled && style.boxOpacity > 0.01) {
    ctx.save();
    ctx.fillStyle = style.boxColor || '#000000';
    ctx.globalAlpha = animAlpha * style.boxOpacity;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, style.boxRadius || 8);
    ctx.fill();
    ctx.restore();
  }

  // Text with outline
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const textX = w / 2;
  const textY = boxY + boxH / 2;

  if (style.outlineWidth > 0) {
    ctx.strokeStyle = style.outlineColor || '#000000';
    ctx.lineWidth = style.outlineWidth * (h / 720);
    ctx.lineJoin = 'round';
    ctx.strokeText(text, textX, textY);
  }

  ctx.fillStyle = style.textColor || '#FFFFFF';
  ctx.fillText(text, textX, textY);

  // Karaoke word highlight indicator
  if (style.wordHighlightMode !== 'none') {
    const words = text.split(/\s+/).filter((word) => word.length > 0);
    if (words.length > 0) {
      const u = Math.max(0, Math.min(0.999, local / dur));
      const activeWordIdx = Math.floor(u * words.length);
      const barW = boxW * ((activeWordIdx + 1) / words.length);

      ctx.fillStyle = style.highlightColor || '#FFB224';
      ctx.beginPath();
      ctx.roundRect(boxX + 6, boxY + boxH - 5, Math.max(16, barW - 12), 4, 2);
      ctx.fill();
    }
  }

  ctx.restore();
}
