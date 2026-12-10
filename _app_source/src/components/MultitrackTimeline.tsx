import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clipboard,
  Copy,
  CopyPlus,
  EyeOff,
  Magnet,
  Maximize2,
  Plus,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AudioAsset,
  AudioClip,
  Cue,
  ImageAsset,
  MotionGraphicClip,
  SfxClip,
  TimelineSelection,
  TimelineSnapshot,
  TrackKind,
  VideoClip,
} from '../types/studio';
import { MOTION_KIND_LABELS } from '../lib/motionGraphics';
import { formatRulerTime } from '../lib/srt';

interface WaveformStripProps {
  asset: AudioAsset;
  offsetMs: number;
  durationMs: number;
  widthPx: number;
  heightPx: number;
  color: string;
}

function WaveformStrip({
  asset,
  offsetMs,
  durationMs,
  widthPx,
  heightPx,
  color,
}: WaveformStripProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const w = Math.max(8, Math.min(2400, Math.round(widthPx)));
    const h = heightPx;
    if (cv.width !== w) cv.width = w;
    if (cv.height !== h) cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    const peaks = asset.peaks;
    if (!peaks.length || asset.durationMs <= 0) return;

    const startRatio = Math.max(0, Math.min(1, offsetMs / asset.durationMs));
    const endRatio = Math.max(startRatio, Math.min(1, (offsetMs + durationMs) / asset.durationMs));
    const startIdx = Math.floor(startRatio * peaks.length);
    const endIdx = Math.max(startIdx + 1, Math.ceil(endRatio * peaks.length));
    const span = endIdx - startIdx;

    ctx.fillStyle = color;
    const midY = h / 2;
    const barStep = 2;
    for (let x = 0; x < w; x += barStep) {
      const idx = Math.min(
        peaks.length - 1,
        startIdx + Math.floor((x / Math.max(1, w)) * span)
      );
      const amp = Math.max(0.06, peaks[idx] || 0);
      const barH = Math.max(2, amp * (h - 6));
      ctx.fillRect(x, midY - barH / 2, 1.5, barH);
    }
  }, [asset, offsetMs, durationMs, widthPx, heightPx, color]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none block h-full w-full opacity-90"
    />
  );
}

interface DragState {
  track: TrackKind;
  id: string;
  mode: 'move' | 'trim-left' | 'trim-right';
  startClientX: number;
  origStartMs: number;
  origEndMs: number;
  currentStartMs: number;
  currentEndMs: number;
}

interface MultitrackTimelineProps {
  snapshot: TimelineSnapshot;
  images: ImageAsset[];
  voiceAsset: AudioAsset | null;
  musicAsset: AudioAsset | null;
  totalDurationMs: number;
  playheadMs: number;
  selection: TimelineSelection | null;
  canUndo: boolean;
  canRedo: boolean;
  hasClipboard: boolean;
  busy: boolean;
  onScrubPlayhead: (ms: number) => void;
  onSelect: (sel: TimelineSelection | null) => void;
  onCommitMove: (sel: TimelineSelection, newStartMs: number) => void;
  onCommitTrim: (sel: TimelineSelection, newStartMs: number, newEndMs: number) => void;
  onSplit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleMute: (track: 'voice' | 'music' | 'sfx' | 'subtitles' | 'graphics') => void;
  onAddSfxAtPlayhead: () => void;
  onAddMusicAtPlayhead: () => void;
  onAddGraphicAtPlayhead: () => void;
}

export function MultitrackTimeline({
  snapshot,
  images,
  voiceAsset,
  musicAsset,
  totalDurationMs,
  playheadMs,
  selection,
  canUndo,
  canRedo,
  hasClipboard,
  busy,
  onScrubPlayhead,
  onSelect,
  onCommitMove,
  onCommitTrim,
  onSplit,
  onDuplicate,
  onDelete,
  onCopy,
  onPaste,
  onUndo,
  onRedo,
  onToggleMute,
  onAddSfxAtPlayhead,
  onAddMusicAtPlayhead,
  onAddGraphicAtPlayhead,
}: MultitrackTimelineProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [pxPerSec, setPxPerSec] = useState<number>(60);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [scrubbing, setScrubbing] = useState<boolean>(false);

  const imageMap = useMemo(() => new Map(images.map((m) => [m.id, m])), [images]);
  const timelineSpanMs = Math.max(totalDurationMs + 2000, 10000);
  const trackWidthPx = Math.max(600, Math.round((timelineSpanMs / 1000) * pxPerSec));

  const msToPx = (ms: number) => (ms / 1000) * pxPerSec;
  const pxToMs = (px: number) => Math.max(0, Math.round((px / pxPerSec) * 1000));

  // Snap points collected from playhead & video/cue edges
  const snapPointsMs = useMemo(() => {
    const pts = new Set<number>([0, playheadMs, totalDurationMs]);
    snapshot.videoClips.forEach((c) => {
      pts.add(c.startMs);
      pts.add(c.endMs);
    });
    snapshot.cues.forEach((c) => {
      pts.add(c.startMs);
      pts.add(c.endMs);
    });
    (snapshot.motionClips || []).forEach((c) => {
      pts.add(c.startMs);
      pts.add(c.endMs);
    });
    return Array.from(pts);
  }, [playheadMs, totalDurationMs, snapshot.videoClips, snapshot.cues, snapshot.motionClips]);

  const applySnap = (candidateMs: number, ignoreId?: string): number => {
    if (!snapEnabled) return Math.max(0, candidateMs);
    const thresholdMs = Math.round((9 / pxPerSec) * 1000);
    let best = candidateMs;
    let bestDist = thresholdMs + 1;
    for (const pt of snapPointsMs) {
      const dist = Math.abs(pt - candidateMs);
      if (dist < bestDist) {
        bestDist = dist;
        best = pt;
      }
    }
    if (ignoreId && best === candidateMs) return Math.max(0, candidateMs);
    return Math.max(0, best);
  };

  // Drag / Trim pointer handling
  useEffect(() => {
    if (!drag) return;

    const handleMove = (e: PointerEvent) => {
      const dx = e.clientX - drag.startClientX;
      const deltaMs = Math.round((dx / pxPerSec) * 1000);
      const minDur = drag.track === 'sfx' ? 40 : drag.track === 'graphics' ? 250 : 100;

      if (drag.mode === 'move') {
        const dur = drag.origEndMs - drag.origStartMs;
        const rawStart = Math.max(0, drag.origStartMs + deltaMs);
        const snappedStart = applySnap(rawStart, drag.id);
        setDrag((prev) =>
          prev
            ? { ...prev, currentStartMs: snappedStart, currentEndMs: snappedStart + dur }
            : null
        );
      } else if (drag.mode === 'trim-left') {
        const maxStart = drag.origEndMs - minDur;
        const rawStart = Math.max(0, Math.min(maxStart, drag.origStartMs + deltaMs));
        const snappedStart = Math.min(maxStart, applySnap(rawStart, drag.id));
        setDrag((prev) => (prev ? { ...prev, currentStartMs: snappedStart } : null));
      } else {
        const minEnd = drag.origStartMs + minDur;
        const rawEnd = Math.max(minEnd, drag.origEndMs + deltaMs);
        const snappedEnd = Math.max(minEnd, applySnap(rawEnd, drag.id));
        setDrag((prev) => (prev ? { ...prev, currentEndMs: snappedEnd } : null));
      }
    };

    const handleUp = () => {
      const sel: TimelineSelection = { track: drag.track, id: drag.id };
      if (drag.mode === 'move') {
        if (drag.currentStartMs !== drag.origStartMs) {
          onCommitMove(sel, drag.currentStartMs);
        }
      } else {
        if (drag.currentStartMs !== drag.origStartMs || drag.currentEndMs !== drag.origEndMs) {
          onCommitTrim(sel, drag.currentStartMs, drag.currentEndMs);
        }
      }
      setDrag(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  });

  // Ruler scrubbing
  useEffect(() => {
    if (!scrubbing) return;
    const updateFromClientX = (clientX: number) => {
      const el = scrollRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left + el.scrollLeft;
      const ms = Math.min(timelineSpanMs, Math.max(0, pxToMs(x)));
      onScrubPlayhead(ms);
    };
    const handleMove = (e: PointerEvent) => updateFromClientX(e.clientX);
    const handleUp = () => setScrubbing(false);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  });

  const rulerStepSec = useMemo(() => {
    if (pxPerSec >= 140) return 0.5;
    if (pxPerSec >= 70) return 1;
    if (pxPerSec >= 35) return 2;
    if (pxPerSec >= 18) return 5;
    return 10;
  }, [pxPerSec]);

  const rulerTicks = useMemo(() => {
    const ticks: number[] = [];
    const totalSec = timelineSpanMs / 1000;
    for (let s = 0; s <= totalSec; s += rulerStepSec) {
      ticks.push(Math.round(s * 1000));
    }
    return ticks;
  }, [timelineSpanMs, rulerStepSec]);

  const fitTimelineToView = () => {
    const el = scrollRef.current;
    if (!el) return;
    const avail = Math.max(300, el.clientWidth - 32);
    const targetSec = Math.max(5, totalDurationMs / 1000);
    setPxPerSec(Math.max(12, Math.min(260, Math.round(avail / targetSec))));
  };

  const getBounds = (track: TrackKind, id: string, origStartMs: number, origEndMs: number) => {
    if (drag && drag.track === track && drag.id === id) {
      return { startMs: drag.currentStartMs, endMs: drag.currentEndMs };
    }
    return { startMs: origStartMs, endMs: origEndMs };
  };

  const beginDrag = (
    e: React.PointerEvent,
    track: TrackKind,
    id: string,
    mode: DragState['mode'],
    startMs: number,
    endMs: number
  ) => {
    if (busy) return;
    e.stopPropagation();
    onSelect({ track, id });
    setDrag({
      track,
      id,
      mode,
      startClientX: e.clientX,
      origStartMs: startMs,
      origEndMs: endMs,
      currentStartMs: startMs,
      currentEndMs: endMs,
    });
  };

  const renderTrimHandles = (
    track: TrackKind,
    id: string,
    startMs: number,
    endMs: number
  ) => (
    <>
      <div
        role="separator"
        aria-label="Trim start"
        onPointerDown={(e) => beginDrag(e, track, id, 'trim-left', startMs, endMs)}
        className="absolute inset-y-0 left-0 z-10 w-2 cursor-ew-resize hover:bg-white/30"
      />
      <div
        role="separator"
        aria-label="Trim end"
        onPointerDown={(e) => beginDrag(e, track, id, 'trim-right', startMs, endMs)}
        className="absolute inset-y-0 right-0 z-10 w-2 cursor-ew-resize hover:bg-white/30"
      />
    </>
  );

  return (
    <div className="space-y-2">
      {/* Timeline Edit Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2a313c] pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-2 text-xs font-semibold text-[#ffb224] font-mono-tabular">
            {formatRulerTime(playheadMs)} ({playheadMs} ms)
          </span>

          <button
            type="button"
            disabled={busy || !canUndo}
            onClick={onUndo}
            title="Undo (Ctrl+Z)"
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>

          <button
            type="button"
            disabled={busy || !canRedo}
            onClick={onRedo}
            title="Redo (Ctrl+Shift+Z)"
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
            Redo
          </button>

          <span className="mx-1 h-4 w-px bg-[#2a313c]" aria-hidden="true" />

          <button
            type="button"
            disabled={busy}
            onClick={onSplit}
            title="Split at playhead (S)"
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-35"
          >
            <Scissors className="h-3.5 w-3.5" />
            Split
          </button>

          <button
            type="button"
            disabled={busy || !selection}
            onClick={onDuplicate}
            title="Duplicate selected (Ctrl+D)"
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-35"
          >
            <CopyPlus className="h-3.5 w-3.5" />
            Duplicate
          </button>

          <button
            type="button"
            disabled={busy || !selection}
            onClick={onCopy}
            title="Copy selected (Ctrl+C)"
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-35"
          >
            <Copy className="h-3.5 w-3.5" />
            Copy
          </button>

          <button
            type="button"
            disabled={busy || !hasClipboard}
            onClick={onPaste}
            title="Paste at playhead (Ctrl+V)"
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-35"
          >
            <Clipboard className="h-3.5 w-3.5" />
            Paste
          </button>

          <button
            type="button"
            disabled={busy || !selection}
            onClick={onDelete}
            title="Delete selected (Del)"
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs text-[#ff8a6b] hover:border-[#ff8a6b] disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>

          <span className="mx-1 h-4 w-px bg-[#2a313c]" aria-hidden="true" />

          <button
            type="button"
            disabled={busy}
            onClick={onAddSfxAtPlayhead}
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-35"
          >
            <Plus className="h-3.5 w-3.5 text-[#ffb224]" />
            SFX
          </button>

          {musicAsset && (
            <button
              type="button"
              disabled={busy}
              onClick={onAddMusicAtPlayhead}
              className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-35"
            >
              <Plus className="h-3.5 w-3.5 text-emerald-400" />
              Music
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={onAddGraphicAtPlayhead}
            className="inline-flex items-center gap-1 rounded-[6px] border border-violet-600/60 bg-violet-950/40 px-2.5 py-1 text-xs text-violet-200 hover:border-violet-400 disabled:opacity-35"
          >
            <Plus className="h-3.5 w-3.5 text-violet-300" />
            Stickman / GFX
          </button>
        </div>

        {/* Zoom & Snap controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSnapEnabled((s) => !s)}
            className={`inline-flex items-center gap-1 rounded-[6px] border px-2.5 py-1 text-xs transition-colors ${
              snapEnabled
                ? 'border-[#ffb224]/70 bg-[#ffb224]/15 text-[#ffb224]'
                : 'border-[#2a313c] bg-[#1f252e] text-[#8d98a8]'
            }`}
          >
            <Magnet className="h-3.5 w-3.5" />
            Snap
          </button>

          <button
            type="button"
            aria-label="Zoom out timeline"
            onClick={() => setPxPerSec((p) => Math.max(12, Math.round(p * 0.78)))}
            className="rounded-[6px] border border-[#2a313c] bg-[#1f252e] p-1 text-[#edf0f5] hover:border-[#8d98a8]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>

          <input
            type="range"
            min={12}
            max={280}
            value={pxPerSec}
            aria-label="Timeline zoom"
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            className="w-24 accent-[#ffb224]"
          />

          <button
            type="button"
            aria-label="Zoom in timeline"
            onClick={() => setPxPerSec((p) => Math.min(280, Math.round(p * 1.28)))}
            className="rounded-[6px] border border-[#2a313c] bg-[#1f252e] p-1 text-[#edf0f5] hover:border-[#8d98a8]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={fitTimelineToView}
            title="Fit project to timeline width"
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#8d98a8] hover:border-[#8d98a8] hover:text-[#edf0f5]"
          >
            <Maximize2 className="h-3 w-3" />
            Fit
          </button>
        </div>
      </div>

      {/* Multitrack Canvas */}
      <div className="flex overflow-hidden rounded-[8px] border border-[#2a313c] bg-[#0d0f13]">
        {/* Track Headers Column */}
        <div className="w-[140px] shrink-0 border-r border-[#2a313c] bg-[#161a21] select-none">
          <div className="flex h-7 items-center border-b border-[#2a313c] px-2.5 text-[11px] font-medium text-[#8d98a8]">
            Tracks
          </div>
          <div className="flex h-14 items-center justify-between border-b border-[#2a313c]/70 px-2.5 text-xs font-medium text-[#edf0f5]">
            <span>Video</span>
            <span className="text-[10px] text-[#8d98a8] font-mono-tabular">
              {snapshot.videoClips.length}
            </span>
          </div>
          <div className="flex h-[52px] items-center justify-between border-b border-[#2a313c]/70 px-2.5 text-xs font-medium text-[#edf0f5]">
            <span>Voiceover</span>
            <button
              type="button"
              onClick={() => onToggleMute('voice')}
              aria-label="Mute voiceover track"
              className={`rounded p-1 ${
                snapshot.mutes.voice ? 'text-[#ff8a6b]' : 'text-[#8d98a8] hover:text-[#edf0f5]'
              }`}
            >
              {snapshot.mutes.voice ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          <div className="flex h-12 items-center justify-between border-b border-[#2a313c]/70 px-2.5 text-xs font-medium text-[#edf0f5]">
            <span>Music</span>
            <button
              type="button"
              onClick={() => onToggleMute('music')}
              aria-label="Mute music track"
              className={`rounded p-1 ${
                snapshot.mutes.music ? 'text-[#ff8a6b]' : 'text-[#8d98a8] hover:text-[#edf0f5]'
              }`}
            >
              {snapshot.mutes.music ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          <div className="flex h-10 items-center justify-between border-b border-[#2a313c]/70 px-2.5 text-xs font-medium text-[#edf0f5]">
            <span>Sound FX</span>
            <button
              type="button"
              onClick={() => onToggleMute('sfx')}
              aria-label="Mute sound effects track"
              className={`rounded p-1 ${
                snapshot.mutes.sfx ? 'text-[#ff8a6b]' : 'text-[#8d98a8] hover:text-[#edf0f5]'
              }`}
            >
              {snapshot.mutes.sfx ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          <div className="flex h-10 items-center justify-between border-b border-[#2a313c]/70 px-2.5 text-xs font-medium text-[#edf0f5]">
            <span>Subtitles</span>
            <button
              type="button"
              onClick={() => onToggleMute('subtitles')}
              aria-label="Hide subtitles track"
              className={`rounded p-1 ${
                snapshot.mutes.subtitles ? 'text-[#ff8a6b]' : 'text-[#8d98a8] hover:text-[#edf0f5]'
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex h-11 items-center justify-between px-2.5 text-xs font-medium text-[#edf0f5]">
            <span>Stickman / GFX</span>
            <button
              type="button"
              onClick={() => onToggleMute('graphics')}
              aria-label="Hide graphics and stickman track"
              className={`rounded p-1 ${
                snapshot.mutes.graphics ? 'text-[#ff8a6b]' : 'text-[#8d98a8] hover:text-[#edf0f5]'
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Tracks Area */}
        <div
          ref={scrollRef}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              setPxPerSec((p) =>
                e.deltaY < 0 ? Math.min(280, Math.round(p * 1.12)) : Math.max(12, Math.round(p * 0.88))
              );
            }
          }}
          className="relative flex-1 overflow-x-auto select-none"
        >
          <div style={{ width: `${trackWidthPx}px` }} className="relative">
            {/* Time Ruler */}
            <div
              onPointerDown={(e) => {
                const el = scrollRef.current;
                if (!el) return;
                const rect = el.getBoundingClientRect();
                const x = e.clientX - rect.left + el.scrollLeft;
                onScrubPlayhead(Math.min(timelineSpanMs, Math.max(0, pxToMs(x))));
                setScrubbing(true);
              }}
              className="relative h-7 cursor-pointer border-b border-[#2a313c] bg-[#161a21]"
            >
              {rulerTicks.map((ms) => (
                <div
                  key={ms}
                  style={{ left: `${msToPx(ms)}px` }}
                  className="absolute top-0 flex h-full flex-col justify-end border-l border-[#2a313c] pl-1 text-[10px] text-[#8d98a8] font-mono-tabular"
                >
                  <span>{formatRulerTime(ms)}</span>
                </div>
              ))}
            </div>

            {/* Track 1: Video */}
            <div
              onClick={() => onSelect(null)}
              className="relative h-14 border-b border-[#2a313c]/70 bg-[#0d0f13]"
            >
              {snapshot.videoClips.map((c: VideoClip) => {
                const b = getBounds('video', c.id, c.startMs, c.endMs);
                const leftPx = msToPx(b.startMs);
                const widthPx = Math.max(14, msToPx(b.endMs - b.startMs));
                const img = imageMap.get(c.imgId);
                const selected = selection?.track === 'video' && selection.id === c.id;

                return (
                  <div
                    key={c.id}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    onPointerDown={(e) => beginDrag(e, 'video', c.id, 'move', c.startMs, c.endMs)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ track: 'video', id: c.id });
                    }}
                    className={`absolute top-1 bottom-1 flex cursor-grab items-center overflow-hidden rounded-[5px] border bg-[#1f252e] active:cursor-grabbing ${
                      selected
                        ? 'z-20 border-[#ffb224] ring-1 ring-[#ffb224]'
                        : 'border-[#2a313c] hover:border-[#8d98a8]'
                    }`}
                  >
                    {renderTrimHandles('video', c.id, c.startMs, c.endMs)}
                    {img && (
                      <img
                        src={img.thumb}
                        alt={img.name}
                        draggable={false}
                        className="h-full w-14 shrink-0 object-cover opacity-90"
                      />
                    )}
                    <div className="min-w-0 flex-1 px-1.5">
                      <div className="truncate text-[11px] font-medium text-[#edf0f5]">
                        {img?.name || 'Image'}
                      </div>
                      <div className="truncate text-[10px] text-[#8d98a8] font-mono-tabular">
                        {c.in} → {c.out}
                        {c.cameraMode ? ` · ${c.cameraMode}` : ''}
                        {c.adjustments ? ' · FX' : ''}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Track 2: Voiceover */}
            <div
              onClick={() => onSelect(null)}
              className={`relative h-[52px] border-b border-[#2a313c]/70 bg-[#0f131a] ${
                snapshot.mutes.voice ? 'opacity-45' : ''
              }`}
            >
              {snapshot.voiceClips.map((c: AudioClip) => {
                const b = getBounds('voice', c.id, c.startMs, c.endMs);
                const leftPx = msToPx(b.startMs);
                const widthPx = Math.max(14, msToPx(b.endMs - b.startMs));
                const selected = selection?.track === 'voice' && selection.id === c.id;

                return (
                  <div
                    key={c.id}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    onPointerDown={(e) => beginDrag(e, 'voice', c.id, 'move', c.startMs, c.endMs)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ track: 'voice', id: c.id });
                    }}
                    className={`absolute top-1 bottom-1 cursor-grab overflow-hidden rounded-[5px] border bg-[#12263a] active:cursor-grabbing ${
                      selected
                        ? 'z-20 border-[#ffb224] ring-1 ring-[#ffb224]'
                        : 'border-sky-700/60 hover:border-sky-400'
                    }`}
                  >
                    {renderTrimHandles('voice', c.id, c.startMs, c.endMs)}
                    {voiceAsset && (
                      <WaveformStrip
                        asset={voiceAsset}
                        offsetMs={c.offsetMs}
                        durationMs={b.endMs - b.startMs}
                        widthPx={widthPx}
                        heightPx={42}
                        color="#38bdf8"
                      />
                    )}
                    <span className="pointer-events-none absolute top-0.5 left-1.5 truncate text-[10px] font-medium text-sky-100 drop-shadow">
                      {c.name}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Track 3: Music */}
            <div
              onClick={() => onSelect(null)}
              className={`relative h-12 border-b border-[#2a313c]/70 bg-[#0d0f13] ${
                snapshot.mutes.music ? 'opacity-45' : ''
              }`}
            >
              {snapshot.musicClips.map((c: AudioClip) => {
                const b = getBounds('music', c.id, c.startMs, c.endMs);
                const leftPx = msToPx(b.startMs);
                const widthPx = Math.max(14, msToPx(b.endMs - b.startMs));
                const selected = selection?.track === 'music' && selection.id === c.id;

                return (
                  <div
                    key={c.id}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    onPointerDown={(e) => beginDrag(e, 'music', c.id, 'move', c.startMs, c.endMs)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ track: 'music', id: c.id });
                    }}
                    className={`absolute top-1 bottom-1 cursor-grab overflow-hidden rounded-[5px] border bg-[#122d23] active:cursor-grabbing ${
                      selected
                        ? 'z-20 border-[#ffb224] ring-1 ring-[#ffb224]'
                        : 'border-emerald-700/60 hover:border-emerald-400'
                    }`}
                  >
                    {renderTrimHandles('music', c.id, c.startMs, c.endMs)}
                    {musicAsset && (
                      <WaveformStrip
                        asset={musicAsset}
                        offsetMs={c.offsetMs}
                        durationMs={b.endMs - b.startMs}
                        widthPx={widthPx}
                        heightPx={38}
                        color="#34d399"
                      />
                    )}
                    <span className="pointer-events-none absolute top-0.5 left-1.5 truncate text-[10px] font-medium text-emerald-100 drop-shadow">
                      {c.name} ({Math.round(c.volume * 100)}%)
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Track 4: Sound FX */}
            <div
              onClick={() => onSelect(null)}
              className={`relative h-10 border-b border-[#2a313c]/70 bg-[#0f131a] ${
                snapshot.mutes.sfx ? 'opacity-45' : ''
              }`}
            >
              {snapshot.sfxClips.map((c: SfxClip) => {
                const b = getBounds('sfx', c.id, c.startMs, c.endMs);
                const leftPx = msToPx(b.startMs);
                const widthPx = Math.max(18, msToPx(b.endMs - b.startMs));
                const selected = selection?.track === 'sfx' && selection.id === c.id;

                return (
                  <div
                    key={c.id}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    onPointerDown={(e) => beginDrag(e, 'sfx', c.id, 'move', c.startMs, c.endMs)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ track: 'sfx', id: c.id });
                    }}
                    className={`absolute top-1 bottom-1 flex cursor-grab items-center overflow-hidden rounded-[4px] border px-1.5 active:cursor-grabbing ${
                      selected
                        ? 'z-20 border-[#ffb224] bg-[#ffb224]/25 ring-1 ring-[#ffb224]'
                        : c.manual
                          ? 'border-amber-500/60 bg-amber-900/40 hover:border-amber-400'
                          : 'border-[#3a4250] bg-[#1f252e] hover:border-[#8d98a8]'
                    }`}
                  >
                    {renderTrimHandles('sfx', c.id, c.startMs, c.endMs)}
                    <span className="truncate text-[10px] text-[#edf0f5]">{c.sfxName}</span>
                  </div>
                );
              })}
            </div>

            {/* Track 5: Subtitles */}
            <div
              onClick={() => onSelect(null)}
              className={`relative h-10 border-b border-[#2a313c]/70 bg-[#0d0f13] ${
                snapshot.mutes.subtitles ? 'opacity-45' : ''
              }`}
            >
              {snapshot.cues.map((c: Cue) => {
                const b = getBounds('subtitles', c.id, c.startMs, c.endMs);
                const leftPx = msToPx(b.startMs);
                const widthPx = Math.max(16, msToPx(b.endMs - b.startMs));
                const selected = selection?.track === 'subtitles' && selection.id === c.id;

                return (
                  <div
                    key={c.id}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    onPointerDown={(e) =>
                      beginDrag(e, 'subtitles', c.id, 'move', c.startMs, c.endMs)
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ track: 'subtitles', id: c.id });
                    }}
                    className={`absolute top-1 bottom-1 flex cursor-grab items-center overflow-hidden rounded-[4px] border px-1.5 active:cursor-grabbing ${
                      selected
                        ? 'z-20 border-[#ffb224] bg-[#2d2410] ring-1 ring-[#ffb224]'
                        : 'border-[#313847] bg-[#1a1f29] hover:border-[#8d98a8]'
                    }`}
                  >
                    {renderTrimHandles('subtitles', c.id, c.startMs, c.endMs)}
                    <span className="truncate text-[11px] text-[#edf0f5]">{c.text}</span>
                  </div>
                );
              })}
            </div>

            {/* Track 6: Stickman & Motion Graphics */}
            <div
              onClick={() => onSelect(null)}
              className={`relative h-11 bg-[#0f131a] ${
                snapshot.mutes.graphics ? 'opacity-45' : ''
              }`}
            >
              {(snapshot.motionClips || []).map((c: MotionGraphicClip) => {
                const b = getBounds('graphics', c.id, c.startMs, c.endMs);
                const leftPx = msToPx(b.startMs);
                const widthPx = Math.max(22, msToPx(b.endMs - b.startMs));
                const selected = selection?.track === 'graphics' && selection.id === c.id;

                return (
                  <div
                    key={c.id}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    onPointerDown={(e) =>
                      beginDrag(e, 'graphics', c.id, 'move', c.startMs, c.endMs)
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ track: 'graphics', id: c.id });
                    }}
                    className={`absolute top-1 bottom-1 flex cursor-grab items-center gap-1.5 overflow-hidden rounded-[5px] border px-2 active:cursor-grabbing ${
                      selected
                        ? 'z-20 border-[#ffb224] bg-violet-900/60 ring-1 ring-[#ffb224]'
                        : 'border-violet-600/60 bg-violet-950/50 hover:border-violet-400'
                    }`}
                  >
                    {renderTrimHandles('graphics', c.id, c.startMs, c.endMs)}
                    {c.unverified && (
                      <span
                        title="Unverified data — update numbers/dates in inspector"
                        className="h-2 w-2 shrink-0 rounded-full bg-amber-400"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-medium text-violet-100">
                        {c.title}
                      </div>
                      <div className="truncate text-[9px] text-violet-300/80 font-mono-tabular">
                        {MOTION_KIND_LABELS[c.kind] || c.kind}
                        {c.unverified ? ' · unverified' : ''}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Playhead Indicator Line */}
            <div
              style={{ left: `${msToPx(playheadMs)}px` }}
              className="pointer-events-none absolute top-0 bottom-0 z-30 w-px bg-[#ffb224]"
            >
              <div className=" -ml-[5px] h-2.5 w-2.5 rounded-b-sm bg-[#ffb224]" />
            </div>
          </div>
        </div>
      </div>

      <p className="text-[11px] text-[#8d98a8]">
        Shortcuts: Space play/pause · S split at playhead · Del delete · Ctrl+C/V copy/paste ·
        Ctrl+D duplicate · Ctrl+Z / Ctrl+Shift+Z undo/redo · Left/Right nudge playhead · Ctrl+Wheel
        zoom
      </p>
    </div>
  );
}
