import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  ActiveSheetType,
  CloudState,
  PersistedProjectPayload,
  TimelineSelection,
  TrackType,
} from '../types/studio';
import { formatTime, parseDimensions } from '../engine/srtParser';
import { drawCanvasFrame } from '../engine/frameRenderer';
import { mediaBlobStore } from '../data/mediaBlobStore';
import { MultitrackTimeline } from './MultitrackTimeline';
import {
  ArrowLeft,
  Play,
  Pause,
  Undo2,
  Redo2,
  SkipBack,
  SkipForward,
  Images,
  Wand2,
  Volume2,
  Type,
  Music,
  Sparkles,
  Palette,
  FolderGit2,
  Settings,
  UploadCloud,
  Scissors,
  Copy,
  Trash2,
  Clock,
  SlidersHorizontal,
  ArrowRightLeft,
  Camera,
  Table2,
  ZoomIn,
  ZoomOut,
  Loader2,
  CheckCircle2,
} from 'lucide-react';

interface EditorScreenProps {
  project: PersistedProjectPayload;
  playheadMs: number;
  isPlaying: boolean;
  totalDurationMs: number;
  selection: TimelineSelection | null;
  canUndo: boolean;
  canRedo: boolean;
  pxPerSec: number;
  tableViewMode: boolean;
  cloud: CloudState;
  onBackHome: () => void;
  onTogglePlay: () => void;
  onSeekMs: (ms: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onSelectClip: (track: TrackType | null, id: string | null) => void;
  onToggleMute: (track: TrackType) => void;
  onChangePxPerSec: (val: number) => void;
  onToggleTableView: () => void;
  onOpenSheet: (sheet: ActiveSheetType) => void;
  onSplitSelection: () => void;
  onDuplicateSelection: () => void;
  onDeleteSelection: () => void;
}

export const EditorScreen: React.FC<EditorScreenProps> = ({
  project,
  playheadMs,
  isPlaying,
  totalDurationMs,
  selection,
  canUndo,
  canRedo,
  pxPerSec,
  tableViewMode,
  cloud,
  onBackHome,
  onTogglePlay,
  onSeekMs,
  onUndo,
  onRedo,
  onSelectClip,
  onToggleMute,
  onChangePxPerSec,
  onToggleTableView,
  onOpenSheet,
  onSplitSelection,
  onDuplicateSelection,
  onDeleteSelection,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [imageLoadTick, setImageLoadTick] = useState(0);

  const [renderW, renderH] = useMemo(
    () => parseDimensions(project.style.size),
    [project.style.size]
  );

  // Preview resolution capped at <= 960px on long side for instant 60fps scrubbing & playback
  const [previewW, previewH] = useMemo(() => {
    const maxDim = 960;
    if (renderW >= renderH) {
      const w = Math.min(maxDim, renderW);
      const h = Math.round((w * renderH) / renderW);
      return [w, h];
    } else {
      const h = Math.min(maxDim, renderH);
      const w = Math.round((h * renderW) / renderH);
      return [w, h];
    }
  }, [renderW, renderH]);

  const imagesById = useMemo(
    () => new Map(project.images.map((i) => [i.id, i])),
    [project.images]
  );

  const triggerRepaint = useCallback(() => {
    setImageLoadTick((t) => (t + 1) % 100000);
  }, []);

  const imageProvider = useCallback(
    (img: (typeof project.images)[number]) =>
      mediaBlobStore.getCachedImageElement(img, triggerRepaint),
    [triggerRepaint]
  );

  // Render active video frame + preload upcoming clips
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const snap = project.timeline;
    const style = project.style;

    drawCanvasFrame(
      ctx,
      previewW,
      previewH,
      playheadMs,
      snap.videoClips,
      imagesById,
      imageProvider,
      snap.mutes.graphics ? [] : snap.motionClips,
      snap.cues,
      style.motion,
      style.fill,
      style.subs && !snap.mutes.subtitles,
      style.subtitleStyle
    );

    const activeIdx = snap.videoClips.findIndex(
      (c) => playheadMs >= c.startMs && playheadMs <= c.endMs
    );
    if (activeIdx >= 0) {
      mediaBlobStore.preloadAhead(snap.videoClips, imagesById, activeIdx, 3);
    }
  }, [
    project.timeline,
    project.style,
    playheadMs,
    previewW,
    previewH,
    imagesById,
    imageProvider,
    imageLoadTick,
  ]);

  const isCloudBusy =
    cloud.jobStatus === 'uploading' ||
    cloud.jobStatus === 'queued' ||
    cloud.jobStatus === 'rendering';

  const activeServerJobs = cloud.history.filter(
    (j) => j.status === 'queued' || j.status === 'rendering' || j.status === 'uploading'
  );
  const doneServerJobs = cloud.history.filter((j) => j.status === 'done');

  const toolButtons: Array<{
    sheet: ActiveSheetType;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
  }> = [
    {
      sheet: 'MEDIA',
      label: 'Media',
      icon: <Images className="w-3.5 h-3.5" />,
      badge: project.images.length > 0 ? project.images.length : undefined,
    },
    { sheet: 'MATCH', label: 'Smart Match', icon: <Wand2 className="w-3.5 h-3.5" /> },
    { sheet: 'AUDIO', label: 'Audio & Mix', icon: <Volume2 className="w-3.5 h-3.5" /> },
    {
      sheet: 'TEXT',
      label: 'Subtitles',
      icon: <Type className="w-3.5 h-3.5" />,
      badge: project.timeline.cues.length > 0 ? project.timeline.cues.length : undefined,
    },
    { sheet: 'SOUNDS', label: 'SFX', icon: <Music className="w-3.5 h-3.5" /> },
    { sheet: 'GRAPHICS', label: 'Motion FX', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { sheet: 'STYLE', label: 'Style', icon: <Palette className="w-3.5 h-3.5" /> },
    { sheet: 'PROJECTS', label: 'Projects', icon: <FolderGit2 className="w-3.5 h-3.5" /> },
    {
      sheet: 'SETTINGS',
      label: 'Settings',
      icon: <Settings className="w-3.5 h-3.5" />,
      badge: activeServerJobs.length > 0 ? `${activeServerJobs[0].progress}%` : undefined,
    },
  ];

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#080A0E] text-slate-100 flex flex-col select-none">
      {/* Top Studio Header */}
      <header className="h-12 px-3 bg-[#0D1017] border-b border-slate-800/90 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={onBackHome}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            title="Back to Home"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => onOpenSheet('PROJECTS')}
            className="text-left min-w-0 px-2 py-1 rounded-lg hover:bg-slate-800/70 transition-colors"
            title="Manage project & backups"
          >
            <div className="text-xs font-bold text-slate-100 truncate max-w-[160px] sm:max-w-[260px]">
              {project.name}
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              {project.style.size} · {project.style.fps}fps · {project.images.length} imgs
            </div>
          </button>
        </div>

        {/* Center/Right Tool Strip */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-1">
          {toolButtons.map((btn) => (
            <button
              key={btn.sheet}
              onClick={() => onOpenSheet(btn.sheet)}
              className="px-2.5 py-1.5 rounded-lg bg-[#151A25] hover:bg-slate-800 border border-slate-800/90 text-[11px] font-semibold text-slate-200 flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <span className="text-amber-400">{btn.icon}</span>
              <span className="hidden md:inline">{btn.label}</span>
              {btn.badge !== undefined && (
                <span className="px-1 py-0.2 bg-amber-500/20 text-amber-300 rounded text-[9px] font-mono font-bold">
                  {btn.badge}
                </span>
              )}
            </button>
          ))}

          {/* Live Cloud Pill -> Opens Settings Cloud Renders tab */}
          {(isCloudBusy || activeServerJobs.length > 0 || doneServerJobs.length > 0) && (
            <button
              onClick={() => onOpenSheet('SETTINGS')}
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
                isCloudBusy || activeServerJobs.length > 0
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              }`}
              title="View live cloud renders & downloads in Settings"
            >
              {isCloudBusy || activeServerJobs.length > 0 ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    {cloud.activeJobId || activeServerJobs.length > 0
                      ? `${cloud.progress || activeServerJobs[0]?.progress || 0}%`
                      : `${cloud.progress}%`}
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{doneServerJobs.length} MP4 Ready</span>
                </>
              )}
            </button>
          )}

          <button
            onClick={() => onOpenSheet('EXPORT')}
            className="ml-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </div>
      </header>

      {/* Video Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-3 sm:p-4 bg-[#06080B] relative">
        <div
          className="relative max-h-full max-w-full shadow-2xl border border-slate-800/80 rounded-xl overflow-hidden bg-black flex items-center justify-center"
          style={{ aspectRatio: `${renderW} / ${renderH}` }}
        >
          <canvas
            ref={canvasRef}
            width={previewW}
            height={previewH}
            className="w-full h-full object-contain block"
          />
          {project.timeline.videoClips.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 bg-black/50 pointer-events-none">
              <Images className="w-8 h-8 text-amber-400/80 mb-2" />
              <div className="text-xs font-bold text-slate-200">
                Timeline Empty — Open Media to Add Images (Up to 1,000+)
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Voiceover, music beds, SRT subtitles, and motion graphics sync automatically.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport & Timeline Controls */}
      <div className="h-11 px-3 bg-[#0E121B] border-y border-slate-800/90 flex items-center justify-between gap-2 shrink-0">
        {/* Left: Undo / Redo */}
        <div className="flex items-center gap-1">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 disabled:opacity-30 transition-colors"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 disabled:opacity-30 transition-colors"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        {/* Center: Playback Transport & Timecode */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => onSeekMs(0)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Jump to start"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onSeekMs(Math.max(0, playheadMs - 1000))}
            className="px-2 py-1 rounded-md text-[10px] font-mono text-slate-400 hover:text-white hover:bg-slate-800"
          >
            -1s
          </button>

          <button
            onClick={onTogglePlay}
            className="w-8 h-8 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center shadow transition-colors"
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>

          <button
            onClick={() => onSeekMs(Math.min(totalDurationMs, playheadMs + 1000))}
            className="px-2 py-1 rounded-md text-[10px] font-mono text-slate-400 hover:text-white hover:bg-slate-800"
          >
            +1s
          </button>
          <button
            onClick={() => onSeekMs(totalDurationMs)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Jump to end"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <div className="hidden sm:flex items-center gap-1 ml-2 px-2.5 py-1 rounded-lg bg-[#080A0E] border border-slate-800 text-[11px] font-mono">
            <span className="text-amber-400 font-bold">{formatTime(playheadMs)}</span>
            <span className="text-slate-600">/</span>
            <span className="text-slate-400">{formatTime(totalDurationMs)}</span>
          </div>
        </div>

        {/* Right: Timeline Zoom & Table View */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onChangePxPerSec(Math.max(12, pxPerSec - 10))}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            title="Zoom out timeline"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={12}
            max={140}
            value={pxPerSec}
            onChange={(e) => onChangePxPerSec(parseInt(e.target.value, 10))}
            className="w-16 sm:w-24 accent-amber-500 h-1 bg-slate-800 rounded cursor-pointer hidden sm:block"
          />
          <button
            onClick={() => onChangePxPerSec(Math.min(140, pxPerSec + 10))}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            title="Zoom in timeline"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onToggleTableView}
            className={`p-1.5 rounded-lg border text-xs flex items-center gap-1 transition-colors ${
              tableViewMode
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                : 'border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
            title="Toggle Clip Table Mode"
          >
            <Table2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Multitrack Timeline */}
      <div className="h-[268px] sm:h-[290px] shrink-0 flex flex-col min-h-0">
        <MultitrackTimeline
          snapshot={project.timeline}
          images={project.images}
          voiceAsset={project.voice}
          musicAsset={project.music}
          selection={selection}
          playheadMs={playheadMs}
          totalDurationMs={totalDurationMs}
          pxPerSec={pxPerSec}
          tableViewMode={tableViewMode}
          onSeekMs={onSeekMs}
          onSelectClip={onSelectClip}
          onToggleMute={onToggleMute}
        />
      </div>

      {/* Contextual Selection Action Bar */}
      {selection && (
        <div className="h-11 px-3 bg-[#141926] border-t border-amber-500/30 flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-extrabold uppercase">
              {selection.track}
            </span>
            <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">
              {selection.id}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {selection.track === 'VIDEO' && (
              <>
                <button
                  onClick={() => onOpenSheet('CAMERA')}
                  className="px-2.5 py-1 rounded-lg bg-[#1C2333] hover:bg-slate-700 text-xs font-semibold text-slate-100 flex items-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5 text-amber-400" />
                  <span>Camera</span>
                </button>
                <button
                  onClick={() => onOpenSheet('TRANSITION')}
                  className="px-2.5 py-1 rounded-lg bg-[#1C2333] hover:bg-slate-700 text-xs font-semibold text-slate-100 flex items-center gap-1.5"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5 text-amber-400" />
                  <span>Transition</span>
                </button>
              </>
            )}

            {(selection.track === 'VOICE' ||
              selection.track === 'MUSIC' ||
              selection.track === 'SFX') && (
              <button
                onClick={() => onOpenSheet('AUDIO')}
                className="px-2.5 py-1 rounded-lg bg-[#1C2333] hover:bg-slate-700 text-xs font-semibold text-slate-100 flex items-center gap-1.5"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                <span>Audio Mix</span>
              </button>
            )}

            {selection.track === 'SUBTITLES' && (
              <button
                onClick={() => onOpenSheet('TEXT')}
                className="px-2.5 py-1 rounded-lg bg-[#1C2333] hover:bg-slate-700 text-xs font-semibold text-slate-100 flex items-center gap-1.5"
              >
                <Type className="w-3.5 h-3.5 text-amber-400" />
                <span>Edit Subtitle</span>
              </button>
            )}

            {selection.track === 'GRAPHICS' && (
              <button
                onClick={() => onOpenSheet('GRAPHICS')}
                className="px-2.5 py-1 rounded-lg bg-[#1C2333] hover:bg-slate-700 text-xs font-semibold text-slate-100 flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Edit Graphic</span>
              </button>
            )}

            <button
              onClick={() => onOpenSheet('TIMING')}
              className="px-2.5 py-1 rounded-lg bg-[#1C2333] hover:bg-slate-700 text-xs font-semibold text-slate-100 flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>Timing</span>
            </button>

            <button
              onClick={onSplitSelection}
              className="px-2.5 py-1 rounded-lg bg-[#1C2333] hover:bg-slate-700 text-xs font-semibold text-slate-100 flex items-center gap-1.5"
            >
              <Scissors className="w-3.5 h-3.5 text-amber-400" />
              <span>Split</span>
            </button>

            <button
              onClick={onDuplicateSelection}
              className="px-2.5 py-1 rounded-lg bg-[#1C2333] hover:bg-slate-700 text-xs font-semibold text-slate-100 flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5 text-amber-400" />
              <span>Duplicate</span>
            </button>

            <button
              onClick={onDeleteSelection}
              className="px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-xs font-semibold text-red-300 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
