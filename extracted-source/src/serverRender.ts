/**
 * Runs inside headless Chromium on the render server.
 * It uses the exact same drawing and audio-mixing code as the app, so the video from the
 * server looks and sounds the same as an export on the phone.
 */
import { drawCanvasFrame, loadImageAsset, prefetchClips, type TimelineClip } from './lib/renderer';
import { createAudioAsset, decodeAudioBlob } from './lib/audio';
import { renderMasterAudioBuffer } from './lib/exporter';

interface Spec {
  width: number;
  height: number;
  fps: number;
  masterClockMs: number;
  frameCount: number;
  clips: Array<Record<string, any> & { imgFile: string }>;
  motionClips: any[];
  cues: any[];
  voice: { file: string; name: string } | null;
  music: { file: string; name: string } | null;
  voiceClips: any[];
  musicClips: any[];
  sfxClips: any[];
  sfxFiles: Record<string, string>;
  mutes: any;
  ducking: any;
  motion: any;
  fill: boolean;
  showSubs: boolean;
  subtitleStyle: any;
}

let spec: Spec;
let clips: TimelineClip[] = [];
let canvas: HTMLCanvasElement;
let ctx: CanvasRenderingContext2D;
let mix: AudioBuffer | null = null;

async function getBlob(base: string, name: string): Promise<Blob> {
  const r = await fetch(`${base}/assets/${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error(`Missing file ${name} (${r.status})`);
  return r.blob();
}

async function init(base: string): Promise<{ frameCount: number }> {
  spec = await (await fetch(`${base}/spec.json`)).json();
  canvas = document.createElement('canvas');
  canvas.width = spec.width;
  canvas.height = spec.height;
  ctx = canvas.getContext('2d', { alpha: false })!;
  const done = new Map<string, any>();
  const out: TimelineClip[] = [];
  for (const c of spec.clips) {
    let img = done.get(c.imgFile);
    if (!img) {
      img = await loadImageAsset(await getBlob(base, c.imgFile), c.imgFile, c.imgFile);
      done.set(c.imgFile, img);
    }
    const { imgFile, ...rest } = c;
    void imgFile;
    out.push({ ...(rest as any), img });
  }
  clips = out;
  return { frameCount: spec.frameCount };
}

async function frame(f: number): Promise<string> {
  const timeMs = Math.round((f * 1000) / spec.fps);
  if (f % 10 === 0) await prefetchClips(clips, timeMs, 1500);
  drawCanvasFrame({
    ctx,
    width: spec.width,
    height: spec.height,
    timeMs,
    clips,
    motionClips: spec.motionClips || [],
    cues: spec.cues || [],
    totalDurationMs: spec.masterClockMs,
    motion: spec.motion,
    fill: spec.fill,
    showSubs: spec.showSubs,
    subtitleStyle: spec.subtitleStyle,
  });
  return canvas.toDataURL('image/jpeg', 0.95).slice(23);
}

async function mixAudio(base: string): Promise<{ samples: number; rate: number }> {
  const voiceAsset = spec.voice
    ? await createAudioAsset(await getBlob(base, spec.voice.file), spec.voice.name, 'voice')
    : null;
  const musicAsset = spec.music
    ? await createAudioAsset(await getBlob(base, spec.music.file), spec.music.name, 'music')
    : null;
  const sfxMap: Record<string, AudioBuffer> = {};
  for (const [name, file] of Object.entries(spec.sfxFiles || {})) {
    try {
      sfxMap[name] = await decodeAudioBlob(await getBlob(base, file));
    } catch {
      /* skip a sound that cannot be decoded */
    }
  }
  mix = await renderMasterAudioBuffer({
    masterClockMs: spec.masterClockMs,
    voiceAsset,
    musicAsset,
    voiceClips: spec.voiceClips || [],
    musicClips: spec.musicClips || [],
    sfxClips: spec.sfxClips || [],
    cues: spec.cues || [],
    sfxMap,
    mutes: spec.mutes,
    ducking: spec.ducking,
  });
  return { samples: mix.length, rate: mix.sampleRate };
}

/** 16-bit stereo PCM for samples [from, from+count), as base64. */
function audioSlice(from: number, count: number): string {
  if (!mix) return '';
  const n = Math.max(0, Math.min(count, mix.length - from));
  const l = mix.getChannelData(0);
  const r = mix.numberOfChannels > 1 ? mix.getChannelData(1) : l;
  const bytes = new Uint8Array(n * 4);
  const dv = new DataView(bytes.buffer);
  for (let i = 0; i < n; i++) {
    const a = Math.max(-1, Math.min(1, l[from + i]));
    const b = Math.max(-1, Math.min(1, r[from + i]));
    dv.setInt16(i * 4, a < 0 ? a * 32768 : a * 32767, true);
    dv.setInt16(i * 4 + 2, b < 0 ? b * 32768 : b * 32767, true);
  }
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

(window as any).R = { init, frame, mixAudio, audioSlice };
