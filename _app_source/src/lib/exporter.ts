import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type {
  AudioAsset,
  AudioClip,
  AudioDuckingSettings,
  Cue,
  ExportFps,
  ExportResult,
  MotionGraphicClip,
  Mp4InspectionReport,
  SfxClip,
  SubtitleStyle,
  TimelineClip,
  TrackMuteState,
  ZoomMotion,
} from '../types/studio';
import {
  buildClipEnvelopeArray,
  buildMusicDuckingCurve,
  getNormalizeGain,
  linearToDb,
  scheduleClipBuffer,
} from './audio';
import { drawCanvasFrame, prefetchClips } from './renderer';

export interface ExportCapabilities {
  webCodecsAvailable: boolean;
  audioAacSupported: boolean;
  hd720Supported: boolean;
  fhd1080Supported: boolean;
  qhd1440Supported: boolean;
  uhd4kSupported: boolean;
}

export interface FrameBudget {
  masterClockMs: number;
  frameCount: number;
  expectedVideoMs: number;
  frameRoundingDiffMs: number;
}

export function computeFrameBudget(masterClockMs: number, fps: ExportFps): FrameBudget {
  const safeMasterMs = Math.max(100, Math.round(masterClockMs));
  const frameCount = Math.max(1, Math.ceil(((safeMasterMs - 0.5) * fps) / 1000));
  const expectedVideoMs = Math.round((frameCount * 1000) / fps);
  return {
    masterClockMs: safeMasterMs,
    frameCount,
    expectedVideoMs,
    frameRoundingDiffMs: expectedVideoMs - safeMasterMs,
  };
}

function getH264Candidates(width: number, height: number, fps: ExportFps): string[] {
  const pixels = width * height;
  if (pixels > 2560 * 1440) {
    return fps >= 50
      ? ['avc1.640034', 'avc1.640033', 'avc1.4d0034']
      : ['avc1.640033', 'avc1.640034', 'avc1.4d0033'];
  }
  if (pixels > 1920 * 1080) {
    return ['avc1.640033', 'avc1.640032', 'avc1.4d0033'];
  }
  if (pixels > 1280 * 720) {
    return fps >= 50
      ? ['avc1.64002a', 'avc1.640032', 'avc1.4d002a']
      : ['avc1.640028', 'avc1.64002a', 'avc1.4d0028'];
  }
  return ['avc1.640028', 'avc1.4d001f', 'avc1.42001f'];
}

function getVideoBitrate(width: number, height: number, fps: ExportFps): number {
  const pixels = width * height;
  const fpsScale = fps >= 50 ? 1.45 : 1;
  if (pixels > 2560 * 1440) return Math.round(32_000_000 * fpsScale);
  if (pixels > 1920 * 1080) return Math.round(18_000_000 * fpsScale);
  if (pixels > 1280 * 720) return Math.round(10_000_000 * fpsScale);
  return Math.round(6_000_000 * fpsScale);
}

async function findSupportedH264Codec(
  width: number,
  height: number,
  fps: ExportFps
): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return null;
  }
  const bitrate = getVideoBitrate(width, height, fps);
  for (const codec of getH264Candidates(width, height, fps)) {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
      });
      if (res.supported) return codec;
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function isAacSupported(): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioEncoder.isConfigSupported !== 'function') {
    return false;
  }
  try {
    const res = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate: 48000,
      bitrate: 192_000,
    });
    return Boolean(res.supported);
  } catch {
    return false;
  }
}

export async function probeExportCapabilities(fps: ExportFps): Promise<ExportCapabilities> {
  const webCodecsAvailable =
    typeof VideoEncoder !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof AudioData !== 'undefined';

  if (!webCodecsAvailable) {
    return {
      webCodecsAvailable: false,
      audioAacSupported: false,
      hd720Supported: false,
      fhd1080Supported: false,
      qhd1440Supported: false,
      uhd4kSupported: false,
    };
  }

  const [audioAacSupported, c720, c1080, c1440, c4k] = await Promise.all([
    isAacSupported(),
    findSupportedH264Codec(1280, 720, fps),
    findSupportedH264Codec(1920, 1080, fps),
    findSupportedH264Codec(2560, 1440, fps),
    findSupportedH264Codec(3840, 2160, fps),
  ]);

  return {
    webCodecsAvailable,
    audioAacSupported,
    hd720Supported: Boolean(c720 && audioAacSupported),
    fhd1080Supported: Boolean(c1080 && audioAacSupported),
    qhd1440Supported: Boolean(c1440 && audioAacSupported),
    uhd4kSupported: Boolean(c4k && audioAacSupported),
  };
}

/**
 * Renders the multitrack master audio mix (Voiceover + Music + SFX) starting at sample 0 (0.000 s).
 */
export async function renderMasterAudioBuffer(params: {
  masterClockMs: number;
  voiceAsset: AudioAsset | null;
  musicAsset: AudioAsset | null;
  voiceClips: AudioClip[];
  musicClips: AudioClip[];
  sfxClips: SfxClip[];
  cues: Cue[];
  sfxMap: Record<string, AudioBuffer>;
  mutes: TrackMuteState;
  ducking?: AudioDuckingSettings;
}): Promise<AudioBuffer> {
  const {
    masterClockMs,
    voiceAsset,
    musicAsset,
    voiceClips,
    musicClips,
    sfxClips,
    cues,
    sfxMap,
    mutes,
    ducking,
  } = params;

  const sampleRate = 48000;
  const totalSamples = Math.max(1, Math.round((masterClockMs * sampleRate) / 1000));
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

  const duckCurve = buildMusicDuckingCurve({
    totalDurationMs: masterClockMs,
    voiceAsset,
    voiceClips,
    cues,
    voiceMuted: mutes.voice,
    ducking,
  });

  if (!mutes.voice && voiceAsset) {
    if (voiceClips.length > 0) {
      for (const vc of voiceClips) {
        const durSec = Math.max(0, (vc.endMs - vc.startMs) / 1000);
        if (durSec <= 0.01) continue;
        const norm = getNormalizeGain(voiceAsset.buf, vc.normalize);
        const env = buildClipEnvelopeArray({
          clipStartMs: vc.startMs,
          clipEndMs: vc.endMs,
          playStartMs: vc.startMs,
          baseVolume: vc.volume,
          fadeInMs: vc.fadeInMs,
          fadeOutMs: vc.fadeOutMs,
          normalizeGain: norm,
          volumeKeyframes: vc.volumeKeyframes,
        });
        scheduleClipBuffer({
          ac: offline,
          dest: offline.destination,
          buf: voiceAsset.buf,
          when: Math.max(0, vc.startMs / 1000),
          offsetSec: Math.max(0, vc.offsetMs / 1000),
          durationSec: durSec,
          envelope: env,
        });
      }
    } else {
      const src = offline.createBufferSource();
      src.buffer = voiceAsset.buf;
      src.connect(offline.destination);
      src.start(0);
    }
  }

  if (!mutes.music && musicAsset) {
    const duckEnabled = ducking ? ducking.enabled : true;
    for (const mc of musicClips) {
      const durSec = Math.max(0, (mc.endMs - mc.startMs) / 1000);
      if (durSec <= 0.01) continue;
      const norm = getNormalizeGain(musicAsset.buf, mc.normalize);
      const env = buildClipEnvelopeArray({
        clipStartMs: mc.startMs,
        clipEndMs: mc.endMs,
        playStartMs: mc.startMs,
        baseVolume: mc.volume,
        fadeInMs: mc.fadeInMs,
        fadeOutMs: mc.fadeOutMs,
        normalizeGain: norm,
        volumeKeyframes: mc.volumeKeyframes,
        duckingCurve: duckCurve,
        duckEnabled,
      });
      scheduleClipBuffer({
        ac: offline,
        dest: offline.destination,
        buf: musicAsset.buf,
        when: Math.max(0, mc.startMs / 1000),
        offsetSec: Math.max(0, mc.offsetMs / 1000),
        durationSec: durSec,
        envelope: env,
      });
    }
  }

  if (!mutes.sfx) {
    for (const sc of sfxClips) {
      const buf = sfxMap[sc.sfxName];
      if (!buf) continue;
      const rate = Math.max(0.25, Math.min(4, sc.playbackRate ?? 1));
      const clipDurSec = Math.max(0, (sc.endMs - sc.startMs) / 1000);
      const maxPlayableSec = sc.loop ? clipDurSec : Math.min(clipDurSec, buf.duration / rate);
      if (maxPlayableSec <= 0.01) continue;

      const env = buildClipEnvelopeArray({
        clipStartMs: sc.startMs,
        clipEndMs: sc.startMs + maxPlayableSec * 1000,
        playStartMs: sc.startMs,
        baseVolume: sc.volume,
        fadeInMs: sc.fadeInMs,
        fadeOutMs: sc.fadeOutMs,
        volumeKeyframes: sc.volumeKeyframes,
      });
      scheduleClipBuffer({
        ac: offline,
        dest: offline.destination,
        buf,
        when: Math.max(0, sc.startMs / 1000),
        offsetSec: 0,
        durationSec: maxPlayableSec,
        envelope: env,
        playbackRate: rate,
        loop: sc.loop,
      });
    }
  }

  return offline.startRendering();
}

function audioBufferToWavBytes(buf: AudioBuffer): Uint8Array {
  const numChannels = 2;
  const sampleRate = buf.sampleRate;
  const length = buf.length;
  const dataBytes = length * numChannels * 2;
  const out = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(out);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  const ch0 = buf.getChannelData(0);
  const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0;
  let pos = 44;
  for (let i = 0; i < length; i++) {
    const l = Math.max(-1, Math.min(1, ch0[i]));
    const r = Math.max(-1, Math.min(1, ch1[i]));
    view.setInt16(pos, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(pos + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    pos += 4;
  }

  return new Uint8Array(out);
}

export async function inspectExportedMp4(blob: Blob): Promise<Mp4InspectionReport> {
  const resp = await fetch('/api/export/inspect-mp4', {
    method: 'POST',
    headers: { 'Content-Type': 'video/mp4' },
    body: blob,
  });
  const data = (await resp.json()) as Mp4InspectionReport & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Could not inspect exported MP4.');
  }
  return data;
}

export interface ExportVideoParams {
  width: number;
  height: number;
  fps: ExportFps;
  masterClockMs: number;
  clips: TimelineClip[];
  motionClips?: MotionGraphicClip[];
  cues: Cue[];
  voiceAsset: AudioAsset | null;
  musicAsset: AudioAsset | null;
  voiceClips: AudioClip[];
  musicClips: AudioClip[];
  sfxClips: SfxClip[];
  sfxMap: Record<string, AudioBuffer>;
  mutes: TrackMuteState;
  ducking?: AudioDuckingSettings;
  motion: ZoomMotion;
  fill: boolean;
  showSubs: boolean;
  subtitleStyle?: SubtitleStyle;
  signal: AbortSignal;
  onProgress: (ratio: number, message: string) => void;
}

export async function exportConstantFpsMp4(params: ExportVideoParams): Promise<ExportResult> {
  const {
    width,
    height,
    fps,
    masterClockMs,
    clips,
    motionClips,
    cues,
    voiceAsset,
    musicAsset,
    voiceClips,
    musicClips,
    sfxClips,
    sfxMap,
    mutes,
    ducking,
    motion,
    fill,
    showSubs,
    subtitleStyle,
    signal,
    onProgress,
  } = params;

  const budget = computeFrameBudget(masterClockMs, fps);
  onProgress(0.01, 'Mixing multitrack audio master clock (with ducking & envelopes)…');

  const mixedAudio = await renderMasterAudioBuffer({
    masterClockMs: budget.masterClockMs,
    voiceAsset,
    musicAsset,
    voiceClips,
    musicClips,
    sfxClips,
    cues,
    sfxMap,
    mutes,
    ducking,
  });

  // Measure actual rendered audio peak for clipping verification
  let renderedPeak = 0;
  for (let chIdx = 0; chIdx < mixedAudio.numberOfChannels; chIdx++) {
    const data = mixedAudio.getChannelData(chIdx);
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]);
      if (v > renderedPeak) renderedPeak = v;
    }
  }
  const audioPeakDb = linearToDb(renderedPeak);
  const audioClipping = renderedPeak > 0.995;

  if (signal.aborted) {
    throw new DOMException('Export cancelled.', 'AbortError');
  }

  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  const ctx = offscreen.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Could not create offscreen 2D context for export.');
  }

  const h264Codec = await findSupportedH264Codec(width, height, fps);
  const aacOk = await isAacSupported();
  const effectiveSubs = showSubs && !mutes.subtitles;
  const effectiveMotionClips = mutes.graphics ? [] : motionClips || [];

  let mp4Blob: Blob;
  let encoderUsed: 'webcodecs' | 'ffmpeg';

  if (h264Codec && aacOk) {
    encoderUsed = 'webcodecs';
    mp4Blob = await encodeWithWebCodecs({
      width,
      height,
      fps,
      h264Codec,
      budget,
      mixedAudio,
      offscreen,
      ctx,
      clips,
      motionClips: effectiveMotionClips,
      cues,
      motion,
      fill,
      showSubs: effectiveSubs,
      subtitleStyle,
      signal,
      onProgress,
    });
  } else {
    encoderUsed = 'ffmpeg';
    mp4Blob = await encodeWithServerFfmpeg({
      width,
      height,
      fps,
      budget,
      mixedAudio,
      offscreen,
      ctx,
      clips,
      motionClips: effectiveMotionClips,
      cues,
      motion,
      fill,
      showSubs: effectiveSubs,
      subtitleStyle,
      signal,
      onProgress,
    });
  }

  if (signal.aborted) {
    throw new DOMException('Export cancelled.', 'AbortError');
  }

  onProgress(0.97, 'Inspecting exported MP4 for A/V sync…');
  let inspection: Mp4InspectionReport | null = null;
  let inspectionError: string | undefined;
  try {
    inspection = await inspectExportedMp4(mp4Blob);
  } catch (err) {
    inspectionError = err instanceof Error ? err.message : 'MP4 inspection failed.';
  }

  onProgress(1, 'MP4 export complete.');

  return {
    blob: mp4Blob,
    name: `documentary-${width}x${height}-${fps}fps.mp4`,
    ext: 'mp4',
    encoderUsed,
    fps,
    width,
    height,
    masterClockMs: budget.masterClockMs,
    expectedVideoMs: budget.expectedVideoMs,
    frameCount: budget.frameCount,
    frameRoundingDiffMs: budget.frameRoundingDiffMs,
    audioPeakDb,
    audioClipping,
    inspection,
    inspectionError,
  };
}

async function encodeWithWebCodecs(params: {
  width: number;
  height: number;
  fps: ExportFps;
  h264Codec: string;
  budget: FrameBudget;
  mixedAudio: AudioBuffer;
  offscreen: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  clips: TimelineClip[];
  motionClips?: MotionGraphicClip[];
  cues: Cue[];
  motion: ZoomMotion;
  fill: boolean;
  showSubs: boolean;
  subtitleStyle?: SubtitleStyle;
  signal: AbortSignal;
  onProgress: (ratio: number, message: string) => void;
}): Promise<Blob> {
  const {
    width,
    height,
    fps,
    h264Codec,
    budget,
    mixedAudio,
    offscreen,
    ctx,
    clips,
    motionClips,
    cues,
    motion,
    fill,
    showSubs,
    subtitleStyle,
    signal,
    onProgress,
  } = params;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height, frameRate: fps },
    audio: { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'strict',
  });

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  try {
    const baseCfg = {
      codec: h264Codec,
      width,
      height,
      bitrate: getVideoBitrate(width, height, fps),
      framerate: fps,
    };
    // Use the phone's hardware video encoder when it exists (much faster), otherwise the software one.
    let useHw = false;
    try {
      const sup = await VideoEncoder.isConfigSupported({ ...baseCfg, hardwareAcceleration: 'prefer-hardware' });
      useHw = !!sup.supported;
    } catch {
      useHw = false;
    }
    videoEncoder.configure(useHw ? { ...baseCfg, hardwareAcceleration: 'prefer-hardware' } : baseCfg);
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate: 48000,
      bitrate: 192_000,
    });

    onProgress(0.05, 'Encoding AAC audio track…');
    const ch0 = mixedAudio.getChannelData(0);
    const ch1 = mixedAudio.numberOfChannels > 1 ? mixedAudio.getChannelData(1) : ch0;
    const totalSamples = mixedAudio.length;
    const audioChunkFrames = 1024;

    for (let offset = 0; offset < totalSamples; offset += audioChunkFrames) {
      if (signal.aborted) throw new DOMException('Export cancelled.', 'AbortError');
      if (encoderError) throw encoderError;

      const count = Math.min(audioChunkFrames, totalSamples - offset);
      const planar = new Float32Array(count * 2);
      planar.set(ch0.subarray(offset, offset + count), 0);
      planar.set(ch1.subarray(offset, offset + count), count);

      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: 48000,
        numberOfFrames: count,
        numberOfChannels: 2,
        timestamp: Math.round((offset * 1_000_000) / 48000),
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();

      while (audioEncoder.encodeQueueSize > 16) {
        await new Promise((r) => setTimeout(r, 4));
      }
    }

    const { frameCount } = budget;
    for (let f = 0; f < frameCount; f++) {
      if (signal.aborted) throw new DOMException('Export cancelled.', 'AbortError');
      if (encoderError) throw encoderError;

      const timeMs = Math.round((f * 1000) / fps);
      const timestampUs = Math.round((f * 1_000_000) / fps);
      const nextTimestampUs = Math.round(((f + 1) * 1_000_000) / fps);
      const durationUs = Math.max(1, nextTimestampUs - timestampUs);

      if (f % 15 === 0) await prefetchClips(clips, timeMs, 1500);
      drawCanvasFrame({
        ctx,
        width,
        height,
        timeMs,
        clips,
        motionClips,
        cues,
        totalDurationMs: budget.masterClockMs,
        motion,
        fill,
        showSubs,
        subtitleStyle,
      });

      const frame = new VideoFrame(offscreen, { timestamp: timestampUs, duration: durationUs });
      videoEncoder.encode(frame, { keyFrame: f % (fps * 2) === 0 });
      frame.close();

      if (videoEncoder.encodeQueueSize >= 24) {
        // wait until the encoder has caught up (event based, no polling delay)
        while (videoEncoder.encodeQueueSize >= 8) {
          if (signal.aborted) throw new DOMException('Export cancelled.', 'AbortError');
          await new Promise<void>((resolve) => {
            const done = () => resolve();
            videoEncoder.addEventListener('dequeue', done, { once: true });
            setTimeout(done, 50);
          });
        }
      }

      if (f % 30 === 0 || f === frameCount - 1) {
        onProgress(
          0.08 + 0.85 * ((f + 1) / frameCount),
          `Encoding frame ${f + 1} / ${frameCount} (${fps} FPS)…`
        );
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    onProgress(0.94, 'Finalizing MP4 container…');
    await Promise.all([videoEncoder.flush(), audioEncoder.flush()]);
    if (encoderError) throw encoderError;

    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // ignore
    }
    try {
      if (audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // ignore
    }
  }
}

async function encodeWithServerFfmpeg(params: {
  width: number;
  height: number;
  fps: ExportFps;
  budget: FrameBudget;
  mixedAudio: AudioBuffer;
  offscreen: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  clips: TimelineClip[];
  motionClips?: MotionGraphicClip[];
  cues: Cue[];
  motion: ZoomMotion;
  fill: boolean;
  showSubs: boolean;
  subtitleStyle?: SubtitleStyle;
  signal: AbortSignal;
  onProgress: (ratio: number, message: string) => void;
}): Promise<Blob> {
  const {
    width,
    height,
    fps,
    budget,
    mixedAudio,
    offscreen,
    ctx,
    clips,
    motionClips,
    cues,
    motion,
    fill,
    showSubs,
    subtitleStyle,
    signal,
    onProgress,
  } = params;

  const startResp = await fetch('/api/export/session/start', { method: 'POST', signal });
  const startData = (await startResp.json()) as { sessionId?: string; error?: string };
  if (!startResp.ok || !startData.sessionId) {
    throw new Error(startData.error || 'Could not start FFmpeg export session.');
  }
  const sessionId = startData.sessionId;

  try {
    onProgress(0.05, 'Uploading master WAV audio for FFmpeg mux…');
    const wavBytes = audioBufferToWavBytes(mixedAudio);
    const wavResp = await fetch(`/api/export/session/${sessionId}/audio`, {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: wavBytes.buffer as ArrayBuffer,
      signal,
    });
    if (!wavResp.ok) {
      throw new Error('Failed to upload audio track for FFmpeg export.');
    }

    const { frameCount } = budget;
    for (let f = 0; f < frameCount; f++) {
      if (signal.aborted) throw new DOMException('Export cancelled.', 'AbortError');
      const timeMs = Math.round((f * 1000) / fps);

      await prefetchClips(clips, timeMs, 800);
      drawCanvasFrame({
        ctx,
        width,
        height,
        timeMs,
        clips,
        motionClips,
        cues,
        totalDurationMs: budget.masterClockMs,
        motion,
        fill,
        showSubs,
        subtitleStyle,
      });

      const jpegBlob = await new Promise<Blob>((resolve, reject) =>
        offscreen.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Canvas frame encode failed.'))),
          'image/jpeg',
          0.95
        )
      );

      const frameResp = await fetch(`/api/export/session/${sessionId}/frame/${f}`, {
        method: 'POST',
        headers: { 'Content-Type': 'image/jpeg' },
        body: jpegBlob,
        signal,
      });
      if (!frameResp.ok) {
        throw new Error(`Failed sending frame ${f + 1} to FFmpeg.`);
      }

      if (f % 3 === 0 || f === frameCount - 1) {
        onProgress(
          0.08 + 0.78 * ((f + 1) / frameCount),
          `Rendering frame ${f + 1} / ${frameCount} (${fps} FPS)…`
        );
      }
    }

    onProgress(0.9, 'Encoding constant-FPS H.264 + AAC MP4…');
    const finishResp = await fetch(`/api/export/session/${sessionId}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fps }),
      signal,
    });

    if (!finishResp.ok) {
      const errData = (await finishResp.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || 'FFmpeg MP4 encoding failed.');
    }

    return await finishResp.blob();
  } catch (err) {
    fetch(`/api/export/session/${sessionId}`, { method: 'DELETE' }).catch(() => {});
    throw err;
  }
}
