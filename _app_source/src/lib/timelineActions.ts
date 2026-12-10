import type {
  AudioClip,
  Cue,
  MotionGraphicClip,
  ProjectStyle,
  SfxClip,
  TimelineSelection,
  TimelineSnapshot,
  TrackKind,
  TransitionId,
  VideoClip,
} from '../types/studio';
import { nextClipId, pickFromPool, TRANSITIONS } from './renderer';

export interface ClipboardItem {
  track: TrackKind;
  data: VideoClip | AudioClip | SfxClip | Cue | MotionGraphicClip;
}

export function createEmptyTimelineSnapshot(): TimelineSnapshot {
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

function cloneVideoClip(c: VideoClip): VideoClip {
  return {
    ...c,
    cameraKeyframes: c.cameraKeyframes ? c.cameraKeyframes.map((k) => ({ ...k })) : undefined,
    adjustments: c.adjustments ? { ...c.adjustments } : undefined,
  };
}

function cloneAudioClip(c: AudioClip): AudioClip {
  return {
    ...c,
    volumeKeyframes: c.volumeKeyframes ? c.volumeKeyframes.map((k) => ({ ...k })) : undefined,
  };
}

function cloneSfxClip(c: SfxClip): SfxClip {
  return {
    ...c,
    volumeKeyframes: c.volumeKeyframes ? c.volumeKeyframes.map((k) => ({ ...k })) : undefined,
  };
}

export function cloneMotionClip(c: MotionGraphicClip): MotionGraphicClip {
  return {
    ...c,
    stickman: c.stickman
      ? {
          ...c.stickman,
          characters: c.stickman.characters.map((ch) => ({ ...ch })),
          props: c.stickman.props.map((pr) => ({ ...pr })),
        }
      : undefined,
    chart: c.chart
      ? {
          ...c.chart,
          items: c.chart.items.map((it) => ({ ...it })),
        }
      : undefined,
    counter: c.counter ? { ...c.counter } : undefined,
    mapRoute: c.mapRoute
      ? {
          ...c.mapRoute,
          waypoints: c.mapRoute.waypoints.map((w) => ({ ...w })),
        }
      : undefined,
    timelineBar: c.timelineBar
      ? {
          ...c.timelineBar,
          events: c.timelineBar.events.map((ev) => ({ ...ev })),
        }
      : undefined,
    lowerThird: c.lowerThird ? { ...c.lowerThird } : undefined,
    chapterTitle: c.chapterTitle ? { ...c.chapterTitle } : undefined,
    arrowLabel: c.arrowLabel ? { ...c.arrowLabel } : undefined,
  };
}

export function cloneSnapshot(snap: TimelineSnapshot): TimelineSnapshot {
  return {
    videoClips: snap.videoClips.map(cloneVideoClip),
    voiceClips: snap.voiceClips.map(cloneAudioClip),
    musicClips: snap.musicClips.map(cloneAudioClip),
    sfxClips: snap.sfxClips.map(cloneSfxClip),
    cues: snap.cues.map((c) => ({ ...c })),
    motionClips: (snap.motionClips || []).map(cloneMotionClip),
    suppressedAutoSfxKeys: [...snap.suppressedAutoSfxKeys],
    hasManualVideoTiming: snap.hasManualVideoTiming,
    mutes: { ...snap.mutes, graphics: Boolean(snap.mutes?.graphics) },
  };
}

export function syncAutoSfxForCuts(
  snap: TimelineSnapshot,
  allSfx: string,
  sfxNames: string[],
  sfxMap: Record<string, AudioBuffer>,
  vol: number
): TimelineSnapshot {
  const manualSfx = snap.sfxClips.filter((c) => c.manual);
  if (!allSfx) {
    return { ...snap, sfxClips: manualSfx };
  }

  const suppressed = new Set(snap.suppressedAutoSfxKeys);
  const sortedVideo = snap.videoClips.slice().sort((a, b) => a.startMs - b.startMs);
  const generated: SfxClip[] = [];

  sortedVideo.forEach((vc, idx) => {
    if (idx === 0) return; // Never play cut sound on first image
    const autoKey = `cut_${vc.id}`;
    if (suppressed.has(autoKey)) return;
    // Skip if user manually placed an SFX right on this cut
    const hasManualNear = manualSfx.some((m) => Math.abs(m.startMs - vc.startMs) < 120);
    if (hasManualNear) return;

    const chosenName =
      allSfx === 'mix' ? sfxNames[idx % Math.max(1, sfxNames.length)] || '' : allSfx;
    if (!chosenName) return;
    const buf = sfxMap[chosenName];
    const durMs = buf ? Math.max(80, Math.round(buf.duration * 1000)) : 250;

    generated.push({
      id: nextClipId('sfx'),
      sfxName: chosenName,
      startMs: vc.startMs,
      endMs: vc.startMs + durMs,
      volume: vol,
      autoKey,
      manual: false,
    });
  });

  return {
    ...snap,
    sfxClips: [...manualSfx, ...generated].sort((a, b) => a.startMs - b.startMs),
  };
}

export function applyGlobalStylePreservingEdits(
  snap: TimelineSnapshot,
  style: ProjectStyle,
  sfxNames: string[],
  sfxMap: Record<string, AudioBuffer>
): TimelineSnapshot {
  const nonNone = (Object.keys(TRANSITIONS) as TransitionId[]).filter((k) => k !== 'none');
  const nextVideo = snap.videoClips.map((vc, idx) => ({
    ...vc,
    in: vc.manualIn ? vc.in : pickFromPool<TransitionId>(style.allIn, idx, nonNone),
    out: vc.manualOut ? vc.out : pickFromPool<TransitionId>(style.allOut, idx + 3, nonNone),
  }));

  const updated = syncAutoSfxForCuts(
    { ...snap, videoClips: nextVideo },
    style.allSfx,
    sfxNames,
    sfxMap,
    style.vol
  );
  return updated;
}

export function moveClipInSnapshot(
  snap: TimelineSnapshot,
  sel: TimelineSelection,
  newStartMs: number
): TimelineSnapshot {
  const clampedStart = Math.max(0, Math.round(newStartMs));
  const next = cloneSnapshot(snap);

  if (sel.track === 'video') {
    next.hasManualVideoTiming = true;
    next.videoClips = next.videoClips
      .map((c) => {
        if (c.id !== sel.id) return c;
        const dur = Math.max(100, c.endMs - c.startMs);
        return { ...c, startMs: clampedStart, endMs: clampedStart + dur, manualTiming: true };
      })
      .sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'voice') {
    next.voiceClips = next.voiceClips
      .map((c) => {
        if (c.id !== sel.id) return c;
        const dur = Math.max(100, c.endMs - c.startMs);
        return { ...c, startMs: clampedStart, endMs: clampedStart + dur, manualTiming: true };
      })
      .sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'music') {
    next.musicClips = next.musicClips
      .map((c) => {
        if (c.id !== sel.id) return c;
        const dur = Math.max(100, c.endMs - c.startMs);
        return { ...c, startMs: clampedStart, endMs: clampedStart + dur, manualTiming: true };
      })
      .sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'sfx') {
    next.sfxClips = next.sfxClips
      .map((c) => {
        if (c.id !== sel.id) return c;
        const dur = Math.max(50, c.endMs - c.startMs);
        return {
          ...c,
          startMs: clampedStart,
          endMs: clampedStart + dur,
          manual: true,
          autoKey: undefined,
        };
      })
      .sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'subtitles') {
    next.cues = next.cues
      .map((c) => {
        if (c.id !== sel.id) return c;
        const dur = Math.max(100, c.endMs - c.startMs);
        return { ...c, startMs: clampedStart, endMs: clampedStart + dur };
      })
      .sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'graphics') {
    next.motionClips = (next.motionClips || [])
      .map((c) => {
        if (c.id !== sel.id) return c;
        const dur = Math.max(250, c.endMs - c.startMs);
        return { ...c, startMs: clampedStart, endMs: clampedStart + dur };
      })
      .sort((a, b) => a.startMs - b.startMs);
  }

  return next;
}

export function trimClipInSnapshot(
  snap: TimelineSnapshot,
  sel: TimelineSelection,
  rawStartMs: number,
  rawEndMs: number
): TimelineSnapshot {
  const minDur = sel.track === 'sfx' ? 40 : sel.track === 'graphics' ? 250 : 100;
  const startMs = Math.max(0, Math.round(rawStartMs));
  const endMs = Math.max(startMs + minDur, Math.round(rawEndMs));
  const next = cloneSnapshot(snap);

  if (sel.track === 'video') {
    next.hasManualVideoTiming = true;
    next.videoClips = next.videoClips
      .map((c) =>
        c.id === sel.id ? { ...c, startMs, endMs, manualTiming: true } : c
      )
      .sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'voice') {
    next.voiceClips = next.voiceClips
      .map((c) => {
        if (c.id !== sel.id) return c;
        const deltaOffset = startMs - c.startMs;
        return {
          ...c,
          startMs,
          endMs,
          offsetMs: Math.max(0, c.offsetMs + deltaOffset),
          manualTiming: true,
        };
      })
      .sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'music') {
    next.musicClips = next.musicClips
      .map((c) => {
        if (c.id !== sel.id) return c;
        const deltaOffset = startMs - c.startMs;
        return {
          ...c,
          startMs,
          endMs,
          offsetMs: Math.max(0, c.offsetMs + deltaOffset),
          manualTiming: true,
        };
      })
      .sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'sfx') {
    next.sfxClips = next.sfxClips
      .map((c) =>
        c.id === sel.id ? { ...c, startMs, endMs, manual: true, autoKey: undefined } : c
      )
      .sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'subtitles') {
    next.cues = next.cues
      .map((c) => (c.id === sel.id ? { ...c, startMs, endMs } : c))
      .sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'graphics') {
    next.motionClips = (next.motionClips || [])
      .map((c) => (c.id === sel.id ? { ...c, startMs, endMs } : c))
      .sort((a, b) => a.startMs - b.startMs);
  }

  return next;
}

export function splitClipAtPlayhead(
  snap: TimelineSnapshot,
  sel: TimelineSelection,
  playheadMs: number
): { snapshot: TimelineSnapshot; newId: string } | null {
  const splitMs = Math.round(playheadMs);
  const next = cloneSnapshot(snap);
  let newId = '';

  if (sel.track === 'video') {
    const idx = next.videoClips.findIndex((c) => c.id === sel.id);
    if (idx < 0) return null;
    const c = next.videoClips[idx];
    if (splitMs <= c.startMs + 80 || splitMs >= c.endMs - 80) return null;
    newId = nextClipId('vid');
    next.hasManualVideoTiming = true;
    next.videoClips.splice(
      idx,
      1,
      { ...cloneVideoClip(c), endMs: splitMs, out: 'none', manualTiming: true, manualOut: true },
      { ...cloneVideoClip(c), id: newId, startMs: splitMs, in: 'none', manualTiming: true, manualIn: true }
    );
  } else if (sel.track === 'voice') {
    const idx = next.voiceClips.findIndex((c) => c.id === sel.id);
    if (idx < 0) return null;
    const c = next.voiceClips[idx];
    if (splitMs <= c.startMs + 80 || splitMs >= c.endMs - 80) return null;
    newId = nextClipId('vo');
    next.voiceClips.splice(
      idx,
      1,
      { ...cloneAudioClip(c), endMs: splitMs, fadeOutMs: 0, manualTiming: true },
      {
        ...cloneAudioClip(c),
        id: newId,
        startMs: splitMs,
        offsetMs: c.offsetMs + (splitMs - c.startMs),
        fadeInMs: 0,
        manualTiming: true,
      }
    );
  } else if (sel.track === 'music') {
    const idx = next.musicClips.findIndex((c) => c.id === sel.id);
    if (idx < 0) return null;
    const c = next.musicClips[idx];
    if (splitMs <= c.startMs + 80 || splitMs >= c.endMs - 80) return null;
    newId = nextClipId('bgm');
    next.musicClips.splice(
      idx,
      1,
      { ...cloneAudioClip(c), endMs: splitMs, fadeOutMs: 0, manualTiming: true },
      {
        ...cloneAudioClip(c),
        id: newId,
        startMs: splitMs,
        offsetMs: c.offsetMs + (splitMs - c.startMs),
        fadeInMs: 0,
        manualTiming: true,
      }
    );
  } else if (sel.track === 'sfx') {
    const idx = next.sfxClips.findIndex((c) => c.id === sel.id);
    if (idx < 0) return null;
    const c = next.sfxClips[idx];
    if (splitMs <= c.startMs + 40 || splitMs >= c.endMs - 40) return null;
    newId = nextClipId('sfx');
    next.sfxClips.splice(
      idx,
      1,
      { ...cloneSfxClip(c), endMs: splitMs, manual: true, autoKey: undefined },
      { ...cloneSfxClip(c), id: newId, startMs: splitMs, manual: true, autoKey: undefined }
    );
  } else if (sel.track === 'subtitles') {
    const idx = next.cues.findIndex((c) => c.id === sel.id);
    if (idx < 0) return null;
    const c = next.cues[idx];
    if (splitMs <= c.startMs + 80 || splitMs >= c.endMs - 80) return null;
    newId = nextClipId('cue');
    const words = c.text.split(/\s+/);
    const ratio = (splitMs - c.startMs) / Math.max(1, c.endMs - c.startMs);
    const splitWord = Math.max(1, Math.min(words.length - 1, Math.round(words.length * ratio)));
    const firstText = words.length > 1 ? words.slice(0, splitWord).join(' ') : c.text;
    const secondText = words.length > 1 ? words.slice(splitWord).join(' ') : c.text;
    next.cues.splice(
      idx,
      1,
      { ...c, endMs: splitMs, text: firstText },
      { id: newId, startMs: splitMs, endMs: c.endMs, text: secondText }
    );
  } else if (sel.track === 'graphics') {
    const list = next.motionClips || [];
    const idx = list.findIndex((c) => c.id === sel.id);
    if (idx < 0) return null;
    const c = list[idx];
    if (splitMs <= c.startMs + 120 || splitMs >= c.endMs - 120) return null;
    newId = nextClipId('gfx');
    list.splice(
      idx,
      1,
      { ...cloneMotionClip(c), endMs: splitMs, exitAnim: 'none' },
      { ...cloneMotionClip(c), id: newId, startMs: splitMs, enterAnim: 'none' }
    );
    next.motionClips = list;
  }

  return newId ? { snapshot: next, newId } : null;
}

export function duplicateClipInSnapshot(
  snap: TimelineSnapshot,
  sel: TimelineSelection
): { snapshot: TimelineSnapshot; newId: string } | null {
  const next = cloneSnapshot(snap);
  let newId = '';

  if (sel.track === 'video') {
    const c = next.videoClips.find((x) => x.id === sel.id);
    if (!c) return null;
    const dur = Math.max(100, c.endMs - c.startMs);
    newId = nextClipId('vid');
    next.hasManualVideoTiming = true;
    next.videoClips.push({
      ...cloneVideoClip(c),
      id: newId,
      startMs: c.endMs,
      endMs: c.endMs + dur,
      manualTiming: true,
    });
    next.videoClips.sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'voice') {
    const c = next.voiceClips.find((x) => x.id === sel.id);
    if (!c) return null;
    const dur = Math.max(100, c.endMs - c.startMs);
    newId = nextClipId('vo');
    next.voiceClips.push({
      ...cloneAudioClip(c),
      id: newId,
      startMs: c.endMs,
      endMs: c.endMs + dur,
      manualTiming: true,
    });
    next.voiceClips.sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'music') {
    const c = next.musicClips.find((x) => x.id === sel.id);
    if (!c) return null;
    const dur = Math.max(100, c.endMs - c.startMs);
    newId = nextClipId('bgm');
    next.musicClips.push({
      ...cloneAudioClip(c),
      id: newId,
      startMs: c.endMs,
      endMs: c.endMs + dur,
      manualTiming: true,
    });
    next.musicClips.sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'sfx') {
    const c = next.sfxClips.find((x) => x.id === sel.id);
    if (!c) return null;
    const dur = Math.max(50, c.endMs - c.startMs);
    newId = nextClipId('sfx');
    next.sfxClips.push({
      ...cloneSfxClip(c),
      id: newId,
      startMs: c.endMs,
      endMs: c.endMs + dur,
      manual: true,
      autoKey: undefined,
    });
    next.sfxClips.sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'subtitles') {
    const c = next.cues.find((x) => x.id === sel.id);
    if (!c) return null;
    const dur = Math.max(100, c.endMs - c.startMs);
    newId = nextClipId('cue');
    next.cues.push({
      id: newId,
      startMs: c.endMs,
      endMs: c.endMs + dur,
      text: c.text,
    });
    next.cues.sort((a, b) => a.startMs - b.startMs);
  } else if (sel.track === 'graphics') {
    const list = next.motionClips || [];
    const c = list.find((x) => x.id === sel.id);
    if (!c) return null;
    const dur = Math.max(250, c.endMs - c.startMs);
    newId = nextClipId('gfx');
    list.push({
      ...cloneMotionClip(c),
      id: newId,
      startMs: c.endMs,
      endMs: c.endMs + dur,
    });
    list.sort((a, b) => a.startMs - b.startMs);
    next.motionClips = list;
  }

  return newId ? { snapshot: next, newId } : null;
}

export function deleteClipInSnapshot(
  snap: TimelineSnapshot,
  sel: TimelineSelection
): TimelineSnapshot {
  const next = cloneSnapshot(snap);
  if (sel.track === 'video') {
    next.hasManualVideoTiming = true;
    next.videoClips = next.videoClips.filter((c) => c.id !== sel.id);
  } else if (sel.track === 'voice') {
    next.voiceClips = next.voiceClips.filter((c) => c.id !== sel.id);
  } else if (sel.track === 'music') {
    next.musicClips = next.musicClips.filter((c) => c.id !== sel.id);
  } else if (sel.track === 'sfx') {
    const target = next.sfxClips.find((c) => c.id === sel.id);
    if (target?.autoKey && !next.suppressedAutoSfxKeys.includes(target.autoKey)) {
      next.suppressedAutoSfxKeys.push(target.autoKey);
    }
    next.sfxClips = next.sfxClips.filter((c) => c.id !== sel.id);
  } else if (sel.track === 'subtitles') {
    next.cues = next.cues.filter((c) => c.id !== sel.id);
  } else if (sel.track === 'graphics') {
    next.motionClips = (next.motionClips || []).filter((c) => c.id !== sel.id);
  }
  return next;
}

export function getClipFromSnapshot(
  snap: TimelineSnapshot,
  sel: TimelineSelection
): ClipboardItem | null {
  if (sel.track === 'video') {
    const found = snap.videoClips.find((c) => c.id === sel.id);
    return found ? { track: 'video', data: cloneVideoClip(found) } : null;
  }
  if (sel.track === 'voice') {
    const found = snap.voiceClips.find((c) => c.id === sel.id);
    return found ? { track: 'voice', data: cloneAudioClip(found) } : null;
  }
  if (sel.track === 'music') {
    const found = snap.musicClips.find((c) => c.id === sel.id);
    return found ? { track: 'music', data: cloneAudioClip(found) } : null;
  }
  if (sel.track === 'sfx') {
    const found = snap.sfxClips.find((c) => c.id === sel.id);
    return found ? { track: 'sfx', data: cloneSfxClip(found) } : null;
  }
  if (sel.track === 'subtitles') {
    const found = snap.cues.find((c) => c.id === sel.id);
    return found ? { track: 'subtitles', data: { ...found } } : null;
  }
  if (sel.track === 'graphics') {
    const found = (snap.motionClips || []).find((c) => c.id === sel.id);
    return found ? { track: 'graphics', data: cloneMotionClip(found) } : null;
  }
  return null;
}

export function pasteClipboardAt(
  snap: TimelineSnapshot,
  item: ClipboardItem,
  playheadMs: number
): { snapshot: TimelineSnapshot; selection: TimelineSelection } {
  const startMs = Math.max(0, Math.round(playheadMs));
  const next = cloneSnapshot(snap);
  let newId = '';

  if (item.track === 'video') {
    const c = item.data as VideoClip;
    const dur = Math.max(100, c.endMs - c.startMs);
    newId = nextClipId('vid');
    next.hasManualVideoTiming = true;
    next.videoClips.push({
      ...cloneVideoClip(c),
      id: newId,
      startMs,
      endMs: startMs + dur,
      manualTiming: true,
    });
    next.videoClips.sort((a, b) => a.startMs - b.startMs);
  } else if (item.track === 'voice') {
    const c = item.data as AudioClip;
    const dur = Math.max(100, c.endMs - c.startMs);
    newId = nextClipId('vo');
    next.voiceClips.push({
      ...cloneAudioClip(c),
      id: newId,
      startMs,
      endMs: startMs + dur,
      manualTiming: true,
    });
    next.voiceClips.sort((a, b) => a.startMs - b.startMs);
  } else if (item.track === 'music') {
    const c = item.data as AudioClip;
    const dur = Math.max(100, c.endMs - c.startMs);
    newId = nextClipId('bgm');
    next.musicClips.push({
      ...cloneAudioClip(c),
      id: newId,
      startMs,
      endMs: startMs + dur,
      manualTiming: true,
    });
    next.musicClips.sort((a, b) => a.startMs - b.startMs);
  } else if (item.track === 'sfx') {
    const c = item.data as SfxClip;
    const dur = Math.max(50, c.endMs - c.startMs);
    newId = nextClipId('sfx');
    next.sfxClips.push({
      ...cloneSfxClip(c),
      id: newId,
      startMs,
      endMs: startMs + dur,
      manual: true,
      autoKey: undefined,
    });
    next.sfxClips.sort((a, b) => a.startMs - b.startMs);
  } else if (item.track === 'graphics') {
    const c = item.data as MotionGraphicClip;
    const dur = Math.max(250, c.endMs - c.startMs);
    newId = nextClipId('gfx');
    const list = next.motionClips || [];
    list.push({
      ...cloneMotionClip(c),
      id: newId,
      startMs,
      endMs: startMs + dur,
    });
    list.sort((a, b) => a.startMs - b.startMs);
    next.motionClips = list;
  } else {
    const c = item.data as Cue;
    const dur = Math.max(100, c.endMs - c.startMs);
    newId = nextClipId('cue');
    next.cues.push({
      id: newId,
      startMs,
      endMs: startMs + dur,
      text: c.text,
    });
    next.cues.sort((a, b) => a.startMs - b.startMs);
  }

  return {
    snapshot: next,
    selection: { track: item.track, id: newId },
  };
}
