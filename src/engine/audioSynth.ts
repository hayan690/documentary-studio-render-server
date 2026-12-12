import {
  AudioClip,
  AudioDuckingSettings,
  AudioHeadroomReport,
  Cue,
  SfxClip,
  TrackMuteState,
  VolumeKeyframe,
} from '../types/studio';

export interface PcmBuffer {
  sampleRate: number;
  left: Float32Array;
  right: Float32Array;
}

export interface BuiltInMusicOption {
  id: string;
  label: string;
  description: string;
}

export const SAMPLE_RATE = 44100;

export const BUILTIN_MUSIC_OPTIONS: BuiltInMusicOption[] = [
  { id: 'calm_pad', label: 'Calm pad', description: 'Warm ambient documentary drone pad' },
  { id: 'dark_drone', label: 'Dark drone', description: 'Deep suspenseful investigative undertone' },
  { id: 'tension_pulse', label: 'Tension pulse', description: 'Subtle rhythmic documentary pulse' },
  { id: 'warm_chords', label: 'Warm chords', description: 'Soft reflective harmonic bed' },
  { id: 'soft_piano', label: 'Soft piano-like', description: 'Minimalist delicate bell-piano motif' },
];

export const DEFAULT_BUILT_IN_SFX_NAMES = [
  'Soft click',
  'Whoosh',
  'Pop',
  'Click',
  'Boom',
  'Ding',
  'Riser',
  'Swoosh up',
  'Swoosh down',
  'Long whoosh',
  'Camera shutter',
  'Tick',
  'Thud',
  'Cinematic hit',
  'Sub drop',
  'Tension riser',
  'Glitch',
  'Sparkle',
  'Typewriter key',
  'Heartbeat',
  'Bell',
  'Notification',
  'Paper slide',
  'Low rumble',
  'Time stop',
];

export function linearToDb(linear: number): number {
  if (linear <= 1e-6) return -96;
  return 20 * Math.log10(linear);
}

// Simple seeded pseudo-random generator
function createSeededRandom(seed: number) {
  let s = Math.abs(seed) % 2147483647;
  if (s === 0) s = 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

export function synthesizeBuiltInSfx(name: string): PcmBuffer {
  const sr = SAMPLE_RATE;
  const key = name.toLowerCase().trim();
  let durSec = 0.3;
  if (key === 'long whoosh' || key === 'tension riser' || key === 'riser') {
    durSec = 1.4;
  } else if (key === 'low rumble' || key === 'time stop') {
    durSec = 1.2;
  } else if (key === 'cinematic hit' || key === 'boom' || key === 'sub drop' || key === 'bell') {
    durSec = 1.0;
  } else if (
    key === 'whoosh' ||
    key === 'swoosh up' ||
    key === 'swoosh down' ||
    key === 'sparkle' ||
    key === 'heartbeat'
  ) {
    durSec = 0.55;
  }

  const n = Math.max(1024, Math.floor(sr * durSec));
  const out = new Float32Array(n);
  const rng = createSeededRandom(hashCode(key));
  let phase = 0;
  let phase2 = 0;
  let lp = 0;

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const u = i / n;
    const envDecay = durSec > 1.0 ? 3.2 : durSec > 0.5 ? 6.5 : 16;
    const envExp = Math.exp(-t * envDecay);
    const attack = Math.min(1, i / (sr * 0.008));
    let s = 0;

    switch (key) {
      case 'soft click': {
        const f = 920.0 * Math.exp(-t * 28.0) + 180.0;
        phase += (2 * Math.PI * f) / sr;
        s = Math.sin(phase) * 0.45 * Math.exp(-t * 42);
        break;
      }
      case 'click': {
        const f = 1450.0 * Math.exp(-t * 36.0) + 260.0;
        phase += (2 * Math.PI * f) / sr;
        s =
          (Math.sin(phase) * 0.65 + (rng() * 2 - 1) * 0.2 * Math.exp(-t * 90)) *
          Math.exp(-t * 50);
        break;
      }
      case 'tick': {
        const f = 2200.0;
        phase += (2 * Math.PI * f) / sr;
        s = Math.sin(phase) * Math.exp(-t * 75) * 0.55;
        break;
      }
      case 'typewriter key': {
        const noise = (rng() * 2 - 1) * Math.exp(-t * 65);
        phase += (2 * Math.PI * 1850.0) / sr;
        s = (Math.sin(phase) * 0.4 + noise * 0.7) * Math.exp(-t * 40);
        break;
      }
      case 'camera shutter': {
        const b1 = Math.exp(-t * 80);
        const b2 = t > 0.06 ? Math.exp(-(t - 0.06) * 90) : 0;
        const n1 = rng() * 2 - 1;
        s = n1 * (b1 * 0.65 + b2 * 0.55);
        break;
      }
      case 'pop': {
        const f = 240.0 + 480.0 * Math.exp(-t * 25.0);
        phase += (2 * Math.PI * f) / sr;
        s = Math.sin(phase) * Math.exp(-t * 22) * 0.7;
        break;
      }
      case 'ding':
      case 'notification': {
        phase += (2 * Math.PI * 1174.66) / sr;
        phase2 += (2 * Math.PI * 1760.0) / sr;
        s = (Math.sin(phase) * 0.5 + Math.sin(phase2) * 0.25) * Math.exp(-t * 7);
        break;
      }
      case 'bell': {
        phase += (2 * Math.PI * 880.0) / sr;
        phase2 += (2 * Math.PI * 1320.0) / sr;
        s = (Math.sin(phase) * 0.55 + Math.sin(phase2) * 0.35) * Math.exp(-t * 3.2);
        break;
      }
      case 'sparkle': {
        const f = 1400.0 + 1800.0 * u;
        phase += (2 * Math.PI * f) / sr;
        phase2 += (2 * Math.PI * (f * 1.5)) / sr;
        s = (Math.sin(phase) + Math.sin(phase2) * 0.6) * 0.32 * Math.sin(Math.PI * u);
        break;
      }
      case 'whoosh':
      case 'long whoosh': {
        const raw = rng() * 2 - 1;
        const alpha = 0.04 + 0.28 * Math.sin(Math.PI * u);
        lp += alpha * (raw - lp);
        s = lp * Math.sin(Math.PI * u) * 0.85;
        break;
      }
      case 'swoosh up':
      case 'riser':
      case 'tension riser': {
        const raw = rng() * 2 - 1;
        lp += (0.05 + 0.35 * u) * (raw - lp);
        const toneFreq = 110.0 + 540.0 * u * u;
        phase += (2 * Math.PI * toneFreq) / sr;
        s =
          (lp * 0.55 + Math.sin(phase) * 0.35) *
          Math.pow(u, 0.75) *
          (1 - Math.max(0, (u - 0.92) / 0.08));
        break;
      }
      case 'swoosh down':
      case 'time stop': {
        const f = 420.0 * (1.0 - 0.85 * u) + 38.0;
        phase += (2 * Math.PI * f) / sr;
        const raw = rng() * 2 - 1;
        lp += 0.12 * (raw - lp);
        s = (Math.sin(phase) * 0.5 + lp * 0.35) * (1 - u * 0.85);
        break;
      }
      case 'boom':
      case 'cinematic hit':
      case 'sub drop':
      case 'thud': {
        const fStart = key === 'thud' ? 130.0 : 160.0;
        const fEnd = key === 'sub drop' ? 28.0 : 38.0;
        const f = fEnd + (fStart - fEnd) * Math.exp(-t * 9.0);
        phase += (2 * Math.PI * f) / sr;
        const sub = Math.sin(phase);
        const punch = (rng() * 2 - 1) * Math.exp(-t * 36) * 0.45;
        s = (sub * 0.8 + punch) * Math.exp(-t * (key === 'thud' ? 9 : 3.2));
        break;
      }
      case 'low rumble': {
        phase += (2 * Math.PI * 52.0) / sr;
        const raw = rng() * 2 - 1;
        lp += 0.03 * (raw - lp);
        s = (Math.sin(phase) * 0.45 + lp * 0.6) * Math.sin(Math.PI * u);
        break;
      }
      case 'heartbeat': {
        const b1 = Math.exp(-Math.pow((t - 0.08) / 0.04, 2));
        const b2 = Math.exp(-Math.pow((t - 0.28) / 0.045, 2));
        phase += (2 * Math.PI * 56.0) / sr;
        s = Math.sin(phase) * (b1 * 0.85 + b2 * 0.65);
        break;
      }
      case 'glitch': {
        const step = Math.floor(t * 42);
        const f = 220.0 + ((step * 173) % 1200);
        phase += (2 * Math.PI * f) / sr;
        const sq = Math.sin(phase) >= 0 ? 0.4 : -0.4;
        s = (sq + (rng() * 2 - 1) * 0.25) * envExp;
        break;
      }
      case 'paper slide': {
        const raw = rng() * 2 - 1;
        lp += 0.28 * (raw - lp);
        s = (raw - lp * 0.6) * Math.sin(Math.PI * u) * 0.5;
        break;
      }
      default: {
        phase += (2 * Math.PI * 660.0) / sr;
        s = Math.sin(phase) * envExp * 0.5;
        break;
      }
    }
    const val = s * attack;
    out[i] = Math.max(-0.98, Math.min(0.98, val));
  }

  return { sampleRate: sr, left: out, right: new Float32Array(out) };
}

export function synthesizeBuiltInMusic(id: string, durationSec: number = 16): PcmBuffer {
  const sr = SAMPLE_RATE;
  const n = sr * durationSec;
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  let freqs: number[];
  switch (id) {
    case 'dark_drone':
      freqs = [55.0, 82.41, 110.0, 164.81];
      break;
    case 'tension_pulse':
      freqs = [65.41, 98.0, 130.81, 196.0];
      break;
    case 'warm_chords':
      freqs = [130.81, 164.81, 196.0, 246.94];
      break;
    case 'soft_piano':
      freqs = [220.0, 261.63, 329.63, 392.0];
      break;
    default:
      freqs = [110.0, 164.81, 220.0, 277.18]; // calm_pad
  }

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const loopEnv = Math.min(1.0, t / 0.8) * Math.min(1.0, (durationSec - t) / 0.8);
    let lSum = 0;
    let rSum = 0;

    if (id === 'soft_piano') {
      const noteIdx = Math.floor(t / 2.0) % freqs.length;
      const localT = t % 2.0;
      const f = freqs[noteIdx];
      const noteEnv = Math.exp(-localT * 1.8) * Math.min(1.0, localT / 0.015);
      lSum = (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(4 * Math.PI * f * t)) * noteEnv * 0.45;
      rSum = (Math.sin(2 * Math.PI * f * t + 0.15) + 0.35 * Math.sin(4 * Math.PI * f * t)) * noteEnv * 0.45;
      lSum += Math.sin(2 * Math.PI * 110.0 * t) * 0.12;
      rSum += Math.sin(2 * Math.PI * 110.0 * t + 0.2) * 0.12;
    } else if (id === 'tension_pulse') {
      const pulse = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 1.5 * t), 3.0);
      for (let k = 0; k < freqs.length; k++) {
        const f = freqs[k];
        lSum += Math.sin(2 * Math.PI * f * t) * (0.14 / (k + 1)) * pulse;
        rSum += Math.sin(2 * Math.PI * (f * 1.002) * t + k) * (0.14 / (k + 1)) * pulse;
      }
    } else {
      for (let k = 0; k < freqs.length; k++) {
        const f = freqs[k];
        const mod = 0.75 + 0.25 * Math.sin(2 * Math.PI * (0.08 * (k + 1)) * t);
        lSum += Math.sin(2 * Math.PI * f * t) * 0.12 * mod;
        rSum += Math.sin(2 * Math.PI * (f * 1.003) * t + 0.4 * k) * 0.12 * mod;
      }
    }

    left[i] = Math.max(-0.85, Math.min(0.85, lSum * loopEnv));
    right[i] = Math.max(-0.85, Math.min(0.85, rSum * loopEnv));
  }

  return { sampleRate: sr, left, right };
}

export function computePeaks(pcm: PcmBuffer, bins: number = 180): number[] {
  const frames = pcm.left.length;
  if (frames === 0) return new Array(bins).fill(0);
  const step = Math.max(1, Math.floor(frames / bins));
  const peaks: number[] = [];

  for (let b = 0; b < bins; b++) {
    const start = b * step;
    const end = Math.min(frames, start + step);
    let pk = 0;
    for (let i = start; i < end; i++) {
      const v = Math.max(Math.abs(pcm.left[i]), Math.abs(pcm.right[i]));
      if (v > pk) pk = v;
    }
    peaks.push(Math.max(0, Math.min(1, pk)));
  }

  return peaks;
}

export function computeNormalizeGain(pcm: PcmBuffer | null, normalize: boolean): number {
  if (!normalize || !pcm || pcm.left.length === 0) return 1.0;
  let peak = 0;
  for (let i = 0; i < pcm.left.length; i += 8) {
    const v = Math.max(Math.abs(pcm.left[i]), Math.abs(pcm.right[i]));
    if (v > peak) peak = v;
  }
  if (peak < 1e-4) return 1.0;
  return Math.max(0.2, Math.min(4.0, 0.891 / peak));
}

export function buildMusicDuckingCurve(
  totalDurationMs: number,
  voicePcm: PcmBuffer | null,
  voiceClips: AudioClip[],
  cues: Cue[],
  voiceMuted: boolean,
  ducking: AudioDuckingSettings
): Float32Array {
  const bins = Math.max(1, Math.floor(totalDurationMs / 25) + 1);
  const curve = new Float32Array(bins).fill(1.0);
  if (!ducking.enabled || voiceMuted) return curve;

  const thresholdLinear = Math.pow(10, ducking.thresholdDb / 20);
  const hasVoiceActivity = new Uint8Array(bins);

  if (voicePcm && voiceClips.length > 0) {
    for (const vc of voiceClips) {
      const b0 = Math.max(0, Math.min(bins - 1, Math.floor(vc.startMs / 25)));
      const b1 = Math.max(0, Math.min(bins - 1, Math.floor(vc.endMs / 25)));
      for (let b = b0; b <= b1; b++) {
        const timelineMs = b * 25;
        const pcmMs = vc.offsetMs + (timelineMs - vc.startMs);
        const s0 = Math.max(
          0,
          Math.min(voicePcm.left.length - 1, Math.floor((pcmMs * voicePcm.sampleRate) / 1000))
        );
        const s1 = Math.min(voicePcm.left.length, s0 + Math.floor(voicePcm.sampleRate / 40));
        let peak = 0;
        for (let s = s0; s < s1; s += 4) {
          const v = Math.abs(voicePcm.left[s]);
          if (v > peak) peak = v;
        }
        if (peak * vc.volume >= thresholdLinear) {
          hasVoiceActivity[b] = 1;
        }
      }
    }
  } else {
    for (const cue of cues) {
      const b0 = Math.max(0, Math.min(bins - 1, Math.floor(cue.startMs / 25)));
      const b1 = Math.max(0, Math.min(bins - 1, Math.floor(cue.endMs / 25)));
      for (let b = b0; b <= b1; b++) {
        hasVoiceActivity[b] = 1;
      }
    }
  }

  const attackStep = Math.max(0.05, Math.min(1.0, 25 / Math.max(25, ducking.attackMs)));
  const releaseStep = Math.max(0.02, Math.min(1.0, 25 / Math.max(25, ducking.releaseMs)));
  let current = ducking.inPauses;

  for (let b = 0; b < bins; b++) {
    const target = hasVoiceActivity[b] ? ducking.duringNarration : ducking.inPauses;
    if (target < current) {
      current += (target - current) * attackStep;
    } else {
      current += (target - current) * releaseStep;
    }
    curve[b] = Math.max(0.05, Math.min(1.0, current));
  }

  return curve;
}

export function evalVolumeAt(
  tNorm: number,
  baseVolume: number,
  fadeInMs: number,
  fadeOutMs: number,
  localMs: number,
  clipDurMs: number,
  keyframes?: VolumeKeyframe[] | null
): number {
  let gain = baseVolume;
  if (keyframes && keyframes.length > 0) {
    const sorted = [...keyframes].sort((a, b) => a.t - b.t);
    if (tNorm <= sorted[0].t) {
      gain = sorted[0].volume;
    } else if (tNorm >= sorted[sorted.length - 1].t) {
      gain = sorted[sorted.length - 1].volume;
    } else {
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        if (tNorm >= a.t && tNorm <= b.t) {
          const u = (tNorm - a.t) / Math.max(1e-4, b.t - a.t);
          gain = a.volume + (b.volume - a.volume) * u;
          break;
        }
      }
    }
  }
  if (fadeInMs > 0 && localMs < fadeInMs) {
    gain *= Math.max(0, Math.min(1, localMs / fadeInMs));
  }
  const rem = clipDurMs - localMs;
  if (fadeOutMs > 0 && rem < fadeOutMs) {
    gain *= Math.max(0, Math.min(1, rem / fadeOutMs));
  }
  return Math.max(0, gain);
}

export function analyzeAudioHeadroom(
  voicePcm: PcmBuffer | null,
  musicPcm: PcmBuffer | null,
  voiceClips: AudioClip[],
  musicClips: AudioClip[],
  sfxClips: SfxClip[],
  sfxMap: Record<string, PcmBuffer>,
  mutes: TrackMuteState,
  ducking: AudioDuckingSettings
): AudioHeadroomReport {
  let voiceMax = 0;
  if (!mutes.voice && voicePcm) {
    let maxG = 1.0;
    for (const vc of voiceClips) {
      const g = vc.volume * computeNormalizeGain(voicePcm, vc.normalize);
      if (g > maxG) maxG = g;
    }
    voiceMax = 0.85 * maxG;
  }

  let musicMax = 0;
  if (!mutes.music && musicPcm) {
    const duckCap = ducking.enabled ? Math.max(ducking.duringNarration, ducking.inPauses) : 1.0;
    let maxG = 0.5;
    for (const mc of musicClips) {
      const g = mc.volume * computeNormalizeGain(musicPcm, mc.normalize);
      if (g > maxG) maxG = g;
    }
    musicMax = 0.7 * maxG * duckCap;
  }

  let sfxMax = 0;
  if (!mutes.sfx && sfxClips.length > 0) {
    for (const sc of sfxClips) {
      if (sfxMap[sc.sfxName] && sc.volume > sfxMax) {
        sfxMax = sc.volume;
      }
    }
    sfxMax *= 0.8;
  }

  const combined = voiceMax + musicMax * 0.7 + sfxMax * 0.7;
  const peakDb = linearToDb(combined);
  const clipping = combined > 0.98;
  const scale = clipping ? Math.max(0.45, Math.min(0.95, 0.9 / combined)) : 1.0;

  return {
    estimatedPeakLinear: combined,
    estimatedPeakDb: peakDb,
    isClippingRisk: clipping,
    recommendedVoiceScale: scale,
    recommendedMusicScale: scale,
    recommendedSfxScale: scale,
    summary: clipping
      ? `Estimated mix peak ${peakDb.toFixed(1)} dBFS risks clipping.`
      : `Estimated peak ${peakDb.toFixed(1)} dBFS — clean headroom.`,
  };
}

export function mixMasterPcm(
  masterClockMs: LongOrNum,
  voicePcm: PcmBuffer | null,
  musicPcm: PcmBuffer | null,
  voiceClips: AudioClip[],
  musicClips: AudioClip[],
  sfxClips: SfxClip[],
  cues: Cue[],
  sfxMap: Record<string, PcmBuffer>,
  mutes: TrackMuteState,
  ducking: AudioDuckingSettings
): PcmBuffer {
  const masterMs = Number(masterClockMs);
  const sr = SAMPLE_RATE;
  const totalFrames = Math.max(1, Math.floor((masterMs * sr) / 1000));
  const outL = new Float32Array(totalFrames);
  const outR = new Float32Array(totalFrames);
  const duckCurve = buildMusicDuckingCurve(masterMs, voicePcm, voiceClips, cues, mutes.voice, ducking);

  // 1. Voice
  if (!mutes.voice && voicePcm && voicePcm.left.length > 0) {
    for (const vc of voiceClips) {
      const clipDurMs = Math.max(1, vc.endMs - vc.startMs);
      const norm = computeNormalizeGain(voicePcm, vc.normalize);
      const fStart = Math.max(0, Math.min(totalFrames, Math.floor((vc.startMs * sr) / 1000)));
      const fEnd = Math.max(0, Math.min(totalFrames, Math.floor((vc.endMs * sr) / 1000)));
      const srcOffsetFrames = Math.max(0, Math.floor((vc.offsetMs * sr) / 1000));

      for (let f = fStart; f < fEnd; f++) {
        const localFrame = f - fStart;
        const srcIdx = srcOffsetFrames + localFrame;
        if (srcIdx >= voicePcm.left.length) break;
        const localMs = (localFrame * 1000) / sr;
        const tNorm = localMs / clipDurMs;
        const g =
          evalVolumeAt(
            tNorm,
            vc.volume,
            vc.fadeInMs,
            vc.fadeOutMs,
            localMs,
            clipDurMs,
            vc.volumeKeyframes
          ) * norm;
        outL[f] += voicePcm.left[srcIdx] * g;
        outR[f] += voicePcm.right[srcIdx] * g;
      }
    }
  }

  // 2. Music
  if (!mutes.music && musicPcm && musicPcm.left.length > 0) {
    for (const mc of musicClips) {
      const clipDurMs = Math.max(1, mc.endMs - mc.startMs);
      const norm = computeNormalizeGain(musicPcm, mc.normalize);
      const fStart = Math.max(0, Math.min(totalFrames, Math.floor((mc.startMs * sr) / 1000)));
      const fEnd = Math.max(0, Math.min(totalFrames, Math.floor((mc.endMs * sr) / 1000)));
      const srcOffsetFrames = Math.max(0, Math.floor((mc.offsetMs * sr) / 1000));

      for (let f = fStart; f < fEnd; f++) {
        const localFrame = f - fStart;
        const srcIdx = (srcOffsetFrames + localFrame) % musicPcm.left.length;
        const localMs = (localFrame * 1000) / sr;
        const timelineMs = (f * 1000) / sr;
        const tNorm = localMs / clipDurMs;
        const duckBin = Math.max(0, Math.min(duckCurve.length - 1, Math.floor(timelineMs / 25)));
        const duckG = ducking.enabled ? duckCurve[duckBin] : 1.0;
        const g =
          evalVolumeAt(
            tNorm,
            mc.volume,
            mc.fadeInMs,
            mc.fadeOutMs,
            localMs,
            clipDurMs,
            mc.volumeKeyframes
          ) *
          norm *
          duckG;
        outL[f] += musicPcm.left[srcIdx] * g;
        outR[f] += musicPcm.right[srcIdx] * g;
      }
    }
  }

  // 3. SFX
  if (!mutes.sfx) {
    for (const sc of sfxClips) {
      const pcm = sfxMap[sc.sfxName];
      if (!pcm || pcm.left.length === 0) continue;
      const rate = Math.max(0.25, Math.min(4.0, sc.playbackRate));
      const clipDurMs = Math.max(1, sc.endMs - sc.startMs);
      const fStart = Math.max(0, Math.min(totalFrames, Math.floor((sc.startMs * sr) / 1000)));
      const fEnd = Math.max(0, Math.min(totalFrames, Math.floor((sc.endMs * sr) / 1000)));

      for (let f = fStart; f < fEnd; f++) {
        const localFrame = f - fStart;
        const srcFloat = localFrame * rate;
        let srcIdx = Math.floor(srcFloat);
        if (sc.loop) {
          srcIdx = srcIdx % pcm.left.length;
        } else if (srcIdx >= pcm.left.length) {
          break;
        }
        const localMs = (localFrame * 1000) / sr;
        const tNorm = localMs / clipDurMs;
        const g = evalVolumeAt(
          tNorm,
          sc.volume,
          sc.fadeInMs,
          sc.fadeOutMs,
          localMs,
          clipDurMs,
          sc.volumeKeyframes
        );
        outL[f] += pcm.left[srcIdx] * g;
        outR[f] += pcm.right[srcIdx] * g;
      }
    }
  }

  // Soft-clip safety limiter
  for (let i = 0; i < totalFrames; i++) {
    if (Math.abs(outL[i]) > 0.96) outL[i] = Math.tanh(outL[i]);
    if (Math.abs(outR[i]) > 0.96) outR[i] = Math.tanh(outR[i]);
  }

  return { sampleRate: sr, left: outL, right: outR };
}

type LongOrNum = number | bigint;

/**
 * Web Audio API audio decoder and player
 */
let sharedAudioCtx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioCtx = new AudioCtx({ sampleRate: SAMPLE_RATE });
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export async function decodeAudioBlob(blob: Blob): Promise<PcmBuffer> {
  const ctx = getAudioContext();
  const arrayBuf = await blob.arrayBuffer();
  const audioBuf = await ctx.decodeAudioData(arrayBuf);
  const left = audioBuf.getChannelData(0);
  const right = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : new Float32Array(left);
  return {
    sampleRate: audioBuf.sampleRate,
    left: new Float32Array(left),
    right: new Float32Array(right),
  };
}

export class LiveWebAudioPlayer {
  private activeSource: AudioBufferSourceNode | null = null;
  private activeNodes: AudioNode[] = [];
  private activeTimers: number[] = [];
  private playing = false;

  getIsPlaying(): boolean {
    return this.playing;
  }

  private toArrayBufferFloat32(src: Float32Array): Float32Array<ArrayBuffer> {
    const copy = new Float32Array(new ArrayBuffer(src.length * 4));
    copy.set(src);
    return copy;
  }

  private createAudioBuffer(ctx: AudioContext, pcm: PcmBuffer): AudioBuffer {
    const buf = ctx.createBuffer(2, pcm.left.length, pcm.sampleRate);
    buf.copyToChannel(this.toArrayBufferFloat32(pcm.left), 0);
    buf.copyToChannel(this.toArrayBufferFloat32(pcm.right), 1);
    return buf;
  }

  playOnce(pcm: PcmBuffer, volume: number = 1.0) {
    this.stop();
    if (pcm.left.length === 0) return;
    const ctx = getAudioContext();
    const buf = this.createAudioBuffer(ctx, pcm);

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(2, volume));

    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    this.activeSource = src;
    this.activeNodes.push(src, gain);
    this.playing = true;

    src.onended = () => {
      if (this.activeSource === src) {
        this.activeSource = null;
        this.playing = false;
      }
    };
  }

  startStreamFrom(pcm: PcmBuffer, startMs: number, onEnded?: () => void) {
    this.stop();
    if (pcm.left.length === 0) return;
    const ctx = getAudioContext();
    const buf = this.createAudioBuffer(ctx, pcm);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);

    const offsetSec = Math.max(0, startMs / 1000);
    src.start(0, offsetSec);
    this.activeSource = src;
    this.activeNodes.push(src);
    this.playing = true;

    src.onended = () => {
      if (this.activeSource === src) {
        this.activeSource = null;
        this.playing = false;
        onEnded?.();
      }
    };
  }

  /**
   * Instant, zero-lag multitrack Web Audio playback using native AudioBufferSourceNodes
   * instead of blocking the main thread with a giant raw PCM mix loop.
   */
  startMultitrackFrom(
    startMs: number,
    totalDurationMs: number,
    voicePcm: PcmBuffer | null,
    musicPcm: PcmBuffer | null,
    voiceClips: AudioClip[],
    musicClips: AudioClip[],
    sfxClips: SfxClip[],
    sfxMap: Record<string, PcmBuffer>,
    mutes: TrackMuteState,
    ducking: AudioDuckingSettings
  ) {
    this.stop();
    const ctx = getAudioContext();
    const now = ctx.currentTime;
    this.playing = true;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.92;
    masterGain.connect(ctx.destination);
    this.activeNodes.push(masterGain);

    const scheduleTrackClips = (
      pcm: PcmBuffer | null,
      clips: AudioClip[],
      isMusic: boolean
    ) => {
      if (!pcm || pcm.left.length === 0 || clips.length === 0) return;
      const buf = this.createAudioBuffer(ctx, pcm);
      const bufDurSec = buf.duration;

      for (const c of clips) {
        if (c.endMs <= startMs) continue;
        const clipStartOffsetMs = Math.max(0, startMs - c.startMs);
        const delaySec = Math.max(0, (c.startMs - startMs) / 1000);
        const playDurSec = Math.max(0.01, (c.endMs - Math.max(startMs, c.startMs)) / 1000);
        const srcOffsetSec = (c.offsetMs + clipStartOffsetMs) / 1000;
        if (srcOffsetSec >= bufDurSec) continue;

        const src = ctx.createBufferSource();
        src.buffer = buf;
        const gain = ctx.createGain();

        let vol = Math.max(0, Math.min(1.8, c.volume));
        if (isMusic && ducking.enabled && !mutes.voice && voiceClips.length > 0) {
          vol *= ducking.duringNarration;
        }
        gain.gain.setValueAtTime(vol, now + delaySec);

        src.connect(gain);
        gain.connect(masterGain);
        src.start(now + delaySec, srcOffsetSec, Math.min(playDurSec, bufDurSec - srcOffsetSec));
        this.activeNodes.push(src, gain);
      }
    };

    if (!mutes.voice) {
      scheduleTrackClips(voicePcm, voiceClips, false);
    }
    if (!mutes.music) {
      scheduleTrackClips(musicPcm, musicClips, true);
    }

    if (!mutes.sfx && sfxClips.length > 0) {
      const cachedBuffers = new Map<string, AudioBuffer>();
      for (const sfx of sfxClips) {
        if (sfx.endMs <= startMs || sfx.startMs > totalDurationMs) continue;
        const pcm = sfxMap[sfx.sfxName];
        if (!pcm || pcm.left.length === 0) continue;

        let buf = cachedBuffers.get(sfx.sfxName);
        if (!buf) {
          buf = this.createAudioBuffer(ctx, pcm);
          cachedBuffers.set(sfx.sfxName, buf);
        }

        const delaySec = Math.max(0, (sfx.startMs - startMs) / 1000);
        const offsetSec = Math.max(0, (startMs - sfx.startMs) / 1000);
        const durSec = Math.max(0.02, (sfx.endMs - Math.max(startMs, sfx.startMs)) / 1000);

        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = Math.max(0.25, Math.min(3, sfx.playbackRate || 1));
        src.loop = Boolean(sfx.loop);

        const gain = ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(1.8, sfx.volume));

        src.connect(gain);
        gain.connect(masterGain);
        src.start(now + delaySec, offsetSec % Math.max(0.01, buf.duration), durSec);
        this.activeNodes.push(src, gain);
      }
    }
  }

  stop() {
    this.playing = false;
    for (const id of this.activeTimers) {
      clearTimeout(id);
    }
    this.activeTimers = [];

    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioBufferSourceNode).stop === 'function') {
          (node as AudioBufferSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignored
      }
    }
    this.activeNodes = [];
    this.activeSource = null;
  }
}

