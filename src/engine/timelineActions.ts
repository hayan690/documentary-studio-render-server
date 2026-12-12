import {
  ImageAsset,
  Cue,
  VideoClip,
  AudioClip,
  SfxClip,
  MotionGraphicClip,
  TimelineSnapshot,
  ProjectStyle,
  TimelineSelection,
  TrackType,
  PersistedProjectPayload,
  SubtitleStyle,
  AudioDuckingSettings,
} from '../types/studio';

let idCounter = 100;

export function nextClipId(prefix: string): string {
  idCounter++;
  return `${prefix}_${idCounter}`;
}

export const MIX_TRANSITIONS = [
  'cross',
  'fade',
  'dissolveWarm',
  'wipeLeft',
  'wipeRight',
  'iris',
  'zoomIn',
  'left',
  'blur',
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

export function getMasterClockDurationMs(
  voiceAsset: { durationMs: number } | null | undefined,
  musicAsset: { durationMs: number } | null | undefined,
  snapshot: TimelineSnapshot
): number {
  if (voiceAsset && voiceAsset.durationMs > 0) {
    return voiceAsset.durationMs;
  }
  const maxVoiceClip = Math.max(0, ...snapshot.voiceClips.map((c) => c.endMs));
  if (maxVoiceClip > 0) return maxVoiceClip;
  const maxCue = Math.max(0, ...snapshot.cues.map((c) => c.endMs));
  const maxVideo = Math.max(0, ...snapshot.videoClips.map((c) => c.endMs));
  const maxMusic = Math.max(
    0,
    ...snapshot.musicClips.map((c) => c.endMs),
    musicAsset?.durationMs || 0
  );
  const maxGfx = Math.max(0, ...snapshot.motionClips.map((c) => c.endMs));
  return Math.max(1000, Math.max(maxCue, maxVideo, maxMusic, maxGfx, 9000));
}

export function computeStartTimesMs(
  images: ImageAsset[],
  cues: Cue[],
  totalMs: number,
  mode: string
): number[] {
  if (images.length === 0) return [];
  const n = images.length;
  const safeTotal = Math.max(n * 400, totalMs);

  if (mode === 'line' && cues.length > 0) {
    const rawStarts = images.map((img, idx) => {
      const cueIdx = Math.max(0, Math.min(cues.length - 1, (img.cue ?? idx + 1) - 1));
      return cues[cueIdx].startMs;
    });
    const monotonic: number[] = [];
    let prev = -1;
    for (const s of rawStarts) {
      const clamped = Math.max(prev + 250, Math.min(safeTotal - 250, s));
      monotonic.push(clamped);
      prev = clamped;
    }
    if (monotonic.length > 0) monotonic[0] = 0;
    return monotonic;
  }

  // "spread" mode evenly distributes across total duration
  const spanPerImg = safeTotal / n;
  return Array.from({ length: n }, (_, i) => Math.floor(i * spanPerImg));
}

export function pickTransition(choice: string, index: number): string {
  if (choice === 'mix') {
    return MIX_TRANSITIONS[index % MIX_TRANSITIONS.length];
  }
  return choice;
}

export function pickAutoSfx(choice: string, index: number): string {
  if (choice === 'mix') {
    const pool = ['Soft click', 'Whoosh', 'Pop', 'Camera shutter', 'Paper slide'];
    return pool[index % pool.length];
  }
  return choice;
}

export function buildAutoVideoClips(
  images: ImageAsset[],
  cues: Cue[],
  totalMs: number,
  style: ProjectStyle
): VideoClip[] {
  if (images.length === 0) return [];
  const starts = computeStartTimesMs(images, cues, totalMs, style.mode);

  return images.map((img, idx) => {
    const start = starts[idx];
    const end =
      idx < images.length - 1
        ? Math.max(start + 150, starts[idx + 1])
        : Math.max(start + 400, totalMs);

    return {
      id: nextClipId('vid'),
      imgId: img.id,
      startMs: start,
      endMs: end,
      in: pickTransition(style.allIn, idx),
      out: pickTransition(style.allOut, idx),
    };
  });
}

export function syncAutoSfxForCuts(
  snapshot: TimelineSnapshot,
  allSfxChoice: string,
  vol: number,
  availableSfxDurationsMs: Record<string, number>
): SfxClip[] {
  const manualOrEdited = snapshot.sfxClips.filter((c) => c.manual || !c.autoKey);
  if (!allSfxChoice) return manualOrEdited;

  const suppressed = new Set(snapshot.suppressedAutoSfxKeys);
  const autoClips: SfxClip[] = [];
  const clips = snapshot.videoClips;

  for (let i = 1; i < clips.length; i++) {
    const cutMs = clips[i].startMs;
    const key = `cut_${clips[i].id}_${cutMs}`;
    if (suppressed.has(key)) continue;

    const sfxName = pickAutoSfx(allSfxChoice, i);
    const naturalDur = availableSfxDurationsMs[sfxName] ?? 450;

    autoClips.push({
      id: nextClipId('sfx'),
      sfxName,
      startMs: Math.max(0, cutMs - 40),
      endMs: Math.max(0, cutMs - 40) + Math.max(150, Math.min(2500, naturalDur)),
      volume: vol,
      autoKey: key,
      manual: false,
      fadeInMs: 0,
      fadeOutMs: 0,
      playbackRate: 1,
      loop: false,
    });
  }

  return [...manualOrEdited, ...autoClips].sort((a, b) => a.startMs - b.startMs);
}

export function applyGlobalStylePreservingEdits(
  snapshot: TimelineSnapshot,
  images: ImageAsset[],
  totalMs: number,
  style: ProjectStyle,
  availableSfxDurationsMs: Record<string, number>
): TimelineSnapshot {
  let rebuilt: VideoClip[];

  if (snapshot.hasManualVideoTiming && snapshot.videoClips.length > 0) {
    rebuilt = snapshot.videoClips.map((existing, idx) => ({
      ...existing,
      in: existing.manualIn ? existing.in : pickTransition(style.allIn, idx),
      out: existing.manualOut ? existing.out : pickTransition(style.allOut, idx),
    }));
  } else {
    const existingByImg = new Map(snapshot.videoClips.map((c) => [c.imgId, c]));
    const fresh = buildAutoVideoClips(images, snapshot.cues, totalMs, style);

    rebuilt = fresh.map((c, idx) => {
      const prev = existingByImg.get(c.imgId);
      if (prev) {
        return {
          ...c,
          id: prev.id,
          in: prev.manualIn ? prev.in : pickTransition(style.allIn, idx),
          out: prev.manualOut ? prev.out : pickTransition(style.allOut, idx),
          manualIn: prev.manualIn,
          manualOut: prev.manualOut,
          cameraMode: prev.cameraMode,
          cameraKeyframes: prev.cameraKeyframes,
          cameraShake: prev.cameraShake,
          cameraReason: prev.cameraReason,
          manualCamera: prev.manualCamera,
          adjustments: prev.adjustments,
        };
      }
      return c;
    });
  }

  const nextSnap: TimelineSnapshot = {
    ...snapshot,
    videoClips: rebuilt,
  };

  const syncedSfx = syncAutoSfxForCuts(
    nextSnap,
    style.allSfx,
    style.vol,
    availableSfxDurationsMs
  );

  return {
    ...nextSnap,
    sfxClips: syncedSfx,
  };
}

export function moveClip(
  snapshot: TimelineSnapshot,
  track: TrackType,
  id: string,
  newStartMs: number
): TimelineSnapshot {
  const clampedStart = Math.max(0, newStartMs);

  switch (track) {
    case 'VIDEO': {
      const next = snapshot.videoClips
        .map((c) => {
          if (c.id === id) {
            const dur = Math.max(100, c.endMs - c.startMs);
            return { ...c, startMs: clampedStart, endMs: clampedStart + dur, manualTiming: true };
          }
          return c;
        })
        .sort((a, b) => a.startMs - b.startMs);
      return { ...snapshot, videoClips: next, hasManualVideoTiming: true };
    }
    case 'SUBTITLES': {
      const next = snapshot.cues
        .map((c) => {
          if (c.id === id) {
            const dur = Math.max(200, c.endMs - c.startMs);
            return { ...c, startMs: clampedStart, endMs: clampedStart + dur };
          }
          return c;
        })
        .sort((a, b) => a.startMs - b.startMs);
      return { ...snapshot, cues: next };
    }
    case 'VOICE': {
      const next = snapshot.voiceClips
        .map((c) => {
          if (c.id === id) {
            const dur = Math.max(100, c.endMs - c.startMs);
            return { ...c, startMs: clampedStart, endMs: clampedStart + dur, manualTiming: true };
          }
          return c;
        })
        .sort((a, b) => a.startMs - b.startMs);
      return { ...snapshot, voiceClips: next };
    }
    case 'MUSIC': {
      const next = snapshot.musicClips
        .map((c) => {
          if (c.id === id) {
            const dur = Math.max(100, c.endMs - c.startMs);
            return { ...c, startMs: clampedStart, endMs: clampedStart + dur, manualTiming: true };
          }
          return c;
        })
        .sort((a, b) => a.startMs - b.startMs);
      return { ...snapshot, musicClips: next };
    }
    case 'SFX': {
      const next = snapshot.sfxClips
        .map((c) => {
          if (c.id === id) {
            const dur = Math.max(80, c.endMs - c.startMs);
            return {
              ...c,
              startMs: clampedStart,
              endMs: clampedStart + dur,
              manual: true,
              autoKey: null,
            };
          }
          return c;
        })
        .sort((a, b) => a.startMs - b.startMs);
      return { ...snapshot, sfxClips: next };
    }
    case 'GRAPHICS': {
      const next = snapshot.motionClips
        .map((c) => {
          if (c.id === id) {
            const dur = Math.max(300, c.endMs - c.startMs);
            return { ...c, startMs: clampedStart, endMs: clampedStart + dur };
          }
          return c;
        })
        .sort((a, b) => a.startMs - b.startMs);
      return { ...snapshot, motionClips: next };
    }
  }
}

export function splitAtPlayhead(
  snapshot: TimelineSnapshot,
  selection: TimelineSelection | null,
  playheadMs: number
): [TimelineSnapshot, TimelineSelection | null] {
  if (!selection) return [snapshot, null];
  const t = playheadMs;

  switch (selection.track) {
    case 'VIDEO': {
      const clip = snapshot.videoClips.find((c) => c.id === selection.id);
      if (!clip || t <= clip.startMs + 80 || t >= clip.endMs - 80) return [snapshot, selection];
      const left: VideoClip = { ...clip, endMs: t, manualTiming: true };
      const rightId = nextClipId('vid');
      const right: VideoClip = { ...clip, id: rightId, startMs: t, manualTiming: true };
      const next = snapshot.videoClips.flatMap((c) => (c.id === clip.id ? [left, right] : [c]));
      return [
        { ...snapshot, videoClips: next, hasManualVideoTiming: true },
        { track: 'VIDEO', id: rightId },
      ];
    }
    case 'SUBTITLES': {
      const cue = snapshot.cues.find((c) => c.id === selection.id);
      if (!cue || t <= cue.startMs + 100 || t >= cue.endMs - 100) return [snapshot, selection];
      const words = cue.text
        .trim()
        .split(/\s+/)
        .filter((w) => w.length > 0);
      const ratio = Math.max(0.15, Math.min(0.85, (t - cue.startMs) / Math.max(1, cue.endMs - cue.startMs)));
      const splitIdx = Math.max(1, Math.min(Math.max(1, words.length - 1), Math.floor(words.length * ratio)));
      const leftText = words.length > 1 ? words.slice(0, splitIdx).join(' ') : cue.text;
      const rightText = words.length > 1 ? words.slice(splitIdx).join(' ') : cue.text;
      const left: Cue = { ...cue, endMs: t, text: leftText };
      const rightId = nextClipId('cue');
      const right: Cue = { ...cue, id: rightId, startMs: t, text: rightText };
      const next = snapshot.cues.flatMap((c) => (c.id === cue.id ? [left, right] : [c]));
      return [{ ...snapshot, cues: next }, { track: 'SUBTITLES', id: rightId }];
    }
    case 'VOICE': {
      const clip = snapshot.voiceClips.find((c) => c.id === selection.id);
      if (!clip || t <= clip.startMs + 80 || t >= clip.endMs - 80) return [snapshot, selection];
      const left: AudioClip = { ...clip, endMs: t, manualTiming: true };
      const rightId = nextClipId('voc');
      const right: AudioClip = {
        ...clip,
        id: rightId,
        startMs: t,
        offsetMs: clip.offsetMs + (t - clip.startMs),
        manualTiming: true,
      };
      const next = snapshot.voiceClips.flatMap((c) => (c.id === clip.id ? [left, right] : [c]));
      return [{ ...snapshot, voiceClips: next }, { track: 'VOICE', id: rightId }];
    }
    case 'MUSIC': {
      const clip = snapshot.musicClips.find((c) => c.id === selection.id);
      if (!clip || t <= clip.startMs + 80 || t >= clip.endMs - 80) return [snapshot, selection];
      const left: AudioClip = { ...clip, endMs: t, manualTiming: true };
      const rightId = nextClipId('mus');
      const right: AudioClip = {
        ...clip,
        id: rightId,
        startMs: t,
        offsetMs: clip.offsetMs + (t - clip.startMs),
        manualTiming: true,
      };
      const next = snapshot.musicClips.flatMap((c) => (c.id === clip.id ? [left, right] : [c]));
      return [{ ...snapshot, musicClips: next }, { track: 'MUSIC', id: rightId }];
    }
    case 'SFX': {
      const clip = snapshot.sfxClips.find((c) => c.id === selection.id);
      if (!clip || t <= clip.startMs + 60 || t >= clip.endMs - 60) return [snapshot, selection];
      const left: SfxClip = { ...clip, endMs: t, manual: true, autoKey: null };
      const rightId = nextClipId('sfx');
      const right: SfxClip = { ...clip, id: rightId, startMs: t, manual: true, autoKey: null };
      const next = snapshot.sfxClips.flatMap((c) => (c.id === clip.id ? [left, right] : [c]));
      return [{ ...snapshot, sfxClips: next }, { track: 'SFX', id: rightId }];
    }
    case 'GRAPHICS': {
      const clip = snapshot.motionClips.find((c) => c.id === selection.id);
      if (!clip || t <= clip.startMs + 150 || t >= clip.endMs - 150) return [snapshot, selection];
      const left: MotionGraphicClip = { ...clip, endMs: t };
      const rightId = nextClipId('gfx');
      const right: MotionGraphicClip = { ...clip, id: rightId, startMs: t };
      const next = snapshot.motionClips.flatMap((c) => (c.id === clip.id ? [left, right] : [c]));
      return [{ ...snapshot, motionClips: next }, { track: 'GRAPHICS', id: rightId }];
    }
  }
}

export function duplicateSelection(
  snapshot: TimelineSnapshot,
  selection: TimelineSelection | null
): [TimelineSnapshot, TimelineSelection | null] {
  if (!selection) return [snapshot, null];

  switch (selection.track) {
    case 'VIDEO': {
      const c = snapshot.videoClips.find((item) => item.id === selection.id);
      if (!c) return [snapshot, selection];
      const dur = Math.max(200, c.endMs - c.startMs);
      const nid = nextClipId('vid');
      const copy: VideoClip = {
        ...c,
        id: nid,
        startMs: c.endMs,
        endMs: c.endMs + dur,
        manualTiming: true,
      };
      return [
        {
          ...snapshot,
          videoClips: [...snapshot.videoClips, copy].sort((a, b) => a.startMs - b.startMs),
          hasManualVideoTiming: true,
        },
        { track: 'VIDEO', id: nid },
      ];
    }
    case 'SUBTITLES': {
      const c = snapshot.cues.find((item) => item.id === selection.id);
      if (!c) return [snapshot, selection];
      const dur = Math.max(200, c.endMs - c.startMs);
      const nid = nextClipId('cue');
      const copy: Cue = { ...c, id: nid, startMs: c.endMs, endMs: c.endMs + dur };
      return [
        { ...snapshot, cues: [...snapshot.cues, copy].sort((a, b) => a.startMs - b.startMs) },
        { track: 'SUBTITLES', id: nid },
      ];
    }
    case 'VOICE': {
      const c = snapshot.voiceClips.find((item) => item.id === selection.id);
      if (!c) return [snapshot, selection];
      const dur = Math.max(200, c.endMs - c.startMs);
      const nid = nextClipId('voc');
      const copy: AudioClip = {
        ...c,
        id: nid,
        startMs: c.endMs,
        endMs: c.endMs + dur,
        manualTiming: true,
      };
      return [
        {
          ...snapshot,
          voiceClips: [...snapshot.voiceClips, copy].sort((a, b) => a.startMs - b.startMs),
        },
        { track: 'VOICE', id: nid },
      ];
    }
    case 'MUSIC': {
      const c = snapshot.musicClips.find((item) => item.id === selection.id);
      if (!c) return [snapshot, selection];
      const dur = Math.max(200, c.endMs - c.startMs);
      const nid = nextClipId('mus');
      const copy: AudioClip = {
        ...c,
        id: nid,
        startMs: c.endMs,
        endMs: c.endMs + dur,
        manualTiming: true,
      };
      return [
        {
          ...snapshot,
          musicClips: [...snapshot.musicClips, copy].sort((a, b) => a.startMs - b.startMs),
        },
        { track: 'MUSIC', id: nid },
      ];
    }
    case 'SFX': {
      const c = snapshot.sfxClips.find((item) => item.id === selection.id);
      if (!c) return [snapshot, selection];
      const dur = Math.max(150, c.endMs - c.startMs);
      const nid = nextClipId('sfx');
      const copy: SfxClip = {
        ...c,
        id: nid,
        startMs: c.endMs,
        endMs: c.endMs + dur,
        manual: true,
        autoKey: null,
      };
      return [
        {
          ...snapshot,
          sfxClips: [...snapshot.sfxClips, copy].sort((a, b) => a.startMs - b.startMs),
        },
        { track: 'SFX', id: nid },
      ];
    }
    case 'GRAPHICS': {
      const c = snapshot.motionClips.find((item) => item.id === selection.id);
      if (!c) return [snapshot, selection];
      const dur = Math.max(400, c.endMs - c.startMs);
      const nid = nextClipId('gfx');
      const copy: MotionGraphicClip = { ...c, id: nid, startMs: c.endMs, endMs: c.endMs + dur };
      return [
        {
          ...snapshot,
          motionClips: [...snapshot.motionClips, copy].sort((a, b) => a.startMs - b.startMs),
        },
        { track: 'GRAPHICS', id: nid },
      ];
    }
  }
}

export function deleteSelection(
  snapshot: TimelineSnapshot,
  selection: TimelineSelection | null
): TimelineSnapshot {
  if (!selection) return snapshot;

  switch (selection.track) {
    case 'VIDEO':
      return {
        ...snapshot,
        videoClips: snapshot.videoClips.filter((c) => c.id !== selection.id),
        hasManualVideoTiming: true,
      };
    case 'SUBTITLES':
      return {
        ...snapshot,
        cues: snapshot.cues.filter((c) => c.id !== selection.id),
      };
    case 'VOICE':
      return {
        ...snapshot,
        voiceClips: snapshot.voiceClips.filter((c) => c.id !== selection.id),
      };
    case 'MUSIC':
      return {
        ...snapshot,
        musicClips: snapshot.musicClips.filter((c) => c.id !== selection.id),
      };
    case 'SFX': {
      const target = snapshot.sfxClips.find((c) => c.id === selection.id);
      const suppressed =
        target && target.autoKey
          ? Array.from(new Set([...snapshot.suppressedAutoSfxKeys, target.autoKey]))
          : snapshot.suppressedAutoSfxKeys;
      return {
        ...snapshot,
        sfxClips: snapshot.sfxClips.filter((c) => c.id !== selection.id),
        suppressedAutoSfxKeys: suppressed,
      };
    }
    case 'GRAPHICS':
      return {
        ...snapshot,
        motionClips: snapshot.motionClips.filter((c) => c.id !== selection.id),
      };
  }
}



export function createDefaultMotionClip(
  kind: string,
  startMs: number,
  endMs: number,
  preset: string = 'default'
): MotionGraphicClip {
  const safeEnd = Math.max(startMs + 800, endMs);

  switch (kind) {
    case 'stickman': {
      if (preset === 'losingMoney') {
        return {
          id: nextClipId('gfx'),
          kind: 'stickman',
          label: 'Worried Businessman (Losing Money)',
          startMs,
          endMs: safeEnd,
          enterAnim: 'fade',
          exitAnim: 'fade',
          opacity: 1,
          stickman: {
            background: 'darkSlate',
            cameraMove: 'zoomIn',
            characters: [
              {
                id: nextClipId('char'),
                pose: 'holdingWallet',
                expression: 'worried',
                x: 0.4,
                y: 0.68,
                scale: 1.05,
                facing: 'right',
                color: '#FFFFFF',
                hasTie: true,
                hasHat: false,
                speechText: 'Oh no...',
              },
            ],
            props: [
              { id: nextClipId('prop'), type: 'wallet', x: 0.54, y: 0.56, scale: 1 },
              { id: nextClipId('prop'), type: 'dollarFly', x: 0.62, y: 0.42, scale: 1.05 },
              { id: nextClipId('prop'), type: 'chartDown', x: 0.78, y: 0.46, scale: 1 },
            ],
          },
        };
      }
      return {
        id: nextClipId('gfx'),
        kind: 'stickman',
        label: 'Presenter Stickman',
        startMs,
        endMs: safeEnd,
        enterAnim: 'fade',
        exitAnim: 'fade',
        opacity: 1,
        stickman: {
          background: 'transparent',
          cameraMove: 'none',
          characters: [
            {
              id: nextClipId('char'),
              pose: 'presenting',
              expression: 'happy',
              x: 0.34,
              y: 0.7,
              scale: 1.0,
              facing: 'right',
              color: '#FFFFFF',
              hasTie: true,
              hasHat: false,
              speechText: '',
            },
          ],
          props: [{ id: nextClipId('prop'), type: 'lightbulb', x: 0.65, y: 0.38, scale: 1.1 }],
        },
      };
    }
    case 'chart':
      return {
        id: nextClipId('gfx'),
        kind: 'chart',
        label: 'Animated Bar Chart',
        startMs,
        endMs: safeEnd,
        enterAnim: 'fade',
        exitAnim: 'fade',
        opacity: 1,
        unverified: true,
        chart: {
          variant: 'bar',
          heading: 'Annual Metric Comparison',
          unit: '%',
          background: 'darkSlate',
          accentColor: '#FFB224',
          items: [
            { label: 'Year 1', value: 28 },
            { label: 'Year 2', value: 46 },
            { label: 'Year 3', value: 74 },
            { label: 'Year 4', value: 92 },
          ],
        },
      };
    case 'counter':
      return {
        id: nextClipId('gfx'),
        kind: 'counter',
        label: 'Animated Number Counter',
        startMs,
        endMs: safeEnd,
        enterAnim: 'fade',
        exitAnim: 'fade',
        opacity: 1,
        unverified: true,
        counter: {
          heading: 'Estimated Impact',
          startValue: 0,
          endValue: 1250,
          prefix: '$',
          suffix: 'M',
          decimals: 0,
          subtext: 'Source: Confirm figures before publishing',
          background: 'darkSlate',
          accentColor: '#FFB224',
        },
      };
    case 'mapRoute':
      return {
        id: nextClipId('gfx'),
        kind: 'mapRoute',
        label: 'Schematic Route Map',
        startMs,
        endMs: safeEnd,
        enterAnim: 'fade',
        exitAnim: 'fade',
        opacity: 1,
        unverified: true,
        mapRoute: {
          heading: 'Route Schematic (Unverified Sketch)',
          background: 'blueprintGrid',
          accentColor: '#FFB224',
          note: 'Schematic diagram only — verify geography',
          waypoints: [
            { x: 0.2, y: 0.66, label: 'Origin' },
            { x: 0.5, y: 0.38, label: 'Transit Hub' },
            { x: 0.8, y: 0.56, label: 'Destination' },
          ],
        },
      };
    case 'timelineBar':
      return {
        id: nextClipId('gfx'),
        kind: 'timelineBar',
        label: 'Milestone Timeline',
        startMs,
        endMs: safeEnd,
        enterAnim: 'fade',
        exitAnim: 'fade',
        opacity: 1,
        unverified: true,
        timelineBar: {
          heading: 'Key Milestones',
          background: 'darkSlate',
          accentColor: '#FFB224',
          events: [
            { dateLabel: 'Phase 1', label: 'Early Signals' },
            { dateLabel: 'Phase 2', label: 'Rapid Growth' },
            { dateLabel: 'Phase 3', label: 'Turning Point' },
          ],
        },
      };
    case 'lowerThird':
      return {
        id: nextClipId('gfx'),
        kind: 'lowerThird',
        label: 'Lower Third Title',
        startMs,
        endMs: safeEnd,
        enterAnim: 'fade',
        exitAnim: 'fade',
        opacity: 1,
        lowerThird: {
          headline: 'Dr. Jordan Hayes',
          subheadline: 'Economic Historian',
          accentColor: '#FFB224',
          align: 'left',
        },
      };
    case 'chapterTitle':
      return {
        id: nextClipId('gfx'),
        kind: 'chapterTitle',
        label: 'Chapter Title Card',
        startMs,
        endMs: safeEnd,
        enterAnim: 'fade',
        exitAnim: 'fade',
        opacity: 1,
        chapterTitle: {
          kicker: 'CHAPTER 01',
          heading: 'The Hidden Cost',
          subtitle: 'How a quiet shift reshaped the market',
          background: 'midnightGradient',
          accentColor: '#FFB224',
        },
      };
    default:
      return {
        id: nextClipId('gfx'),
        kind: 'arrowLabel',
        label: 'Callout Arrow & Label',
        startMs,
        endMs: safeEnd,
        enterAnim: 'fade',
        exitAnim: 'fade',
        opacity: 1,
        arrowLabel: {
          fromX: 0.28,
          fromY: 0.3,
          toX: 0.58,
          toY: 0.58,
          label: 'Key detail',
          color: '#FFB224',
          strokeWidth: 5,
        },
      };
  }
}

export function createDefaultSubtitleStyle(): SubtitleStyle {
  return {
    fontFamily: 'Plus Jakarta Sans',
    fontWeight: 700,
    fontSizePct: 5.0,
    textColor: '#FFFFFF',
    outlineColor: '#000000',
    outlineWidth: 3,
    shadowBlur: 4,
    boxEnabled: true,
    boxColor: '#000000',
    boxOpacity: 0.65,
    boxRadius: 10,
    position: 'bottom',
    animation: 'fade',
    wordHighlightMode: 'karaoke',
    highlightColor: '#FFB224',
  };
}

export function createDefaultDucking(): AudioDuckingSettings {
  return {
    enabled: true,
    duringNarration: 0.28,
    inPauses: 0.85,
    attackMs: 120,
    releaseMs: 320,
    thresholdDb: -32,
  };
}

export function createDefaultStyle(size: string = '1280x720'): ProjectStyle {
  return {
    allIn: 'cross',
    allOut: 'cross',
    allSfx: 'Whoosh',
    vol: 0.35,
    mode: 'spread',
    motion: 'alt',
    size,
    fps: 30,
    fill: true,
    subs: true,
    subtitleStyle: createDefaultSubtitleStyle(),
    ducking: createDefaultDucking(),
  };
}

export function createEmptyTimeline(): TimelineSnapshot {
  return {
    videoClips: [],
    voiceClips: [],
    musicClips: [],
    sfxClips: [],
    cues: [],
    motionClips: [],
    suppressedAutoSfxKeys: [],
    hasManualVideoTiming: false,
    mutes: {
      voice: false,
      music: false,
      sfx: false,
      subtitles: false,
      graphics: false,
    },
  };
}

export function createSampleProjectPayload(): PersistedProjectPayload {
  const images: ImageAsset[] = [
    {
      id: 'sample_img_1',
      name: 'Saturn V on Launch Pad.jpg',
      width: 1920,
      height: 1080,
      sampleIndex: 0,
      prompt: 1,
      cue: 1,
      conf: 0.98,
      reason: 'Matched prompt #1',
    },
    {
      id: 'sample_img_2',
      name: 'Command Module in Orbit.jpg',
      width: 1920,
      height: 1080,
      sampleIndex: 1,
      prompt: 2,
      cue: 2,
      conf: 0.96,
      reason: 'Matched prompt #2',
    },
    {
      id: 'sample_img_3',
      name: 'Tranquility Base Touchdown.jpg',
      width: 1920,
      height: 1080,
      sampleIndex: 2,
      prompt: 3,
      cue: 3,
      conf: 0.95,
      reason: 'Matched prompt #3',
    },
    {
      id: 'sample_img_4',
      name: 'One Giant Leap Footprint.jpg',
      width: 1920,
      height: 1080,
      sampleIndex: 0,
      prompt: 4,
      cue: 4,
      conf: 0.99,
      reason: 'Matched prompt #4',
    },
  ];

  const cues: Cue[] = [
    {
      id: 'cue_1',
      startMs: 500,
      endMs: 5500,
      text: 'On July 16, 1969, Apollo 11 launched from Kennedy Space Center.',
    },
    {
      id: 'cue_2',
      startMs: 6000,
      endMs: 12000,
      text: 'Commander Neil Armstrong and Buzz Aldrin entered lunar orbit.',
    },
    {
      id: 'cue_3',
      startMs: 12500,
      endMs: 18500,
      text: 'Houston, Tranquility Base here. The Eagle has landed.',
    },
    {
      id: 'cue_4',
      startMs: 19000,
      endMs: 24500,
      text: 'That is one small step for man, one giant leap for mankind.',
    },
  ];

  const videoClips: VideoClip[] = [
    { id: 'v_1', imgId: 'sample_img_1', startMs: 0, endMs: 6000, in: 'fade', out: 'cross', cameraMode: 'pushIn' },
    { id: 'v_2', imgId: 'sample_img_2', startMs: 6000, endMs: 12500, in: 'cross', out: 'cross', cameraMode: 'panRight' },
    { id: 'v_3', imgId: 'sample_img_3', startMs: 12500, endMs: 19000, in: 'cross', out: 'dissolveWarm', cameraMode: 'kenBurns' },
    { id: 'v_4', imgId: 'sample_img_4', startMs: 19000, endMs: 25000, in: 'dissolveWarm', out: 'fade', cameraMode: 'pullBack' },
  ];

  const timeline: TimelineSnapshot = {
    videoClips,
    voiceClips: [],
    musicClips: [
      {
        id: 'mus_sample_1',
        name: 'Calm pad',
        startMs: 0,
        endMs: 25000,
        offsetMs: 0,
        volume: 0.55,
        fadeInMs: 1200,
        fadeOutMs: 1800,
        normalize: false,
      },
    ],
    sfxClips: [
      {
        id: 'sfx_sample_1',
        sfxName: 'Cinematic hit',
        startMs: 0,
        endMs: 1200,
        volume: 0.65,
        fadeInMs: 0,
        fadeOutMs: 300,
        playbackRate: 1,
        loop: false,
        manual: true,
      },
      {
        id: 'sfx_sample_2',
        sfxName: 'Whoosh',
        startMs: 5850,
        endMs: 6450,
        volume: 0.5,
        fadeInMs: 0,
        fadeOutMs: 100,
        playbackRate: 1,
        loop: false,
        autoKey: 'cut_v_2_6000',
      },
      {
        id: 'sfx_sample_3',
        sfxName: 'Sub drop',
        startMs: 12450,
        endMs: 13850,
        volume: 0.6,
        fadeInMs: 0,
        fadeOutMs: 400,
        playbackRate: 1,
        loop: false,
        manual: true,
      },
    ],
    cues,
    motionClips: [
      createDefaultMotionClip('chapterTitle', 400, 4200),
      createDefaultMotionClip('lowerThird', 12700, 17500),
    ],
    suppressedAutoSfxKeys: [],
    hasManualVideoTiming: false,
    mutes: {
      voice: false,
      music: false,
      sfx: false,
      subtitles: false,
      graphics: false,
    },
  };

  return {
    id: `proj_sample_${Date.now()}`,
    name: 'Apollo 11: The Giant Leap',
    sample: true,
    promptsText:
      '1. Saturn V rocket on the launch pad at dawn\n2. Apollo command module orbiting the moon\n3. Lunar module touchdown at Tranquility Base\n4. First astronaut footprint on lunar soil',
    style: createDefaultStyle('1280x720'),
    timeline,
    images,
    voice: null,
    music: {
      id: 'music_calm_pad',
      name: 'Calm pad',
      durationMs: 25000,
      sampleRate: 44100,
      builtInMusicId: 'calm_pad',
      peaks: Array.from({ length: 120 }, (_, i) => 0.35 + Math.sin(i * 0.4) * 0.15),
    },
    updatedAt: Date.now(),
  };
}

