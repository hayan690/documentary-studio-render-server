import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import {
  ImageAsset,
  TimelineSelection,
  TimelineSnapshot,
  TrackType,
  AudioAsset,
} from '../types/studio';
import { formatTime } from '../engine/srtParser';
import { Volume2, VolumeX } from 'lucide-react';

interface MultitrackTimelineProps {
  snapshot: TimelineSnapshot;
  images: ImageAsset[];
  voiceAsset?: AudioAsset | null;
  musicAsset?: AudioAsset | null;
  selection: TimelineSelection | null;
  playheadMs: number;
  totalDurationMs: number;
  pxPerSec: number;
  tableViewMode: boolean;
  onSeekMs: (ms: number) => void;
  onSelectClip: (track: TrackType | null, id: string | null) => void;
  onToggleMute: (track: TrackType) => void;
}

function getVisibleItems<T extends { startMs: number; endMs: number }>(
  items: T[],
  minMs: number,
  maxMs: number
): T[] {
  const n = items.length;
  if (n === 0) return [];
  if (n <= 40) {
    return items.filter((item) => item.endMs >= minMs && item.startMs <= maxMs);
  }

  // Binary search for first item where endMs >= minMs
  let lo = 0;
  let hi = n - 1;
  let startIdx = n;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].endMs >= minMs) {
      startIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  // Walk slightly left in case of overlapping out-of-order durations
  startIdx = Math.max(0, startIdx - 4);
  const res: T[] = [];
  for (let i = startIdx; i < n; i++) {
    const item = items[i];
    if (item.startMs > maxMs) break;
    if (item.endMs >= minMs) {
      res.push(item);
    }
  }
  return res;
}

export const MultitrackTimeline: React.FC<MultitrackTimelineProps> = ({
  snapshot,
  images,
  voiceAsset,
  musicAsset,
  selection,
  playheadMs,
  totalDurationMs,
  pxPerSec,
  tableViewMode,
  onSeekMs,
  onSelectClip,
  onToggleMute,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(800);
  const [tableLimit, setTableLimit] = useState(100);
  const isDraggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartPlayheadRef = useRef(0);

  const pxPerMs = pxPerSec / 1000;
  const centerPx = viewportWidth / 2;

  const imagesById = useMemo(() => new Map(images.map((i) => [i.id, i])), [images]);

  useEffect(() => {
    const updateSize = () => {
      if (containerRef.current) {
        setViewportWidth(containerRef.current.clientWidth || 800);
      }
    };
    updateSize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
    if (ro && containerRef.current) ro.observe(containerRef.current);
    window.addEventListener('resize', updateSize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      isDraggingRef.current = true;
      dragStartXRef.current = e.clientX;
      dragStartPlayheadRef.current = playheadMs;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignored
      }
    },
    [playheadMs]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!isDraggingRef.current) return;
      const dx = e.clientX - dragStartXRef.current;
      const deltaMs = -dx / pxPerMs;
      const targetMs = Math.max(0, Math.min(totalDurationMs, dragStartPlayheadRef.current + deltaMs));
      onSeekMs(targetMs);
    },
    [onSeekMs, pxPerMs, totalDurationMs]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (!isDraggingRef.current) return;
      const dist = Math.abs(e.clientX - dragStartXRef.current);
      isDraggingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignored
      }

      if (dist < 4 && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const clickX = e.clientX - rect.left;
        const tappedMs = Math.max(0, Math.min(totalDurationMs, playheadMs + (clickX - centerPx) / pxPerMs));
        onSeekMs(tappedMs);
      }
    },
    [playheadMs, totalDurationMs, centerPx, pxPerMs, onSeekMs]
  );

  if (tableViewMode) {
    const visibleTableClips = snapshot.videoClips.slice(0, tableLimit);
    return (
      <div className="flex-1 bg-[#0A0D14] overflow-y-auto p-4 space-y-3 font-sans">
        <div className="flex items-center justify-between text-xs text-zinc-400 pb-2 border-b border-white/5">
          <span>Clip Table Index ({snapshot.videoClips.length} Video Clips)</span>
          <span className="font-mono text-amber-400">
            Total Duration: {(totalDurationMs / 1000).toFixed(1)}s
          </span>
        </div>

        <div className="space-y-2">
          {visibleTableClips.map((clip, idx) => {
            const img = imagesById.get(clip.imgId);
            const isSel = selection?.track === 'VIDEO' && selection.id === clip.id;
            return (
              <div
                key={clip.id}
                onClick={() => {
                  onSelectClip('VIDEO', clip.id);
                  onSeekMs(clip.startMs);
                }}
                className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer ${
                  isSel
                    ? 'bg-amber-500/15 border-amber-500/60 text-amber-200 shadow-lg'
                    : 'bg-[#11151F] border-white/5 hover:border-white/15 text-zinc-200'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-7 h-7 rounded bg-zinc-800 flex items-center justify-center font-mono text-xs text-amber-400 font-bold shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold text-xs truncate">
                      {img?.name || `Video Slide ${idx + 1}`}
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono mt-0.5">
                      In: <span className="text-amber-300">{clip.in}</span> &bull; Out:{' '}
                      <span className="text-amber-300">{clip.out}</span> &bull; Motion:{' '}
                      <span className="text-blue-300">{clip.cameraMode || 'default'}</span>
                    </div>
                  </div>
                </div>
                <div className="text-xs font-mono tabular-nums text-zinc-300 shrink-0 ml-3">
                  {formatTime(clip.startMs)} &rarr; {formatTime(clip.endMs)} (
                  {((clip.endMs - clip.startMs) / 1000).toFixed(1)}s)
                </div>
              </div>
            );
          })}
        </div>

        {snapshot.videoClips.length > tableLimit && (
          <button
            onClick={() => setTableLimit((l) => l + 150)}
            className="w-full py-2.5 bg-zinc-800/80 hover:bg-zinc-700/80 text-amber-300 text-xs font-semibold rounded-xl border border-white/5"
          >
            Show More Clips ({snapshot.videoClips.length - tableLimit} remaining)
          </button>
        )}
      </div>
    );
  }

  // Ruler & Visible Window Calculation
  const stepMs = pxPerSec >= 120 ? 500 : pxPerSec >= 60 ? 1000 : pxPerSec >= 25 ? 2000 : 5000;
  const visLeftMs = Math.max(0, playheadMs - centerPx / pxPerMs - 1500);
  const visRightMs = playheadMs + (viewportWidth - centerPx) / pxPerMs + 1500;

  const ticks: number[] = [];
  let t = Math.floor(visLeftMs / stepMs) * stepMs;
  while (t <= visRightMs) {
    ticks.push(t);
    t += stepMs;
  }

  const visibleVideoClips = getVisibleItems(snapshot.videoClips, visLeftMs, visRightMs);
  const visibleCues = snapshot.mutes.subtitles ? [] : getVisibleItems(snapshot.cues, visLeftMs, visRightMs);
  const visibleVoiceClips = snapshot.mutes.voice ? [] : getVisibleItems(snapshot.voiceClips, visLeftMs, visRightMs);
  const visibleMusicClips = snapshot.mutes.music ? [] : getVisibleItems(snapshot.musicClips, visLeftMs, visRightMs);
  const visibleSfxClips = snapshot.mutes.sfx ? [] : getVisibleItems(snapshot.sfxClips, visLeftMs, visRightMs);
  const visibleMotionClips = snapshot.mutes.graphics ? [] : getVisibleItems(snapshot.motionClips, visLeftMs, visRightMs);

  return (
    <div className="flex-1 flex bg-[#0A0D14] select-none overflow-hidden border-t border-white/5">
      {/* Track Headers Column */}
      <div className="w-16 shrink-0 bg-[#0B0D13] border-r border-white/5 flex flex-col z-10">
        <div className="h-7 flex items-center justify-center border-b border-white/5 text-[10px] font-mono text-zinc-500 font-bold">
          TIME
        </div>
        <TrackHeaderCell label="VID" accent="#38BDF8" muted={false} />
        <TrackHeaderCell
          label="SUB"
          accent="#FDE047"
          muted={snapshot.mutes.subtitles}
          onToggle={() => onToggleMute('SUBTITLES')}
        />
        <TrackHeaderCell
          label="VOC"
          accent="#4ADE80"
          muted={snapshot.mutes.voice}
          onToggle={() => onToggleMute('VOICE')}
        />
        <TrackHeaderCell
          label="MUS"
          accent="#A78BFA"
          muted={snapshot.mutes.music}
          onToggle={() => onToggleMute('MUSIC')}
        />
        <TrackHeaderCell
          label="SFX"
          accent="#FB923C"
          muted={snapshot.mutes.sfx}
          onToggle={() => onToggleMute('SFX')}
        />
        <TrackHeaderCell
          label="GFX"
          accent="#F472B6"
          muted={snapshot.mutes.graphics}
          onToggle={() => onToggleMute('GRAPHICS')}
        />
      </div>

      {/* Timeline Scrubbing Track Area */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onClick={() => onSelectClip(null, null)}
        className="flex-1 relative overflow-hidden cursor-grab active:cursor-grabbing bg-[#080A0E]"
      >
        {/* Fixed Center Red Playhead Needle */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-30 pointer-events-none shadow-[0_0_8px_rgba(239,68,68,0.8)]"
          style={{ left: `${centerPx}px` }}
        >
          <div className="absolute -top-1 -left-2 w-4 h-3 bg-red-500 clip-triangle shadow-md" />
        </div>

        {/* Ruler Row */}
        <div className="h-7 border-b border-white/5 relative bg-[#0B0D13]">
          {ticks.map((tickMs) => {
            const x = centerPx + (tickMs - playheadMs) * pxPerMs;
            if (x < -60 || x > viewportWidth + 60) return null;
            return (
              <div
                key={tickMs}
                className="absolute top-0 bottom-0 flex flex-col justify-end items-center pointer-events-none"
                style={{ left: `${x}px` }}
              >
                <span className="text-[10px] font-mono text-zinc-500 mb-0.5 whitespace-nowrap">
                  {formatTime(tickMs)}
                </span>
                <div className="w-px h-2 bg-zinc-700" />
              </div>
            );
          })}
        </div>

        {/* Tracks Container */}
        <div className="flex flex-col">
          {/* 1. Video Track */}
          <div className="h-10 border-b border-white/5 relative bg-[#0D1017]/80 overflow-hidden">
            {visibleVideoClips.map((clip) => {
              const left = centerPx + (clip.startMs - playheadMs) * pxPerMs;
              const width = Math.max(14, (clip.endMs - clip.startMs) * pxPerMs);
              const isSel = selection?.track === 'VIDEO' && selection.id === clip.id;
              const img = imagesById.get(clip.imgId);

              return (
                <div
                  key={clip.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectClip('VIDEO', clip.id);
                  }}
                  className={`absolute top-1 bottom-1 rounded-md border px-1.5 py-1 flex items-center justify-between text-xs font-medium cursor-pointer ${
                    isSel
                      ? 'bg-sky-500/30 border-sky-400 text-sky-200 ring-2 ring-sky-400/40 z-20 shadow-lg'
                      : 'bg-[#161D2E] border-sky-500/30 text-sky-300 hover:border-sky-400/60 z-10'
                  }`}
                  style={{ left: `${left}px`, width: `${width}px` }}
                >
                  <span className="truncate pr-1 text-[11px]">{img?.name || 'Video Slide'}</span>
                  {width > 56 && (
                    <span className="text-[10px] font-mono text-sky-400/70 shrink-0">
                      {((clip.endMs - clip.startMs) / 1000).toFixed(1)}s
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* 2. Subtitles Track */}
          <div className="h-9 border-b border-white/5 relative bg-[#0B0D13]/60 overflow-hidden">
            {visibleCues.map((cue) => {
              const left = centerPx + (cue.startMs - playheadMs) * pxPerMs;
              const width = Math.max(16, (cue.endMs - cue.startMs) * pxPerMs);
              const isSel = selection?.track === 'SUBTITLES' && selection.id === cue.id;

              return (
                <div
                  key={cue.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectClip('SUBTITLES', cue.id);
                  }}
                  className={`absolute top-1 bottom-1 rounded-md border px-1.5 flex items-center text-[11px] font-medium truncate cursor-pointer ${
                    isSel
                      ? 'bg-yellow-500/30 border-yellow-400 text-yellow-200 z-20'
                      : 'bg-yellow-500/15 border-yellow-500/30 text-yellow-300 hover:border-yellow-400/60 z-10'
                  }`}
                  style={{ left: `${left}px`, width: `${width}px` }}
                >
                  <span className="truncate">{cue.text}</span>
                </div>
              );
            })}
          </div>

          {/* 3. Voice Track */}
          <div className="h-9 border-b border-white/5 relative bg-[#0D1017]/80 overflow-hidden">
            {visibleVoiceClips.map((clip) => {
              const left = centerPx + (clip.startMs - playheadMs) * pxPerMs;
              const width = Math.max(20, (clip.endMs - clip.startMs) * pxPerMs);
              const isSel = selection?.track === 'VOICE' && selection.id === clip.id;

              return (
                <div
                  key={clip.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectClip('VOICE', clip.id);
                  }}
                  className={`absolute top-1 bottom-1 rounded-md border px-2 flex items-center justify-between text-xs cursor-pointer overflow-hidden ${
                    isSel
                      ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200 z-20'
                      : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:border-emerald-400/60 z-10'
                  }`}
                  style={{ left: `${left}px`, width: `${width}px` }}
                >
                  {voiceAsset && voiceAsset.peaks.length > 0 && (
                    <WaveformOverlay peaks={voiceAsset.peaks} color="rgba(74, 222, 128, 0.25)" />
                  )}
                  <span className="truncate relative z-10">{clip.name}</span>
                  <span className="text-[10px] font-mono text-emerald-400/80 relative z-10">VO</span>
                </div>
              );
            })}
          </div>

          {/* 4. Music Track */}
          <div className="h-9 border-b border-white/5 relative bg-[#0B0D13]/60 overflow-hidden">
            {visibleMusicClips.map((clip) => {
              const left = centerPx + (clip.startMs - playheadMs) * pxPerMs;
              const width = Math.max(20, (clip.endMs - clip.startMs) * pxPerMs);
              const isSel = selection?.track === 'MUSIC' && selection.id === clip.id;

              return (
                <div
                  key={clip.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectClip('MUSIC', clip.id);
                  }}
                  className={`absolute top-1 bottom-1 rounded-md border px-2 flex items-center justify-between text-xs cursor-pointer overflow-hidden ${
                    isSel
                      ? 'bg-purple-500/30 border-purple-400 text-purple-200 z-20'
                      : 'bg-purple-500/15 border-purple-500/30 text-purple-300 hover:border-purple-400/60 z-10'
                  }`}
                  style={{ left: `${left}px`, width: `${width}px` }}
                >
                  {musicAsset && musicAsset.peaks.length > 0 && (
                    <WaveformOverlay peaks={musicAsset.peaks} color="rgba(167, 139, 250, 0.25)" />
                  )}
                  <span className="truncate relative z-10">{clip.name}</span>
                  <span className="text-[10px] font-mono text-purple-400/80 relative z-10">BGM</span>
                </div>
              );
            })}
          </div>

          {/* 5. SFX Track */}
          <div className="h-9 border-b border-white/5 relative bg-[#0D1017]/80 overflow-hidden">
            {visibleSfxClips.map((clip) => {
              const left = centerPx + (clip.startMs - playheadMs) * pxPerMs;
              const width = Math.max(16, (clip.endMs - clip.startMs) * pxPerMs);
              const isSel = selection?.track === 'SFX' && selection.id === clip.id;

              return (
                <div
                  key={clip.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectClip('SFX', clip.id);
                  }}
                  className={`absolute top-1.5 bottom-1.5 rounded border px-1.5 flex items-center text-[11px] cursor-pointer ${
                    isSel
                      ? 'bg-amber-500/30 border-amber-400 text-amber-200 z-20'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300 hover:border-amber-400/60 z-10'
                  }`}
                  style={{ left: `${left}px`, width: `${width}px` }}
                >
                  <span className="truncate">{clip.sfxName}</span>
                </div>
              );
            })}
          </div>

          {/* 6. Motion Graphics Track */}
          <div className="h-9 relative bg-[#0B0D13]/60 overflow-hidden">
            {visibleMotionClips.map((clip) => {
              const left = centerPx + (clip.startMs - playheadMs) * pxPerMs;
              const width = Math.max(20, (clip.endMs - clip.startMs) * pxPerMs);
              const isSel = selection?.track === 'GRAPHICS' && selection.id === clip.id;

              return (
                <div
                  key={clip.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectClip('GRAPHICS', clip.id);
                  }}
                  className={`absolute top-1 bottom-1 rounded-md border px-2 flex items-center justify-between text-xs cursor-pointer ${
                    isSel
                      ? 'bg-pink-500/30 border-pink-400 text-pink-200 z-20'
                      : 'bg-pink-500/15 border-pink-500/30 text-pink-300 hover:border-pink-400/60 z-10'
                  }`}
                  style={{ left: `${left}px`, width: `${width}px` }}
                >
                  <span className="truncate">{clip.label}</span>
                  {width > 64 && (
                    <span className="text-[10px] font-mono text-pink-400/70 uppercase">{clip.kind}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

const WaveformOverlay: React.FC<{ peaks: number[]; color: string }> = React.memo(({ peaks, color }) => {
  const sampleCount = Math.min(40, peaks.length);
  const step = Math.max(1, Math.floor(peaks.length / sampleCount));
  return (
    <div className="absolute inset-0 flex items-center justify-between px-1 pointer-events-none opacity-80">
      {Array.from({ length: sampleCount }, (_, i) => {
        const val = Math.max(0.1, Math.min(1, peaks[i * step] || 0.2));
        return (
          <div
            key={i}
            style={{
              height: `${Math.round(val * 80)}%`,
              backgroundColor: color,
            }}
            className="w-[2px] rounded-full"
          />
        );
      })}
    </div>
  );
});

interface TrackHeaderCellProps {
  label: string;
  accent: string;
  muted: boolean;
  onToggle?: () => void;
}

const TrackHeaderCell: React.FC<TrackHeaderCellProps> = ({ label, accent, muted, onToggle }) => {
  return (
    <div className="h-9 border-b border-white/5 px-2 flex items-center justify-between text-[11px] font-mono font-bold bg-[#0B0D13]">
      <span style={{ color: accent }} className="truncate">
        {label}
      </span>
      {onToggle && (
        <button
          onClick={onToggle}
          className={`p-1 rounded transition-colors ${
            muted ? 'text-red-400 bg-red-500/10' : 'text-zinc-500 hover:text-zinc-300'
          }`}
          title={muted ? 'Unmute Track' : 'Mute Track'}
        >
          {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
        </button>
      )}
    </div>
  );
};
