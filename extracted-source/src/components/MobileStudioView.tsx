/**
 * Phone editor: CapCut-style layout.
 * Top bar, large preview, transport, scrolling multitrack timeline with a fixed
 * centre playhead, a bottom tool bar, and bottom sheets for every setting.
 * Everything here calls real App handlers; there are no placeholder controls.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Captions,
  CheckCircle2,
  Clipboard,
  Copy,
  CopyPlus,
  Download,
  Edit3,
  Film,
  FolderArchive,
  FolderOpen,
  Layers,
  Music,
  Mic,
  Pause,
  Play,
  Plus,
  Redo2,
  Scissors,
  Settings,
  Sliders,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
  Camera,
  Save,
  Layers as LayersIcon,
  FileText,
} from 'lucide-react';
import type {
  ImageAsset,
  AudioAsset,
  AudioClip,
  SfxClip,
  VideoClip,
  TimelineSnapshot,
  ProjectStyle,
  TimelineSelection,
  TrackKind,
  TransitionId,
  ZoomMotion,
  ExportFps,
  ExportResult,
} from '../types/studio';
import type { SavedProjectRecord } from '../lib/projectDb';
import { TRANSITIONS, CAMERA_MOTION_LABELS } from '../lib/renderer';
import { BUILT_IN_MUSIC_NAMES } from '../lib/audio';
import type { CloudCfg, CloudState } from '../lib/cloudRender';

export interface MobileStudioViewProps {
  projectName: string;
  images: ImageAsset[];
  voiceAsset: AudioAsset | null;
  musicAsset: AudioAsset | null;
  timeline: TimelineSnapshot;
  style: ProjectStyle;
  playheadMs: number;
  totalDurationMs: number;
  selection: TimelineSelection | null;
  canUndo: boolean;
  canRedo: boolean;
  savedProjects: SavedProjectRecord[];
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  canvasW: number;
  canvasH: number;
  playing: boolean;
  status: { text: string; bad: boolean };
  progress: number;
  exporting: boolean;
  busy: boolean;
  exportResult: ExportResult | null;
  shapes: { value: string; label: string }[];
  matchNode: React.ReactNode;
  reportNode: React.ReactNode;
  onTogglePlay: () => void;
  onSeek: (ms: number) => void;
  onSelect: (sel: TimelineSelection | null) => void;
  onOpenProjectManager: () => void;
  onOpenSavedProject: (id: string) => void;
  onDeleteSavedProject: (id: string) => void;
  onManualSaveProject: () => void;
  onRenameProject: (name: string) => void;
  onDeleteImage: (id: string) => void;
  onDeleteVoice: () => void;
  onDeleteMusic: () => void;
  onDeleteSrt: () => void;
  onUploadSrt: (file: File) => void;
  onUploadVoice: (file: File) => void;
  onUploadMusic: (file: File) => void;
  onUploadImages: (files: FileList) => void;
  onUploadZip: (files: FileList | File[]) => void;
  onUploadSfx: (files: FileList) => void;
  upload: { active: boolean; percent: number; message: string; detail?: string; done?: number; total?: number };
  onCancelUpload: () => void;
  previewJob: { done: number; total: number } | null;
  onAddBuiltInMusic: (name: string) => void;
  onReplaceImage: (imgId: string, file: File) => void;
  onOpenSubtitleEditor: () => void;
  onOpenSfxLibrary: () => void;
  onOpenMotion: () => void;
  onStartExport: () => void;
  cloud: CloudState;
  cloudCfg: CloudCfg;
  cloudTestMsg: string;
  onCloudCfg: (c: CloudCfg) => void;
  onCloudTest: () => void;
  onCloudRender: () => void;
  onCloudCancel: () => void;
  onCloudDownload: () => void;
  onCloudForget: () => void;
  onCancel: () => void;
  onSaveVideo: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSplit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onToggleMute: (track: 'voice' | 'music' | 'sfx' | 'subtitles') => void;
  onUpdateStyle: <K extends keyof ProjectStyle>(key: K, value: ProjectStyle[K]) => void;
  onUpdateVideoClip: (id: string, patch: Partial<VideoClip>) => void;
  onUpdateAudioClip: (track: 'voice' | 'music', id: string, patch: Partial<AudioClip>) => void;
  onUpdateSfxClip: (id: string, patch: Partial<SfxClip>) => void;
  onDesktop: () => void;
}

type Sheet =
  | null
  | 'media'
  | 'transition'
  | 'camera'
  | 'timing'
  | 'audio'
  | 'text'
  | 'style'
  | 'export'
  | 'projects'
  | 'match';

const AMBER = '#ffb224';

const fmt = (ms: number) => {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
};
const ago = (t: number) => {
  const d = Date.now() - t;
  if (d < 60000) return 'just now';
  if (d < 3600000) return `${Math.floor(d / 60000)} min ago`;
  if (d < 86400000) return `${Math.floor(d / 3600000)} h ago`;
  return new Date(t).toLocaleDateString();
};
const mb = (n: number) => (n / 1048576).toFixed(1) + ' MB';

/* ---------- small building blocks ---------- */

function Tool(props: {
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={props.onClick}
      className={`flex w-[62px] shrink-0 flex-col items-center gap-1 py-1.5 text-[10px] font-medium disabled:opacity-30 ${
        props.danger ? 'text-[#ff7a66]' : props.active ? 'text-[#ffb224]' : 'text-[#c9d0db]'
      }`}
    >
      <span className="flex h-6 w-6 items-center justify-center">{props.icon}</span>
      <span className="whitespace-nowrap">{props.label}</span>
    </button>
  );
}

function SheetFrame(props: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-40 flex flex-col justify-end">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/60"
        onClick={props.onClose}
      />
      <div className="relative flex max-h-[78%] flex-col rounded-t-2xl border-t border-[#2a313c] bg-[#151922]">
        <div className="flex items-center justify-between px-4 pb-2 pt-3">
          <h2 className="text-sm font-bold text-white">{props.title}</h2>
          <button
            type="button"
            aria-label="Close sheet"
            onClick={props.onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#222834] text-[#c9d0db]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 pb-6">{props.children}</div>
      </div>
    </div>
  );
}

function Chip(props: { on?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium ${
        props.on
          ? 'border-[#ffb224] bg-[#ffb224] text-[#1a1200]'
          : 'border-[#2a313c] bg-[#1c222c] text-[#c9d0db]'
      }`}
    >
      {props.children}
    </button>
  );
}

function Label(props: { children: React.ReactNode }) {
  return (
    <div className="mb-1.5 mt-4 text-[11px] font-semibold uppercase tracking-wider text-[#8d98a8]">
      {props.children}
    </div>
  );
}

function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="mt-3">
      <div className="mb-1 flex justify-between text-xs text-[#c9d0db]">
        <span>{props.label}</span>
        <span className="font-mono text-[#ffb224]">
          {props.show ? props.show(props.value) : props.value}
        </span>
      </div>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="h-6 w-full accent-[#ffb224]"
      />
    </div>
  );
}

function PickFile(props: {
  label: string;
  sub?: string;
  accept: string;
  multiple?: boolean;
  icon: React.ReactNode;
  onFiles: (f: FileList) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-[#2a313c] bg-[#1c222c] p-3 active:bg-[#232a36]">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2a2314] text-[#ffb224]">
        {props.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-white">{props.label}</span>
        {props.sub && <span className="block truncate text-[11px] text-[#8d98a8]">{props.sub}</span>}
      </span>
      <Plus className="h-4 w-4 text-[#8d98a8]" />
      <input
        type="file"
        hidden
        accept={props.accept}
        multiple={props.multiple}
        onChange={(e) => {
          if (e.target.files && e.target.files.length) props.onFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </label>
  );
}

function Wave({ asset, offsetMs, lenMs, w, h, color }: { asset: AudioAsset; offsetMs: number; lenMs: number; w: number; h: number; color: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const cw = Math.max(1, Math.min(2400, Math.round(w)));
    c.width = cw;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, cw, h);
    g.fillStyle = color;
    const peaks = asset.peaks || [];
    if (!peaks.length || !asset.durationMs) return;
    const mx = Math.max(0.0001, ...peaks.slice(0, 20000));
    for (let x = 0; x < cw; x += 2) {
      const ms = offsetMs + (x / cw) * lenMs;
      const i = Math.min(peaks.length - 1, Math.floor((ms / asset.durationMs) * peaks.length));
      const v = Math.max(0.04, Math.min(1, (peaks[i] || 0) / mx));
      const bh = v * (h - 6);
      g.fillRect(x, (h - bh) / 2, 1.4, bh);
    }
  }, [asset, offsetMs, lenMs, w, h, color]);
  return <canvas ref={ref} style={{ width: w, height: h }} className="pointer-events-none block" />;
}

/* ---------- main view ---------- */

export function MobileStudioView(p: MobileStudioViewProps) {
  const {
    timeline: tl,
    style,
    selection: sel,
    images,
    voiceAsset,
    musicAsset,
    totalDurationMs,
    playheadMs,
  } = p;

  const hasContent = images.length > 0 || !!voiceAsset || tl.videoClips.length > 0;
  const [screen, setScreen] = useState<'home' | 'editor'>(hasContent ? 'editor' : 'home');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [pps, setPps] = useState(60); // pixels per second
  const [nameDraft, setNameDraft] = useState(p.projectName);
  const [fullPreview, setFullPreview] = useState(false);
  const tlRef = useRef<HTMLDivElement | null>(null);
  const lastSet = useRef(-1);
  const [boxW, setBoxW] = useState(360);

  useLayoutEffect(() => {
    const el = tlRef.current;
    if (!el) return;
    const set = () => setBoxW(el.clientWidth || 360);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, [screen]);

  useEffect(() => setNameDraft(p.projectName), [p.projectName]);

  const pad = boxW / 2;
  const innerW = pad * 2 + (Math.max(totalDurationMs, 1000) * pps) / 1000;
  const px = (ms: number) => (ms * pps) / 1000;

  // keep the timeline scrolled so the playhead sits at the centre
  useEffect(() => {
    const el = tlRef.current;
    if (!el || screen !== 'editor') return;
    const target = Math.round(px(playheadMs));
    if (Math.abs(el.scrollLeft - target) > 1) {
      lastSet.current = target;
      el.scrollLeft = target;
    }
  }, [playheadMs, pps, screen, innerW]);

  const onTlScroll = () => {
    const el = tlRef.current;
    if (!el) return;
    if (Math.abs(el.scrollLeft - lastSet.current) <= 2) return; // our own scroll
    if (p.playing) return;
    const ms = Math.round(Math.min(totalDurationMs, Math.max(0, (el.scrollLeft / pps) * 1000)));
    p.onSeek(ms);
  };

  const selVideo = sel?.track === 'video' ? tl.videoClips.find((c) => c.id === sel.id) : undefined;
  const selVoice = sel?.track === 'voice' ? tl.voiceClips.find((c) => c.id === sel.id) : undefined;
  const selMusic = sel?.track === 'music' ? tl.musicClips.find((c) => c.id === sel.id) : undefined;
  const selSfx = sel?.track === 'sfx' ? tl.sfxClips.find((c) => c.id === sel.id) : undefined;
  const imgMap = useMemo(() => new Map(images.map((i) => [i.id, i])), [images]);
  const imgOf = (id: string) => imgMap.get(id);
  const half = (boxW / 2 / pps) * 1000 + 800;
  const vis = (a: number, b: number) => b >= playheadMs - half && a <= playheadMs + half;

  const pickTrack = (track: TrackKind, id: string) => {
    if (sel && sel.track === track && sel.id === id) p.onSelect(null);
    else p.onSelect({ track, id });
  };

  const ducking = style.ducking;

  /* ---------- HOME ---------- */
  if (screen === 'home') {
    return (
      <div className="relative mx-auto flex h-[100dvh] w-full max-w-[520px] flex-col overflow-y-auto bg-[#0b0d11] text-[#edf0f5]">
        <div className="px-5 pb-3 pt-6">
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#ffb224]">Documentary Studio</div>
          <h1 className="mt-1 text-2xl font-bold text-white">What are we making?</h1>
          <p className="mt-1 text-sm text-[#8d98a8]">
            Bring your SRT, voiceover and images. Scenes are placed on the exact subtitle times.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 px-5">
          <label className="flex cursor-pointer flex-col justify-between rounded-2xl bg-gradient-to-br from-[#ffb224] to-[#ff8a24] p-4 text-[#1a1200] active:opacity-90">
            <FolderArchive className="h-7 w-7" />
            <span className="mt-6 block">
              <span className="block text-base font-bold">Import ZIP</span>
              <span className="block text-[11px] opacity-80">SRT + voice + images in one file</span>
            </span>
            <input
              type="file"
              hidden
              accept=".zip,application/zip"
              onChange={(e) => {
                if (e.target.files?.length) {
                  p.onUploadZip(e.target.files);
                  setScreen('editor');
                }
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setScreen('editor');
              setSheet('media');
            }}
            className="flex flex-col justify-between rounded-2xl border border-[#2a313c] bg-[#151922] p-4 text-left active:bg-[#1c222c]"
          >
            <Plus className="h-7 w-7 text-[#ffb224]" />
            <span className="mt-6 block">
              <span className="block text-base font-bold text-white">New project</span>
              <span className="block text-[11px] text-[#8d98a8]">Add files one by one</span>
            </span>
          </button>
        </div>

        {hasContent && (
          <div className="px-5 pt-3">
            <button
              type="button"
              onClick={() => setScreen('editor')}
              className="flex w-full items-center justify-between rounded-2xl border border-[#2a313c] bg-[#151922] p-4 text-left"
            >
              <span>
                <span className="block text-[11px] uppercase tracking-wider text-[#8d98a8]">Continue editing</span>
                <span className="block text-base font-bold text-white">{p.projectName}</span>
                <span className="block text-xs text-[#8d98a8]">
                  {images.length} images · {fmt(totalDurationMs)}
                </span>
              </span>
              <Film className="h-6 w-6 text-[#ffb224]" />
            </button>
          </div>
        )}

        <div className="px-5 pb-2 pt-5 text-xs font-semibold uppercase tracking-wider text-[#8d98a8]">
          Saved projects
        </div>
        <div className="space-y-2 px-5 pb-6">
          {p.savedProjects.length === 0 && (
            <div className="rounded-xl border border-dashed border-[#2a313c] p-4 text-sm text-[#8d98a8]">
              Nothing saved yet. Projects save automatically on this device while you edit.
            </div>
          )}
          {p.savedProjects.map((r) => (
            <div key={r.id} className="flex items-center gap-3 rounded-xl border border-[#2a313c] bg-[#151922] p-3">
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  p.onOpenSavedProject(r.id);
                  setScreen('editor');
                }}
              >
                <span className="block truncate text-sm font-semibold text-white">{r.name}</span>
                <span className="block text-[11px] text-[#8d98a8]">
                  {r.images.length} images · edited {ago(r.updatedAt)}
                </span>
              </button>
              <button
                type="button"
                aria-label="Delete project"
                onClick={() => p.onDeleteSavedProject(r.id)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#222834] text-[#ff7a66]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={p.onOpenProjectManager}
            className="w-full rounded-xl border border-[#2a313c] py-3 text-sm font-medium text-[#c9d0db]"
          >
            Backups, import and export project file
          </button>
          <button type="button" onClick={p.onDesktop} className="w-full py-2 text-xs text-[#8d98a8]">
            Switch to desktop layout
          </button>
        </div>
      </div>
    );
  }

  /* ---------- EDITOR ---------- */
  const rowH = { video: 46, sub: 26, voice: 34, music: 30, sfx: 26 };
  const clipBase = 'absolute overflow-hidden rounded-[5px] border text-left';
  const ringStyle = (on: boolean): React.CSSProperties =>
    on ? { borderColor: AMBER, boxShadow: `0 0 0 2px ${AMBER}`, zIndex: 5 } : {};

  const hasSel = !!sel;
  const audioSel = selVoice || selMusic || selSfx;

  return (
    <div className="relative mx-auto flex h-[100dvh] w-full max-w-[520px] select-none flex-col overflow-hidden bg-[#0b0d11] text-[#edf0f5]">
      {/* top bar */}
      <div className="flex items-center gap-2 px-3 pb-2 pt-3">
        <button
          type="button"
          aria-label="Home"
          onClick={() => setScreen('home')}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1c222c]"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setSheet('projects')}
          className="min-w-0 flex-1 truncate text-left text-sm font-semibold text-white"
        >
          {p.projectName}
        </button>
        {p.exportResult && !p.exporting && (
          <button
            type="button"
            onClick={p.onSaveVideo}
            className="flex h-9 items-center gap-1 rounded-full border border-emerald-500/60 bg-emerald-500/15 px-3 text-xs font-bold text-emerald-300"
          >
            <Download className="h-3.5 w-3.5" /> Save
          </button>
        )}
        <button
          type="button"
          onClick={() => setSheet('export')}
          className="flex h-9 items-center gap-1 rounded-full bg-[#ffb224] px-4 text-xs font-bold text-[#1a1200]"
        >
          Export
        </button>
      </div>

      {/* preview */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black">
        <canvas
          ref={p.canvasRef}
          width={p.canvasW}
          height={p.canvasH}
          className="block max-h-full max-w-full object-contain"
          onClick={p.onTogglePlay}
        />
        {!hasContent && (
          <button
            type="button"
            onClick={() => setSheet('media')}
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[#8d98a8]"
          >
            <Plus className="h-8 w-8 text-[#ffb224]" />
            <span className="text-sm">Add media to start</span>
          </button>
        )}
        {(p.exporting || p.busy) && (
          <div className="absolute inset-x-0 top-0 bg-black/70 px-3 py-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate">{p.status.text}</span>
              {p.exporting && (
                <button type="button" onClick={p.onCancel} className="rounded-full bg-[#ff7a66] px-3 py-1 font-bold text-black">
                  Cancel
                </button>
              )}
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded bg-white/15">
              <div className="h-full bg-[#ffb224]" style={{ width: `${Math.round(p.progress * 100)}%` }} />
            </div>
          </div>
        )}
      </div>

      {/* transport */}
      <div className="flex items-center gap-1 border-t border-[#1c222c] bg-[#0b0d11] px-2 py-1.5">
        <span className="w-[104px] whitespace-nowrap font-mono text-[10px] text-[#c9d0db]">
          {fmt(playheadMs)} <span className="text-[#5d6775]">/ {fmt(totalDurationMs)}</span>
        </span>
        <div className="flex flex-1 items-center justify-center gap-1">
          <button type="button" aria-label="Undo" disabled={!p.canUndo} onClick={p.onUndo} className="flex h-9 w-9 items-center justify-center disabled:opacity-30">
            <Undo2 className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            aria-label={p.playing ? 'Pause' : 'Play'}
            onClick={p.onTogglePlay}
            disabled={!hasContent}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-black disabled:opacity-30"
          >
            {p.playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </button>
          <button type="button" aria-label="Redo" disabled={!p.canRedo} onClick={p.onRedo} className="flex h-9 w-9 items-center justify-center disabled:opacity-30">
            <Redo2 className="h-[18px] w-[18px]" />
          </button>
        </div>
        <div className="flex w-[84px] justify-end">
          <button type="button" aria-label="Zoom out timeline" onClick={() => setPps((v) => Math.max(8, Math.round(v / 1.5)))} className="flex h-9 w-9 items-center justify-center">
            <ZoomOut className="h-[18px] w-[18px]" />
          </button>
          <button type="button" aria-label="Zoom in timeline" onClick={() => setPps((v) => Math.min(480, Math.round(v * 1.5)))} className="flex h-9 w-9 items-center justify-center">
            <ZoomIn className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>

      {/* timeline */}
      <div className="relative h-[196px] shrink-0 border-t border-[#1c222c] bg-[#0f1218]">
        <div ref={tlRef} onScroll={onTlScroll} className="h-full overflow-x-auto overflow-y-auto" style={{ touchAction: 'pan-x pan-y' }}>
          <div className="relative" style={{ width: innerW, paddingTop: 6, paddingBottom: 6 }}>
            {/* ruler */}
            <div className="relative h-4">
              {Array.from({ length: Math.floor(totalDurationMs / 1000 / (pps >= 120 ? 1 : pps >= 40 ? 5 : 15)) + 1 }).map((_, i) => {
                const stepS = pps >= 120 ? 1 : pps >= 40 ? 5 : 15;
                const t = i * stepS;
                return (
                  <span key={i} className="absolute top-0 -translate-x-1/2 font-mono text-[9px] text-[#5d6775]" style={{ left: pad + px(t * 1000) }}>
                    {fmt(t * 1000).slice(0, 5)}
                  </span>
                );
              })}
            </div>

            {/* video */}
            <div className="relative mb-1.5" style={{ height: rowH.video }}>
              {tl.videoClips.filter((c) => vis(c.startMs, c.endMs)).map((c) => {
                const img = imgOf(c.imgId);
                const on = sel?.track === 'video' && sel.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => pickTrack('video', c.id)}
                    className={clipBase}
                    style={{
                      left: pad + px(c.startMs),
                      width: Math.max(4, px(c.endMs - c.startMs) - 1),
                      height: rowH.video,
                      backgroundColor: '#222834',
                      backgroundImage: img && img.thumb ? `url(${img.thumb})` : undefined,
                      backgroundSize: 'auto 100%',
                      backgroundRepeat: 'repeat-x',
                      ...ringStyle(on),
                    }}
                  >
                    {px(c.endMs - c.startMs) > 34 && (
                      <span className="absolute bottom-0 left-0 rounded-tr bg-black/60 px-1 font-mono text-[9px] text-white">
                        {((c.endMs - c.startMs) / 1000).toFixed(1)}s
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* subtitles */}
            <div className="relative mb-1.5" style={{ height: rowH.sub }}>
              {tl.cues.filter((c) => vis(c.startMs, c.endMs)).map((c) => {
                const on = sel?.track === 'subtitles' && sel.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => pickTrack('subtitles', c.id)}
                    className={`${clipBase} bg-[#2f3b57] px-1 text-[9px] leading-[24px] text-[#d6e2ff]`}
                    style={{
                      left: pad + px(c.startMs),
                      width: Math.max(4, px(c.endMs - c.startMs) - 1),
                      height: rowH.sub,
                      opacity: tl.mutes.subtitles ? 0.4 : 1,
                      ...ringStyle(on),
                    }}
                  >
                    <span className="block truncate">{c.text}</span>
                  </button>
                );
              })}
            </div>

            {/* voice */}
            <div className="relative mb-1.5" style={{ height: rowH.voice }}>
              {tl.voiceClips.map((c) => {
                const on = sel?.track === 'voice' && sel.id === c.id;
                const w = Math.max(4, px(c.endMs - c.startMs) - 1);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => pickTrack('voice', c.id)}
                    className={`${clipBase} bg-[#1f3a2f]`}
                    style={{ left: pad + px(c.startMs), width: w, height: rowH.voice, opacity: tl.mutes.voice ? 0.4 : 1, ...ringStyle(on) }}
                  >
                    {voiceAsset && voiceAsset.id === c.assetId && (
                      <Wave asset={voiceAsset} offsetMs={c.offsetMs} lenMs={c.endMs - c.startMs} w={w} h={rowH.voice} color="#58d6a0" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* music */}
            <div className="relative mb-1.5" style={{ height: rowH.music }}>
              {tl.musicClips.map((c) => {
                const on = sel?.track === 'music' && sel.id === c.id;
                const w = Math.max(4, px(c.endMs - c.startMs) - 1);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => pickTrack('music', c.id)}
                    className={`${clipBase} bg-[#3a2b52]`}
                    style={{ left: pad + px(c.startMs), width: w, height: rowH.music, opacity: tl.mutes.music ? 0.4 : 1, ...ringStyle(on) }}
                  >
                    {musicAsset && musicAsset.id === c.assetId && (
                      <Wave asset={musicAsset} offsetMs={c.offsetMs} lenMs={c.endMs - c.startMs} w={w} h={rowH.music} color="#b794f6" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* sfx */}
            <div className="relative" style={{ height: rowH.sfx }}>
              {tl.sfxClips.filter((c) => vis(c.startMs, c.endMs)).map((c) => {
                const on = sel?.track === 'sfx' && sel.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => pickTrack('sfx', c.id)}
                    className={`${clipBase} bg-[#5a3a1c] px-1 text-[9px] leading-[24px] text-[#ffd9a8]`}
                    style={{
                      left: pad + px(c.startMs),
                      width: Math.max(8, px(c.endMs - c.startMs) - 1),
                      height: rowH.sfx,
                      opacity: tl.mutes.sfx ? 0.4 : 1,
                      ...ringStyle(on),
                    }}
                  >
                    <span className="block truncate">{c.sfxName}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        {/* fixed centre playhead */}
        <div className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-[2px] -translate-x-1/2 bg-white shadow-[0_0_6px_rgba(0,0,0,0.8)]" />
        {/* track mute buttons */}
        <div className="absolute left-1 top-5 z-30 flex flex-col gap-[10px]" style={{ pointerEvents: 'none' }} />
      </div>

      {/* tool bar */}
      <div className="flex overflow-x-auto border-t border-[#1c222c] bg-[#0b0d11] px-1 pb-[max(6px,env(safe-area-inset-bottom))]">
        {hasSel ? (
          <>
            <Tool icon={<X className="h-5 w-5" />} label="Done" onClick={() => p.onSelect(null)} />
            {sel!.track !== 'subtitles' && <Tool icon={<Scissors className="h-5 w-5" />} label="Split" onClick={p.onSplit} />}
            <Tool icon={<CopyPlus className="h-5 w-5" />} label="Duplicate" onClick={p.onDuplicate} />
            <Tool icon={<Copy className="h-5 w-5" />} label="Copy" onClick={p.onCopy} />
            {selVideo && (
              <>
                <Tool icon={<Layers className="h-5 w-5" />} label="Transition" onClick={() => setSheet('transition')} />
                <Tool icon={<Camera className="h-5 w-5" />} label="Camera" onClick={() => setSheet('camera')} />
                <Tool icon={<Edit3 className="h-5 w-5" />} label="Timing" onClick={() => setSheet('timing')} />
                <label className="flex w-[62px] shrink-0 cursor-pointer flex-col items-center gap-1 py-1.5 text-[10px] font-medium text-[#c9d0db]">
                  <span className="flex h-6 w-6 items-center justify-center">
                    <Upload className="h-5 w-5" />
                  </span>
                  Replace
                  <input
                    type="file"
                    hidden
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f && selVideo) p.onReplaceImage(selVideo.imgId, f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </>
            )}
            {audioSel && <Tool icon={<Volume2 className="h-5 w-5" />} label="Volume" onClick={() => setSheet('audio')} />}
            {sel!.track === 'subtitles' && <Tool icon={<Captions className="h-5 w-5" />} label="Edit text" onClick={p.onOpenSubtitleEditor} />}
            <Tool icon={<Trash2 className="h-5 w-5" />} label="Delete" danger onClick={p.onDelete} />
          </>
        ) : (
          <>
            <Tool icon={<Plus className="h-5 w-5" />} label="Media" onClick={() => setSheet('media')} />
            <Tool icon={<Volume2 className="h-5 w-5" />} label="Audio" onClick={() => setSheet('audio')} />
            <Tool icon={<Captions className="h-5 w-5" />} label="Text" onClick={() => setSheet('text')} />
            <Tool icon={<Zap className="h-5 w-5" />} label="Sounds" onClick={p.onOpenSfxLibrary} />
            <Tool icon={<Sparkles className="h-5 w-5" />} label="Graphics" onClick={p.onOpenMotion} />
            <Tool icon={<Sliders className="h-5 w-5" />} label="Style" onClick={() => setSheet('style')} />
            <Tool icon={<FileText className="h-5 w-5" />} label="Match" onClick={() => setSheet('match')} />
            <Tool icon={<Scissors className="h-5 w-5" />} label="Split" onClick={p.onSplit} />
            <Tool icon={<Clipboard className="h-5 w-5" />} label="Paste" onClick={p.onPaste} />
            <Tool icon={<FolderOpen className="h-5 w-5" />} label="Projects" onClick={() => setSheet('projects')} />
          </>
        )}
      </div>

      {/* status line when nothing is running */}
      {!p.exporting && !p.busy && p.status.text && (
        <div className={`pointer-events-none absolute inset-x-0 top-[52px] z-30 mx-auto w-fit max-w-[92%] truncate rounded-full px-3 py-1 text-[11px] ${p.status.bad ? 'bg-[#4a1f18] text-[#ffb3a3]' : 'bg-black/60 text-[#c9d0db]'}`}>
          {p.status.text}
        </div>
      )}

      {p.previewJob && !p.upload.active && (
        <div className="pointer-events-none absolute inset-x-0 top-[88px] z-30 mx-auto w-fit rounded-full bg-black/70 px-3 py-1 text-[11px] text-[#c9d0db]">
          Preparing previews {p.previewJob.done} / {p.previewJob.total}. You can keep editing.
        </div>
      )}
      {p.upload.active && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#0b0d11]/95 px-8 text-center">
          <div className="relative flex h-32 w-32 items-center justify-center">
            <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
              <circle cx="50" cy="50" r="44" fill="none" stroke="#222834" strokeWidth="8" />
              <circle cx="50" cy="50" r="44" fill="none" stroke="#ffb224" strokeWidth="8" strokeLinecap="round" strokeDasharray={2 * Math.PI * 44} strokeDashoffset={2 * Math.PI * 44 * (1 - Math.min(100, p.upload.percent) / 100)} />
            </svg>
            <span className="text-2xl font-bold text-white">{Math.round(p.upload.percent)}%</span>
          </div>
          <div>
            <div className="text-lg font-bold text-white">{p.upload.message}</div>
            {p.upload.total ? (
              <div className="mt-1 font-mono text-xl text-[#ffb224]">
                {p.upload.done ?? 0} <span className="text-[#5d6775]">of</span> {p.upload.total}
              </div>
            ) : null}
            <div className="mx-auto mt-2 max-w-[260px] truncate text-xs text-[#8d98a8]">{p.upload.detail}</div>
          </div>
          <p className="max-w-[280px] text-[11px] text-[#8d98a8]">
            Keep this screen open. Locking the phone or leaving the app pauses loading. If you stop, everything read so far is kept.
          </p>
          <button type="button" onClick={p.onCancelUpload} className="rounded-full border border-[#2a313c] bg-[#1c222c] px-6 py-2.5 text-sm font-semibold text-white">
            Stop and keep what's loaded
          </button>
        </div>
      )}

      {/* ---------- sheets ---------- */}
      {sheet === 'media' && (
        <SheetFrame title="Media" onClose={() => setSheet(null)}>
          <div className="space-y-2">
            <PickFile label="Project ZIP" sub="SRT, voiceover and images together" accept=".zip,application/zip" icon={<FolderArchive className="h-5 w-5" />} onFiles={(f) => p.onUploadZip(f)} />
            <PickFile label="Images" sub={images.length ? `${images.length} loaded. Add more any time, order is 1, 2, 10` : 'Pick many. If your phone stops at 100, add in batches'} accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,image/jpeg,image/png,image/webp" multiple icon={<Film className="h-5 w-5" />} onFiles={p.onUploadImages} />
            <PickFile label="Subtitles (.srt)" sub={tl.cues.length ? `${tl.cues.length} lines loaded` : 'Sets exact image timing'} accept=".srt,text/plain" icon={<Captions className="h-5 w-5" />} onFiles={(f) => p.onUploadSrt(f[0])} />
            <PickFile label="Voiceover" sub={voiceAsset ? voiceAsset.name : 'Master clock for the video'} accept="audio/*,video/mp4" icon={<Mic className="h-5 w-5" />} onFiles={(f) => p.onUploadVoice(f[0])} />
            <PickFile label="Music" sub={musicAsset ? musicAsset.name : 'Optional, ducks under the voice'} accept="audio/*" icon={<Music className="h-5 w-5" />} onFiles={(f) => p.onUploadMusic(f[0])} />
            <PickFile label="Sound effects" sub="Your own files (wav, mp3)" accept="audio/*" multiple icon={<Zap className="h-5 w-5" />} onFiles={p.onUploadSfx} />
          </div>

          <Label>Free music (made inside the app)</Label>
          <div className="flex flex-wrap gap-2">
            {BUILT_IN_MUSIC_NAMES.map((n) => (
              <Chip key={n} on={musicAsset?.name === `${n}.wav`} onClick={() => p.onAddBuiltInMusic(n)}>
                {n}
              </Chip>
            ))}
          </div>

          {(voiceAsset || musicAsset || tl.cues.length > 0) && (
            <>
              <Label>Remove</Label>
              <div className="flex flex-wrap gap-2">
                {voiceAsset && <Chip onClick={p.onDeleteVoice}>Voiceover ✕</Chip>}
                {musicAsset && <Chip onClick={p.onDeleteMusic}>Music ✕</Chip>}
                {tl.cues.length > 0 && <Chip onClick={p.onDeleteSrt}>Subtitles ✕</Chip>}
              </div>
            </>
          )}

          {images.length > 0 && (
            <>
              <Label>Images ({images.length})</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {images.slice(0, 160).map((im) => (
                  <div key={im.id} className="relative aspect-square overflow-hidden rounded-md bg-[#222834]">
                    <img src={im.thumb || undefined} alt={im.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1 text-[8px] text-white">{im.name}</span>
                    <button type="button" aria-label="Remove image" onClick={() => p.onDeleteImage(im.id)} className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70">
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
              {images.length > 160 && (
                <div className="mt-2 text-[11px] text-[#8d98a8]">Showing the first 160 of {images.length}. All of them are in the timeline.</div>
              )}
            </>
          )}
          {p.reportNode && <div className="mt-4">{p.reportNode}</div>}
        </SheetFrame>
      )}

      {sheet === 'match' && (
        <SheetFrame title="Match & rename" onClose={() => setSheet(null)}>
          {p.matchNode}
        </SheetFrame>
      )}

      {sheet === 'transition' && selVideo && (
        <SheetFrame title="Transition" onClose={() => setSheet(null)}>
          <Label>Into this scene</Label>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(TRANSITIONS) as TransitionId[]).map((t) => (
              <Chip key={t} on={selVideo.in === t} onClick={() => p.onUpdateVideoClip(selVideo.id, { in: t, manualIn: true })}>
                {TRANSITIONS[t]}
              </Chip>
            ))}
          </div>
          <Label>Out of this scene</Label>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(TRANSITIONS) as TransitionId[]).map((t) => (
              <Chip key={t} on={selVideo.out === t} onClick={() => p.onUpdateVideoClip(selVideo.id, { out: t, manualOut: true })}>
                {TRANSITIONS[t]}
              </Chip>
            ))}
          </div>
          <Label>All scenes</Label>
          <div className="flex gap-2">
            <Chip onClick={() => { p.onUpdateStyle('allIn', selVideo.in); }}>Use this "in" everywhere</Chip>
            <Chip onClick={() => { p.onUpdateStyle('allOut', selVideo.out); }}>Use this "out" everywhere</Chip>
          </div>
          <p className="mt-2 text-[11px] text-[#8d98a8]">"Everywhere" resets scenes you edited by hand to the default.</p>
        </SheetFrame>
      )}

      {sheet === 'camera' && selVideo && (
        <SheetFrame title="Camera movement" onClose={() => setSheet(null)}>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(CAMERA_MOTION_LABELS) as ZoomMotion[])
              .filter((m) => m !== 'alt')
              .map((m) => (
                <Chip key={m} on={selVideo.cameraMode === m} onClick={() => p.onUpdateVideoClip(selVideo.id, { cameraMode: m, manualCamera: true })}>
                  {CAMERA_MOTION_LABELS[m]}
                </Chip>
              ))}
          </div>
          <Label>All scenes</Label>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(CAMERA_MOTION_LABELS) as ZoomMotion[]).map((m) => (
              <Chip key={m} on={style.motion === m} onClick={() => p.onUpdateStyle('motion', m)}>
                {CAMERA_MOTION_LABELS[m]}
              </Chip>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-[#8d98a8]">Default is "alternate": image 1 zooms in, image 2 zooms out, repeat.</p>
        </SheetFrame>
      )}

      {sheet === 'timing' && selVideo && (
        <SheetFrame title="Scene timing" onClose={() => setSheet(null)}>
          <div className="rounded-xl bg-[#1c222c] p-3 font-mono text-sm">
            {fmt(selVideo.startMs)} → {fmt(selVideo.endMs)} · {((selVideo.endMs - selVideo.startMs) / 1000).toFixed(3)} s
          </div>
          <Label>Start</Label>
          <Nudge
            onNudge={(d) => {
              const v = Math.min(selVideo.endMs - 100, Math.max(0, selVideo.startMs + d));
              p.onUpdateVideoClip(selVideo.id, { startMs: v, manualTiming: true });
            }}
          />
          <Label>End</Label>
          <Nudge
            onNudge={(d) => {
              const v = Math.max(selVideo.startMs + 100, selVideo.endMs + d);
              p.onUpdateVideoClip(selVideo.id, { endMs: v, manualTiming: true });
            }}
          />
          <p className="mt-3 text-[11px] text-[#8d98a8]">Times are whole milliseconds. Move the playhead and use Split to cut a scene in two.</p>
        </SheetFrame>
      )}

      {sheet === 'audio' && (
        <SheetFrame title="Audio" onClose={() => setSheet(null)}>
          {audioSel && (
            <>
              <div className="text-xs text-[#8d98a8]">
                Selected: <span className="text-white">{selVoice?.name || selMusic?.name || selSfx?.sfxName}</span>
              </div>
              <Slider
                label="Volume"
                value={Math.round(((selVoice || selMusic)?.volume ?? selSfx?.volume ?? 1) * 100)}
                min={0}
                max={180}
                step={1}
                show={(v) => v + '%'}
                onChange={(v) => {
                  if (selVoice) p.onUpdateAudioClip('voice', selVoice.id, { volume: v / 100 });
                  else if (selMusic) p.onUpdateAudioClip('music', selMusic.id, { volume: v / 100 });
                  else if (selSfx) p.onUpdateSfxClip(selSfx.id, { volume: v / 100 });
                }}
              />
              <Slider
                label="Fade in"
                value={Math.round(((selVoice || selMusic)?.fadeInMs ?? selSfx?.fadeInMs ?? 0))}
                min={0}
                max={5000}
                step={50}
                show={(v) => (v / 1000).toFixed(2) + ' s'}
                onChange={(v) => {
                  if (selVoice) p.onUpdateAudioClip('voice', selVoice.id, { fadeInMs: v });
                  else if (selMusic) p.onUpdateAudioClip('music', selMusic.id, { fadeInMs: v });
                  else if (selSfx) p.onUpdateSfxClip(selSfx.id, { fadeInMs: v });
                }}
              />
              <Slider
                label="Fade out"
                value={Math.round(((selVoice || selMusic)?.fadeOutMs ?? selSfx?.fadeOutMs ?? 0))}
                min={0}
                max={5000}
                step={50}
                show={(v) => (v / 1000).toFixed(2) + ' s'}
                onChange={(v) => {
                  if (selVoice) p.onUpdateAudioClip('voice', selVoice.id, { fadeOutMs: v });
                  else if (selMusic) p.onUpdateAudioClip('music', selMusic.id, { fadeOutMs: v });
                  else if (selSfx) p.onUpdateSfxClip(selSfx.id, { fadeOutMs: v });
                }}
              />
              <div className="my-4 h-px bg-[#2a313c]" />
            </>
          )}

          <Label>Tracks</Label>
          <div className="grid grid-cols-3 gap-2">
            {([
              ['voice', 'Voice'],
              ['music', 'Music'],
              ['sfx', 'Effects'],
            ] as const).map(([k, name]) => (
              <button
                key={k}
                type="button"
                onClick={() => p.onToggleMute(k)}
                className={`flex flex-col items-center gap-1 rounded-xl border py-3 text-xs ${tl.mutes[k] ? 'border-[#ff7a66]/50 bg-[#2a1814] text-[#ff9a88]' : 'border-[#2a313c] bg-[#1c222c] text-white'}`}
              >
                {tl.mutes[k] ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                {name} {tl.mutes[k] ? 'muted' : 'on'}
              </button>
            ))}
          </div>

          <Slider label="Image-change click volume" value={Math.round(style.vol * 100)} min={0} max={100} step={1} show={(v) => v + '%'} onChange={(v) => p.onUpdateStyle('vol', v / 100)} />

          {ducking && (
            <>
              <Label>Music ducking</Label>
              <div className="flex gap-2">
                <Chip on={ducking.enabled} onClick={() => p.onUpdateStyle('ducking', { ...ducking, enabled: !ducking.enabled })}>
                  {ducking.enabled ? 'On' : 'Off'}
                </Chip>
              </div>
              <Slider label="Music during narration" value={Math.round(ducking.duringNarration * 100)} min={5} max={40} step={1} show={(v) => v + '%'} onChange={(v) => p.onUpdateStyle('ducking', { ...ducking, duringNarration: v / 100 })} />
              <Slider label="Music in pauses" value={Math.round(ducking.inPauses * 100)} min={15} max={80} step={1} show={(v) => v + '%'} onChange={(v) => p.onUpdateStyle('ducking', { ...ducking, inPauses: v / 100 })} />
            </>
          )}
          <button type="button" onClick={p.onOpenSfxLibrary} className="mt-4 w-full rounded-xl border border-[#2a313c] bg-[#1c222c] py-3 text-sm font-semibold">
            Open sound library
          </button>
        </SheetFrame>
      )}

      {sheet === 'text' && (
        <SheetFrame title="Subtitles" onClose={() => setSheet(null)}>
          <div className="flex gap-2">
            <Chip on={style.showSubs} onClick={() => p.onUpdateStyle('showSubs', !style.showSubs)}>
              {style.showSubs ? 'Shown in video' : 'Hidden'}
            </Chip>
            <Chip on={!tl.mutes.subtitles} onClick={() => p.onToggleMute('subtitles')}>
              Track {tl.mutes.subtitles ? 'off' : 'on'}
            </Chip>
          </div>
          <p className="mt-3 text-xs text-[#8d98a8]">{tl.cues.length} subtitle lines.</p>
          <button type="button" onClick={p.onOpenSubtitleEditor} className="mt-3 w-full rounded-xl bg-[#ffb224] py-3 text-sm font-bold text-[#1a1200]">
            Edit text, timing and look
          </button>
        </SheetFrame>
      )}

      {sheet === 'style' && (
        <SheetFrame title="Style & format" onClose={() => setSheet(null)}>
          <Label>Video shape</Label>
          <div className="flex flex-wrap gap-2">
            {p.shapes.map((s) => (
              <Chip key={s.value} on={style.shape === s.value} onClick={() => p.onUpdateStyle('shape', s.value)}>
                {s.label}
              </Chip>
            ))}
          </div>
          <Label>Frame rate</Label>
          <div className="flex gap-2">
            {([24, 25, 30, 60] as ExportFps[]).map((f) => (
              <Chip key={f} on={style.fps === f} onClick={() => p.onUpdateStyle('fps', f)}>
                {f} fps
              </Chip>
            ))}
          </div>
          <Label>Image timing</Label>
          <div className="flex gap-2">
            <Chip on={style.mode === 'line'} onClick={() => p.onUpdateStyle('mode', 'line')}>One image per subtitle</Chip>
            <Chip on={style.mode === 'spread'} onClick={() => p.onUpdateStyle('mode', 'spread')}>Spread over time</Chip>
          </div>
          <Label>Fill to end</Label>
          <div className="flex gap-2">
            <Chip on={style.fill} onClick={() => p.onUpdateStyle('fill', !style.fill)}>
              {style.fill ? 'Last image stays until audio ends' : 'Off'}
            </Chip>
          </div>
          <Label>Camera for all scenes</Label>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(CAMERA_MOTION_LABELS) as ZoomMotion[]).map((m) => (
              <Chip key={m} on={style.motion === m} onClick={() => p.onUpdateStyle('motion', m)}>
                {CAMERA_MOTION_LABELS[m]}
              </Chip>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-[#8d98a8]">Changing a general style keeps scenes you edited by hand.</p>
        </SheetFrame>
      )}

      {sheet === 'export' && (
        <SheetFrame title="Export video" onClose={() => setSheet(null)}>
          <div className="rounded-xl bg-[#1c222c] p-3 text-sm">
            <div className="flex justify-between"><span className="text-[#8d98a8]">Size</span><span>{p.shapes.find((s) => s.value === style.shape)?.label || style.shape}</span></div>
            <div className="mt-1 flex justify-between"><span className="text-[#8d98a8]">Frame rate</span><span>{style.fps} fps</span></div>
            <div className="mt-1 flex justify-between"><span className="text-[#8d98a8]">Length</span><span>{fmt(totalDurationMs)}</span></div>
            <div className="mt-1 flex justify-between"><span className="text-[#8d98a8]">Format</span><span>MP4 · H.264 + AAC</span></div>
          </div>
          <Label>Resolution</Label>
          <div className="flex flex-wrap gap-2">
            {p.shapes.map((s) => (
              <Chip key={s.value} on={style.shape === s.value} onClick={() => p.onUpdateStyle('shape', s.value)}>
                {s.label}
              </Chip>
            ))}
          </div>
          <Label>Frame rate</Label>
          <div className="flex gap-2">
            {([24, 25, 30, 60] as ExportFps[]).map((f) => (
              <Chip key={f} on={style.fps === f} onClick={() => p.onUpdateStyle('fps', f)}>
                {f}
              </Chip>
            ))}
          </div>

          {p.exporting ? (
            <div className="mt-5">
              <div className="h-2 overflow-hidden rounded bg-white/10">
                <div className="h-full bg-[#ffb224]" style={{ width: `${Math.round(p.progress * 100)}%` }} />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-[#c9d0db]">
                <span className="min-w-0 truncate">{p.status.text}</span>
                <button type="button" onClick={p.onCancel} className="ml-2 rounded-full bg-[#ff7a66] px-3 py-1 font-bold text-black">Cancel</button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={!hasContent || p.busy}
              onClick={() => { p.onStartExport(); }}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#ffb224] py-3.5 text-sm font-bold text-[#1a1200] disabled:opacity-40"
            >
              <Film className="h-4 w-4" /> Create video
            </button>
          )}

          {p.exportResult && !p.exporting && (
            <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" /> Video ready
              </div>
              <div className="mt-1 break-all text-xs text-[#c9d0db]">
                {p.exportResult.name} · {mb(p.exportResult.blob.size)} · {p.exportResult.width}×{p.exportResult.height} · {p.exportResult.fps} fps
              </div>
              <div className="mt-1 text-[11px] text-[#8d98a8]">
                Video length {p.exportResult.expectedVideoMs} ms vs voice {p.exportResult.masterClockMs} ms (frame rounding {p.exportResult.frameRoundingDiffMs >= 0 ? '+' : ''}{p.exportResult.frameRoundingDiffMs} ms).
                {p.exportResult.inspection ? ` File check: sync ${p.exportResult.inspection.syncStatus}.` : ''}
                {p.exportResult.audioClipping ? ' Warning: audio clips.' : ''}
              </div>
              <button type="button" onClick={p.onSaveVideo} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-bold text-black">
                <Download className="h-4 w-4" /> Save to device
              </button>
            </div>
          )}

          <div className="mt-6 rounded-2xl border border-[#2a313c] bg-[#10141b] p-3">
            <div className="text-sm font-bold text-white">Render on server</div>
            <p className="mt-1 text-[11px] text-[#8d98a8]">
              Uploads your project to your render server. You can close the app and come back to download. Same animations as the app.
            </p>
            {(p.cloud.phase === 'idle' || p.cloud.phase === 'failed' || p.cloud.phase === 'cancelled') && (
              <>
                <input
                  value={p.cloudCfg.url}
                  onChange={(e) => p.onCloudCfg({ ...p.cloudCfg, url: e.target.value })}
                  placeholder="https://your-render-server.example.com"
                  autoCapitalize="off"
                  autoCorrect="off"
                  className="mt-3 w-full rounded-xl border border-[#2a313c] bg-[#1c222c] px-3 py-2.5 text-sm text-white outline-none focus:border-[#ffb224]"
                />
                <input
                  value={p.cloudCfg.token}
                  onChange={(e) => p.onCloudCfg({ ...p.cloudCfg, token: e.target.value })}
                  placeholder="Server password (token), if you set one"
                  autoCapitalize="off"
                  autoCorrect="off"
                  className="mt-2 w-full rounded-xl border border-[#2a313c] bg-[#1c222c] px-3 py-2.5 text-sm text-white outline-none focus:border-[#ffb224]"
                />
                <div className="mt-2 flex items-center gap-2">
                  <button type="button" onClick={p.onCloudTest} className="rounded-full border border-[#2a313c] bg-[#1c222c] px-4 py-2 text-xs font-semibold text-white">
                    Test connection
                  </button>
                  <span className="min-w-0 flex-1 text-[11px] text-[#8d98a8]">{p.cloudTestMsg}</span>
                </div>
                <button
                  type="button"
                  disabled={!hasContent}
                  onClick={p.onCloudRender}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-[#ffb224] py-3 text-sm font-bold text-[#ffb224] disabled:opacity-40"
                >
                  <Upload className="h-4 w-4" /> Send to server and render
                </button>
                {p.cloud.message && (p.cloud.phase === 'failed' || p.cloud.phase === 'cancelled') && (
                  <div className="mt-2 text-xs text-[#ff9a88]">{p.cloud.message}</div>
                )}
              </>
            )}
            {(p.cloud.phase === 'uploading' || p.cloud.phase === 'queued' || p.cloud.phase === 'rendering') && (
              <div className="mt-3">
                <div className="h-2 overflow-hidden rounded bg-white/10">
                  <div className="h-full bg-[#ffb224]" style={{ width: `${Math.round(p.cloud.progress * 100)}%` }} />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-[#c9d0db]">
                  <span className="min-w-0 truncate">
                    {p.cloud.phase === 'uploading' ? 'Uploading: ' : p.cloud.phase === 'rendering' ? 'Rendering: ' : ''}
                    {p.cloud.message}
                  </span>
                  <span className="ml-2 font-mono text-[#ffb224]">{Math.round(p.cloud.progress * 100)}%</span>
                </div>
                <p className="mt-2 text-[11px] text-[#8d98a8]">
                  {p.cloud.phase === 'uploading'
                    ? 'Keep this screen open until the upload finishes.'
                    : 'The server is working. You can close the app and open it later.'}
                </p>
                <button type="button" onClick={p.onCloudCancel} className="mt-3 rounded-full bg-[#ff7a66] px-4 py-2 text-xs font-bold text-black">
                  Cancel
                </button>
              </div>
            )}
            {p.cloud.phase === 'done' && (
              <div className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" /> Server video ready{p.cloud.size ? ` (${mb(p.cloud.size)})` : ''}
                </div>
                <button type="button" onClick={p.onCloudDownload} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-bold text-black">
                  <Download className="h-4 w-4" /> Download
                </button>
                <button type="button" onClick={p.onCloudForget} className="mt-2 w-full py-1 text-xs text-[#8d98a8]">
                  Clear
                </button>
              </div>
            )}
          </div>
        </SheetFrame>
      )}

      {sheet === 'projects' && (
        <SheetFrame title="Project" onClose={() => setSheet(null)}>
          <Label>Name</Label>
          <div className="flex gap-2">
            <input
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-[#2a313c] bg-[#1c222c] px-3 py-2.5 text-sm text-white outline-none focus:border-[#ffb224]"
            />
            <button
              type="button"
              onClick={() => nameDraft.trim() && p.onRenameProject(nameDraft.trim())}
              className="rounded-xl bg-[#ffb224] px-4 text-sm font-bold text-[#1a1200]"
            >
              Rename
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={p.onManualSaveProject} className="flex items-center justify-center gap-2 rounded-xl border border-[#2a313c] bg-[#1c222c] py-3 text-sm font-semibold">
              <Save className="h-4 w-4" /> Save now
            </button>
            <button type="button" onClick={p.onOpenProjectManager} className="flex items-center justify-center gap-2 rounded-xl border border-[#2a313c] bg-[#1c222c] py-3 text-sm font-semibold">
              <FolderArchive className="h-4 w-4" /> Backups & file
            </button>
          </div>
          <Label>Saved on this device</Label>
          <div className="space-y-2">
            {p.savedProjects.map((r) => (
              <div key={r.id} className="flex items-center gap-2 rounded-xl bg-[#1c222c] p-2.5">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { p.onOpenSavedProject(r.id); setSheet(null); }}>
                  <span className="block truncate text-sm font-semibold">{r.name}</span>
                  <span className="block text-[11px] text-[#8d98a8]">edited {ago(r.updatedAt)}</span>
                </button>
                <button type="button" aria-label="Delete" onClick={() => p.onDeleteSavedProject(r.id)} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#222834] text-[#ff7a66]">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            {p.savedProjects.length === 0 && <div className="text-xs text-[#8d98a8]">Nothing saved yet.</div>}
          </div>
          <button type="button" onClick={p.onDesktop} className="mt-4 w-full py-2 text-xs text-[#8d98a8]">
            Switch to desktop layout
          </button>
        </SheetFrame>
      )}
    </div>
  );
}

function Nudge({ onNudge }: { onNudge: (deltaMs: number) => void }) {
  const steps = [-1000, -100, -10, 10, 100, 1000];
  return (
    <div className="grid grid-cols-6 gap-1.5">
      {steps.map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => onNudge(d)}
          className="rounded-lg border border-[#2a313c] bg-[#1c222c] py-2.5 font-mono text-[11px] text-white active:bg-[#2a2314]"
        >
          {d > 0 ? '+' : '−'}
          {Math.abs(d) >= 1000 ? Math.abs(d) / 1000 + 's' : Math.abs(d)}
        </button>
      ))}
    </div>
  );
}

void LayersIcon;
