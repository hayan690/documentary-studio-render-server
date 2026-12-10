import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Captions,
  CheckCircle2,
  Layers,
  Music,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  AudioClip,
  AudioDuckingSettings,
  AudioHeadroomReport,
  CameraKeyframe,
  ClipCameraMode,
  Cue,
  ExportFps,
  ImageAdjustments,
  ImageAsset,
  MotionAnimKind,
  MotionBackgroundKind,
  MotionCameraMove,
  MotionGraphicClip,
  ProjectStyle,
  SfxClip,
  SfxMetadata,
  StickmanExpression,
  StickmanPose,
  StickmanPropType,
  TimelineSelection,
  TimelineSnapshot,
  TimingMode,
  TransitionChoice,
  TransitionId,
  VideoClip,
  VolumeKeyframe,
  ZoomMotion,
} from '../types/studio';
import type { ExportCapabilities } from '../lib/exporter';
import { DEFAULT_DUCKING } from '../lib/audio';
import {
  MOTION_BG_LABELS,
  MOTION_CAMERA_LABELS,
  MOTION_KIND_LABELS,
  STICKMAN_EXPRESSION_LABELS,
  STICKMAN_POSE_LABELS,
  STICKMAN_PROP_LABELS,
} from '../lib/motionGraphics';
import {
  buildPresetKeyframes,
  CAMERA_MOTION_LABELS,
  DEFAULT_IMAGE_ADJUSTMENTS,
  hasCustomImageAdjustments,
  nextClipId,
  TRANSITIONS,
} from '../lib/renderer';
import { formatSecDisplay } from '../lib/srt';

export interface AiCameraState {
  running: boolean;
  done: number;
  total: number;
  message: string;
  isError: boolean;
}

export interface AiSfxState {
  running: boolean;
  done: number;
  total: number;
  message: string;
  isError: boolean;
}

interface PropertiesPanelProps {
  selection: TimelineSelection | null;
  snapshot: TimelineSnapshot;
  images: ImageAsset[];
  sfxNames: string[];
  sfxMetadata: Record<string, SfxMetadata>;
  headroomReport: AudioHeadroomReport;
  style: ProjectStyle;
  playheadMs: number;
  exportCaps: ExportCapabilities | null;
  availableShapes: Array<{ value: string; label: string }>;
  disabled: boolean;
  onUpdateStyle: <K extends keyof ProjectStyle>(key: K, value: ProjectStyle[K]) => void;
  onUpdateVideoClip: (id: string, patch: Partial<VideoClip>) => void;
  onReplaceClipImage: (imgId: string, file: File) => void;
  onUpdateAudioClip: (track: 'voice' | 'music', id: string, patch: Partial<AudioClip>) => void;
  onUpdateSfxClip: (id: string, patch: Partial<SfxClip>) => void;
  onUpdateSubtitleCue: (id: string, patch: Partial<Cue>) => void;
  onUpdateMotionClip: (id: string, patch: Partial<MotionGraphicClip>) => void;
  onResetTimingToSrt: () => void;
  onFixAudioClipping: () => void;
  onOpenSfxLibrary: () => void;
  onOpenSubtitleEditor: () => void;
  onOpenMotionModal: () => void;
}

const FPS_OPTIONS: ExportFps[] = [24, 25, 30, 60];
const TRANSITION_ENTRIES = Object.entries(TRANSITIONS) as Array<[TransitionId, string]>;
const GLOBAL_TRANSITION_ENTRIES = [...TRANSITION_ENTRIES, ['mix', 'Mix (different each time)']];
const CAMERA_PRESET_ENTRIES = Object.entries(CAMERA_MOTION_LABELS) as Array<[ZoomMotion, string]>;
const MOTION_ANIM_OPTIONS: Array<[MotionAnimKind, string]> = [
  ['fade', 'Fade'],
  ['pop', 'Pop scale'],
  ['slideUp', 'Slide up'],
  ['draw', 'Draw / Reveal'],
  ['none', 'Instant'],
];
const STICKMAN_POSE_ENTRIES = Object.entries(STICKMAN_POSE_LABELS) as Array<[StickmanPose, string]>;
const STICKMAN_EXPR_ENTRIES = Object.entries(STICKMAN_EXPRESSION_LABELS) as Array<
  [StickmanExpression, string]
>;
const STICKMAN_PROP_ENTRIES = Object.entries(STICKMAN_PROP_LABELS) as Array<
  [StickmanPropType, string]
>;
const MOTION_BG_ENTRIES = Object.entries(MOTION_BG_LABELS) as Array<[MotionBackgroundKind, string]>;
const MOTION_CAM_ENTRIES = Object.entries(MOTION_CAMERA_LABELS) as Array<
  [MotionCameraMove, string]
>;

function MsInput({
  label,
  valueMs,
  disabled,
  onCommitMs,
}: {
  label: string;
  valueMs: number;
  disabled: boolean;
  onCommitMs: (nextMs: number) => void;
}) {
  const [draft, setDraft] = useState(() => formatSecDisplay(valueMs));
  useEffect(() => setDraft(formatSecDisplay(valueMs)), [valueMs]);

  const commit = () => {
    const n = Number(draft);
    if (Number.isFinite(n) && n >= 0) {
      onCommitMs(Math.round(n * 1000));
    } else {
      setDraft(formatSecDisplay(valueMs));
    }
  };

  return (
    <label className="block text-[11px] font-medium text-[#8d98a8]">
      {label} ({valueMs} ms)
      <input
        type="number"
        step="0.01"
        min={0}
        disabled={disabled}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit();
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5] font-mono-tabular"
      />
    </label>
  );
}

function SliderRow({
  label,
  valueLabel,
  min,
  max,
  step,
  value,
  disabled,
  onChange,
}: {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  disabled: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block text-[11px] font-medium text-[#8d98a8]">
      <span className="flex items-center justify-between">
        <span>{label}</span>
        <span className="font-mono-tabular text-[#edf0f5]">{valueLabel}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 block w-full accent-[#ffb224]"
      />
    </label>
  );
}

export function PropertiesPanel({
  selection,
  snapshot,
  images,
  sfxNames,
  sfxMetadata,
  headroomReport,
  style,
  playheadMs,
  exportCaps,
  availableShapes,
  disabled,
  onUpdateStyle,
  onUpdateVideoClip,
  onReplaceClipImage,
  onUpdateAudioClip,
  onUpdateSfxClip,
  onUpdateSubtitleCue,
  onUpdateMotionClip,
  onResetTimingToSrt,
  onFixAudioClipping,
  onOpenSfxLibrary,
  onOpenSubtitleEditor,
  onOpenMotionModal,
}: PropertiesPanelProps) {
  const [tab, setTab] = useState<'selection' | 'style'>('style');
  const [videoSubTab, setVideoSubTab] = useState<'timing' | 'camera' | 'image'>('timing');
  const [activeKfIndex, setActiveKfIndex] = useState<number>(0);

  useEffect(() => {
    if (selection) setTab('selection');
  }, [selection]);

  const selectedVideoIdx =
    selection?.track === 'video'
      ? snapshot.videoClips.findIndex((c) => c.id === selection.id)
      : -1;
  const selectedVideo =
    selectedVideoIdx >= 0 ? snapshot.videoClips[selectedVideoIdx] : undefined;
  const selectedVoice =
    selection?.track === 'voice'
      ? snapshot.voiceClips.find((c) => c.id === selection.id)
      : undefined;
  const selectedMusic =
    selection?.track === 'music'
      ? snapshot.musicClips.find((c) => c.id === selection.id)
      : undefined;
  const selectedSfx =
    selection?.track === 'sfx' ? snapshot.sfxClips.find((c) => c.id === selection.id) : undefined;
  const selectedCue =
    selection?.track === 'subtitles'
      ? snapshot.cues.find((c) => c.id === selection.id)
      : undefined;
  const selectedGfx =
    selection?.track === 'graphics'
      ? (snapshot.motionClips || []).find((c) => c.id === selection.id)
      : undefined;

  const videoImg = selectedVideo ? images.find((m) => m.id === selectedVideo.imgId) : undefined;
  const adj: ImageAdjustments = selectedVideo?.adjustments || DEFAULT_IMAGE_ADJUSTMENTS;
  const hasAdj = hasCustomImageAdjustments(selectedVideo?.adjustments);

  const effectiveKeyframes: CameraKeyframe[] = selectedVideo
    ? selectedVideo.cameraKeyframes && selectedVideo.cameraKeyframes.length >= 2
      ? selectedVideo.cameraKeyframes
      : buildPresetKeyframes(
          selectedVideo.cameraMode && selectedVideo.cameraMode !== 'custom'
            ? selectedVideo.cameraMode
            : style.motion,
          Math.max(0, selectedVideoIdx)
        )
    : [];
  const safeKfIdx = Math.min(activeKfIndex, Math.max(0, effectiveKeyframes.length - 1));
  const currentKf = effectiveKeyframes[safeKfIdx];

  const updateVideoAdj = (patch: Partial<ImageAdjustments>) => {
    if (!selectedVideo) return;
    onUpdateVideoClip(selectedVideo.id, {
      adjustments: { ...adj, ...patch },
    });
  };

  const updateKeyframeAt = (idx: number, patch: Partial<CameraKeyframe>) => {
    if (!selectedVideo) return;
    const base = effectiveKeyframes.map((k, i) => (i === idx ? { ...k, ...patch } : { ...k }));
    base.sort((a, b) => a.t - b.t);
    onUpdateVideoClip(selectedVideo.id, {
      cameraMode: 'custom',
      cameraKeyframes: base,
      manualCamera: true,
    });
  };

  const addKeyframeAtPlayhead = () => {
    if (!selectedVideo) return;
    const span = Math.max(1, selectedVideo.endMs - selectedVideo.startMs);
    const rawT = (playheadMs - selectedVideo.startMs) / span;
    const t = Math.max(0.05, Math.min(0.95, Math.round(rawT * 100) / 100));
    const seed = currentKf || effectiveKeyframes[0];
    const nextKf: CameraKeyframe = {
      id: nextClipId('kf'),
      t,
      zoom: seed?.zoom ?? 1.12,
      x: seed?.x ?? 0.5,
      y: seed?.y ?? 0.5,
    };
    const nextList = [...effectiveKeyframes.map((k) => ({ ...k })), nextKf].sort((a, b) => a.t - b.t);
    const newIndex = nextList.findIndex((k) => k.id === nextKf.id);
    setActiveKfIndex(Math.max(0, newIndex));
    onUpdateVideoClip(selectedVideo.id, {
      cameraMode: 'custom',
      cameraKeyframes: nextList,
      manualCamera: true,
    });
  };

  return (
    <section className="rounded-[10px] border border-[#2a313c] bg-[#161a21] p-3.5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wider text-[#8d98a8] uppercase">
          Properties
        </h2>
        <div className="inline-flex rounded-[6px] bg-[#0d0f13] p-0.5">
          <button
            type="button"
            onClick={() => setTab('selection')}
            className={`rounded-[5px] px-2 py-1 text-[11px] font-medium ${
              tab === 'selection'
                ? 'bg-[#1f252e] text-[#edf0f5]'
                : 'text-[#8d98a8] hover:text-[#edf0f5]'
            }`}
          >
            Clip
          </button>
          <button
            type="button"
            onClick={() => setTab('style')}
            className={`rounded-[5px] px-2 py-1 text-[11px] font-medium ${
              tab === 'style'
                ? 'bg-[#1f252e] text-[#edf0f5]'
                : 'text-[#8d98a8] hover:text-[#edf0f5]'
            }`}
          >
            Style & Export
          </button>
        </div>
      </div>

      {tab === 'selection' ? (
        <div className="space-y-3">
          {!selection && (
            <p className="text-xs text-[#8d98a8]">
              Select any clip on the timeline to edit timing, camera keyframes, non-destructive image
              color/crop, audio volume, or subtitles.
            </p>
          )}

          {selectedVideo && (
            <>
              <div className="flex items-center gap-2.5 border-b border-[#2a313c] pb-2.5">
                {videoImg && (
                  <img
                    src={videoImg.thumb}
                    alt={videoImg.name}
                    className="h-11 w-16 rounded object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-[#edf0f5]">
                    {videoImg?.name || 'Video clip'}
                  </div>
                  <label className="mt-1 inline-block cursor-pointer text-[11px] text-[#ffb224] hover:underline">
                    Replace image
                    <input
                      type="file"
                      accept="image/*"
                      disabled={disabled}
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f && videoImg) onReplaceClipImage(videoImg.id, f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Video clip sub-tabs: Timing & Cut | Camera | Image Edit */}
              <div className="grid grid-cols-3 gap-1 rounded-[6px] bg-[#0d0f13] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setVideoSubTab('timing')}
                  className={`rounded-[5px] py-1 font-medium ${
                    videoSubTab === 'timing'
                      ? 'bg-[#1f252e] text-[#edf0f5]'
                      : 'text-[#8d98a8] hover:text-[#edf0f5]'
                  }`}
                >
                  Timing
                </button>
                <button
                  type="button"
                  onClick={() => setVideoSubTab('camera')}
                  className={`inline-flex items-center justify-center gap-1 rounded-[5px] py-1 font-medium ${
                    videoSubTab === 'camera'
                      ? 'bg-[#1f252e] text-[#ffb224]'
                      : 'text-[#8d98a8] hover:text-[#edf0f5]'
                  }`}
                >
                  <Camera className="h-3 w-3" />
                  Camera
                </button>
                <button
                  type="button"
                  onClick={() => setVideoSubTab('image')}
                  className={`inline-flex items-center justify-center gap-1 rounded-[5px] py-1 font-medium ${
                    videoSubTab === 'image'
                      ? 'bg-[#1f252e] text-[#ffb224]'
                      : 'text-[#8d98a8] hover:text-[#edf0f5]'
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  Image
                </button>
              </div>

              {videoSubTab === 'timing' && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <MsInput
                      label="Start (s)"
                      valueMs={selectedVideo.startMs}
                      disabled={disabled}
                      onCommitMs={(ms) =>
                        onUpdateVideoClip(selectedVideo.id, {
                          startMs: ms,
                          endMs: Math.max(ms + 100, selectedVideo.endMs),
                          manualTiming: true,
                        })
                      }
                    />
                    <MsInput
                      label="End (s)"
                      valueMs={selectedVideo.endMs}
                      disabled={disabled}
                      onCommitMs={(ms) =>
                        onUpdateVideoClip(selectedVideo.id, {
                          endMs: Math.max(selectedVideo.startMs + 100, ms),
                          manualTiming: true,
                        })
                      }
                    />
                  </div>

                  <label className="block text-xs font-medium text-[#8d98a8]">
                    Enters with {selectedVideo.manualIn ? '(manual)' : ''}
                    <select
                      value={selectedVideo.in}
                      disabled={disabled}
                      onChange={(e) =>
                        onUpdateVideoClip(selectedVideo.id, {
                          in: e.target.value as TransitionId,
                          manualIn: true,
                        })
                      }
                      className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
                    >
                      {TRANSITION_ENTRIES.map(([v, t]) => (
                        <option key={v} value={v}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs font-medium text-[#8d98a8]">
                    Leaves with {selectedVideo.manualOut ? '(manual)' : ''}
                    <select
                      value={selectedVideo.out}
                      disabled={disabled}
                      onChange={(e) =>
                        onUpdateVideoClip(selectedVideo.id, {
                          out: e.target.value as TransitionId,
                          manualOut: true,
                        })
                      }
                      className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
                    >
                      {TRANSITION_ENTRIES.map(([v, t]) => (
                        <option key={v} value={v}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {videoSubTab === 'camera' && (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                  <label className="block text-xs font-medium text-[#8d98a8]">
                    Clip camera motion {selectedVideo.manualCamera ? '(manual)' : ''}
                    <select
                      value={selectedVideo.cameraMode || 'default'}
                      disabled={disabled}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'default') {
                          onUpdateVideoClip(selectedVideo.id, {
                            cameraMode: undefined,
                            cameraKeyframes: undefined,
                            cameraReason: undefined,
                            manualCamera: false,
                          });
                        } else if (val === 'custom') {
                          onUpdateVideoClip(selectedVideo.id, {
                            cameraMode: 'custom',
                            cameraKeyframes: effectiveKeyframes,
                            manualCamera: true,
                          });
                        } else {
                          const mode = val as ClipCameraMode;
                          onUpdateVideoClip(selectedVideo.id, {
                            cameraMode: mode,
                            cameraKeyframes: undefined,
                            manualCamera: true,
                          });
                        }
                      }}
                      className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
                    >
                      <option value="default">
                        Use project default ({CAMERA_MOTION_LABELS[style.motion]})
                      </option>
                      {CAMERA_PRESET_ENTRIES.map(([v, label]) => (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      ))}
                      <option value="custom">Custom keyframes (manual positions)</option>
                    </select>
                  </label>

                  {selectedVideo.cameraReason && (
                    <p className="rounded-[6px] bg-[#0d0f13] px-2.5 py-1.5 text-[11px] text-[#8d98a8]">
                      AI focus: <span className="text-[#edf0f5]">{selectedVideo.cameraReason}</span>
                    </p>
                  )}

                  <SliderRow
                    label="Gentle handheld shake"
                    valueLabel={`${Math.round((selectedVideo.cameraShake ?? 0) * 100)}%`}
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedVideo.cameraShake ?? 0}
                    disabled={disabled}
                    onChange={(v) =>
                      onUpdateVideoClip(selectedVideo.id, {
                        cameraShake: v,
                        manualCamera: true,
                      })
                    }
                  />

                  {/* Interactive Focal Point Pad for Keyframe Positions */}
                  <div className="space-y-1.5 border-t border-[#2a313c] pt-2">
                    <div className="flex items-center justify-between text-[11px] font-medium text-[#8d98a8]">
                      <span>Start / End focus positions</span>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={addKeyframeAtPlayhead}
                        className="inline-flex items-center gap-0.5 text-[#ffb224] hover:underline disabled:opacity-40"
                      >
                        <Plus className="h-3 w-3" />
                        Keyframe
                      </button>
                    </div>

                    {videoImg && currentKf && (
                      <div
                        role="region"
                        aria-label="Click on image to set focus position for active keyframe"
                        onClick={(e) => {
                          if (disabled) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const x = Math.max(
                            0,
                            Math.min(1, Math.round(((e.clientX - rect.left) / rect.width) * 100) / 100)
                          );
                          const y = Math.max(
                            0,
                            Math.min(1, Math.round(((e.clientY - rect.top) / rect.height) * 100) / 100)
                          );
                          updateKeyframeAt(safeKfIdx, { x, y });
                        }}
                        className="relative h-24 w-full cursor-crosshair overflow-hidden rounded-[6px] border border-[#2a313c] bg-black"
                      >
                        <img
                          src={videoImg.thumb}
                          alt={videoImg.name}
                          draggable={false}
                          className="h-full w-full object-cover opacity-75"
                        />
                        {effectiveKeyframes.map((kf, idx) => (
                          <button
                            key={kf.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveKfIndex(idx);
                            }}
                            style={{ left: `${kf.x * 100}%`, top: `${kf.y * 100}%` }}
                            className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border px-1.5 py-0.5 text-[10px] font-bold shadow ${
                              idx === safeKfIdx
                                ? 'z-10 border-[#1a1200] bg-[#ffb224] text-[#1a1200]'
                                : 'border-white/70 bg-[#161a21]/90 text-[#edf0f5]'
                            }`}
                          >
                            {idx === 0 ? 'S' : idx === effectiveKeyframes.length - 1 ? 'E' : idx + 1}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Keyframe selector buttons */}
                    <div className="flex flex-wrap gap-1">
                      {effectiveKeyframes.map((kf, idx) => (
                        <button
                          key={kf.id}
                          type="button"
                          onClick={() => setActiveKfIndex(idx)}
                          className={`rounded-[5px] border px-2 py-0.5 text-[10px] font-mono-tabular ${
                            idx === safeKfIdx
                              ? 'border-[#ffb224] bg-[#ffb224]/15 text-[#ffb224]'
                              : 'border-[#2a313c] bg-[#1f252e] text-[#8d98a8]'
                          }`}
                        >
                          {idx === 0
                            ? 'Start'
                            : idx === effectiveKeyframes.length - 1
                              ? 'End'
                              : `${Math.round(kf.t * 100)}%`}
                        </button>
                      ))}
                    </div>

                    {currentKf && (
                      <div className="space-y-2 rounded-[7px] border border-[#2a313c] bg-[#0d0f13] p-2">
                        <div className="flex items-center justify-between text-[11px] text-[#8d98a8]">
                          <span>
                            Editing{' '}
                            {safeKfIdx === 0
                              ? 'Start position'
                              : safeKfIdx === effectiveKeyframes.length - 1
                                ? 'End position'
                                : `Keyframe ${safeKfIdx + 1} (${Math.round(currentKf.t * 100)}%)`}
                          </span>
                          {safeKfIdx > 0 && safeKfIdx < effectiveKeyframes.length - 1 && (
                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() => {
                                const remaining = effectiveKeyframes.filter((_, i) => i !== safeKfIdx);
                                setActiveKfIndex(0);
                                onUpdateVideoClip(selectedVideo.id, {
                                  cameraMode: 'custom',
                                  cameraKeyframes: remaining,
                                  manualCamera: true,
                                });
                              }}
                              aria-label="Delete keyframe"
                              className="text-[#ff8a6b] hover:underline"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>

                        <SliderRow
                          label="Zoom"
                          valueLabel={`${Math.round(currentKf.zoom * 100)}%`}
                          min={0.9}
                          max={2.0}
                          step={0.02}
                          value={currentKf.zoom}
                          disabled={disabled}
                          onChange={(zoom) => updateKeyframeAt(safeKfIdx, { zoom })}
                        />
                        <SliderRow
                          label="Focus X"
                          valueLabel={`${Math.round(currentKf.x * 100)}%`}
                          min={0}
                          max={1}
                          step={0.02}
                          value={currentKf.x}
                          disabled={disabled}
                          onChange={(x) => updateKeyframeAt(safeKfIdx, { x })}
                        />
                        <SliderRow
                          label="Focus Y"
                          valueLabel={`${Math.round(currentKf.y * 100)}%`}
                          min={0}
                          max={1}
                          step={0.02}
                          value={currentKf.y}
                          disabled={disabled}
                          onChange={(y) => updateKeyframeAt(safeKfIdx, { y })}
                        />
                      </div>
                    )}

                    {selectedVideo.manualCamera && (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          onUpdateVideoClip(selectedVideo.id, {
                            cameraMode: undefined,
                            cameraKeyframes: undefined,
                            cameraShake: 0,
                            cameraReason: undefined,
                            manualCamera: false,
                          })
                        }
                        className="w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-[11px] text-[#8d98a8] hover:text-[#edf0f5]"
                      >
                        Reset camera to project default
                      </button>
                    )}
                  </div>
                </div>
              )}

              {videoSubTab === 'image' && (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#8d98a8]">Original image kept untouched</span>
                    <button
                      type="button"
                      disabled={disabled || !hasAdj}
                      onClick={() => onUpdateVideoClip(selectedVideo.id, { adjustments: undefined })}
                      className="inline-flex items-center gap-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-0.5 text-[11px] text-[#ffb224] hover:border-[#ffb224] disabled:opacity-40"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Restore original
                    </button>
                  </div>

                  <SliderRow
                    label="Scale"
                    valueLabel={`${Math.round(adj.scale * 100)}%`}
                    min={0.5}
                    max={2.5}
                    step={0.02}
                    value={adj.scale}
                    disabled={disabled}
                    onChange={(scale) => updateVideoAdj({ scale })}
                  />
                  <SliderRow
                    label="Rotate"
                    valueLabel={`${adj.rotationDeg}°`}
                    min={-180}
                    max={180}
                    step={1}
                    value={adj.rotationDeg}
                    disabled={disabled}
                    onChange={(rotationDeg) => updateVideoAdj({ rotationDeg })}
                  />
                  <SliderRow
                    label="Crop / Offset X"
                    valueLabel={`${Math.round(adj.cropX * 100)}%`}
                    min={-0.5}
                    max={0.5}
                    step={0.01}
                    value={adj.cropX}
                    disabled={disabled}
                    onChange={(cropX) => updateVideoAdj({ cropX })}
                  />
                  <SliderRow
                    label="Crop / Offset Y"
                    valueLabel={`${Math.round(adj.cropY * 100)}%`}
                    min={-0.5}
                    max={0.5}
                    step={0.01}
                    value={adj.cropY}
                    disabled={disabled}
                    onChange={(cropY) => updateVideoAdj({ cropY })}
                  />
                  <SliderRow
                    label="Opacity"
                    valueLabel={`${Math.round(adj.opacity * 100)}%`}
                    min={0}
                    max={1}
                    step={0.02}
                    value={adj.opacity}
                    disabled={disabled}
                    onChange={(opacity) => updateVideoAdj({ opacity })}
                  />
                  <SliderRow
                    label="Brightness"
                    valueLabel={`${adj.brightness}%`}
                    min={50}
                    max={150}
                    step={1}
                    value={adj.brightness}
                    disabled={disabled}
                    onChange={(brightness) => updateVideoAdj({ brightness })}
                  />
                  <SliderRow
                    label="Contrast"
                    valueLabel={`${adj.contrast}%`}
                    min={50}
                    max={150}
                    step={1}
                    value={adj.contrast}
                    disabled={disabled}
                    onChange={(contrast) => updateVideoAdj({ contrast })}
                  />
                  <SliderRow
                    label="Saturation"
                    valueLabel={`${adj.saturation}%`}
                    min={0}
                    max={200}
                    step={1}
                    value={adj.saturation}
                    disabled={disabled}
                    onChange={(saturation) => updateVideoAdj({ saturation })}
                  />
                  <SliderRow
                    label="Temperature"
                    valueLabel={adj.temperature > 0 ? `+${adj.temperature}` : `${adj.temperature}`}
                    min={-50}
                    max={50}
                    step={1}
                    value={adj.temperature}
                    disabled={disabled}
                    onChange={(temperature) => updateVideoAdj({ temperature })}
                  />
                  <SliderRow
                    label="Sharpness"
                    valueLabel={`${adj.sharpness}%`}
                    min={0}
                    max={100}
                    step={4}
                    value={adj.sharpness}
                    disabled={disabled}
                    onChange={(sharpness) => updateVideoAdj({ sharpness })}
                  />
                  <SliderRow
                    label="Blur"
                    valueLabel={`${adj.blur} px`}
                    min={0}
                    max={20}
                    step={0.5}
                    value={adj.blur}
                    disabled={disabled}
                    onChange={(blur) => updateVideoAdj({ blur })}
                  />
                  <SliderRow
                    label="Vignette"
                    valueLabel={`${adj.vignette}%`}
                    min={0}
                    max={100}
                    step={2}
                    value={adj.vignette}
                    disabled={disabled}
                    onChange={(vignette) => updateVideoAdj({ vignette })}
                  />
                </div>
              )}
            </>
          )}

          {(selectedVoice || selectedMusic) && (
            <>
              {(() => {
                const track = selectedVoice ? 'voice' : 'music';
                const clip = (selectedVoice || selectedMusic)!;
                const duckCfg = style.ducking || DEFAULT_DUCKING;
                const kfs = clip.volumeKeyframes || [];
                const relT =
                  clip.endMs > clip.startMs
                    ? Math.max(0, Math.min(1, (playheadMs - clip.startMs) / (clip.endMs - clip.startMs)))
                    : 0.5;

                const ensureVolKeyframes = (): VolumeKeyframe[] => {
                  if (kfs.length >= 2) return kfs.map((k) => ({ ...k }));
                  return [
                    { id: nextClipId('vkf'), t: 0, volume: clip.volume },
                    { id: nextClipId('vkf'), t: 1, volume: clip.volume },
                  ];
                };

                const addVolKeyframe = () => {
                  const base = ensureVolKeyframes();
                  const near = base.find((k) => Math.abs(k.t - relT) < 0.04);
                  if (!near) {
                    base.push({ id: nextClipId('vkf'), t: Math.round(relT * 100) / 100, volume: clip.volume });
                    base.sort((a, b) => a.t - b.t);
                  }
                  onUpdateAudioClip(track, clip.id, { volumeKeyframes: base });
                };

                return (
                  <>
                    <div className="truncate text-xs font-medium text-[#edf0f5]">{clip.name}</div>
                    <div className="grid grid-cols-2 gap-2">
                      <MsInput
                        label="Start (s)"
                        valueMs={clip.startMs}
                        disabled={disabled}
                        onCommitMs={(ms) =>
                          onUpdateAudioClip(track, clip.id, {
                            startMs: ms,
                            endMs: Math.max(ms + 100, clip.endMs),
                            manualTiming: true,
                          })
                        }
                      />
                      <MsInput
                        label="End (s)"
                        valueMs={clip.endMs}
                        disabled={disabled}
                        onCommitMs={(ms) =>
                          onUpdateAudioClip(track, clip.id, {
                            endMs: Math.max(clip.startMs + 100, ms),
                            manualTiming: true,
                          })
                        }
                      />
                    </div>

                    <SliderRow
                      label="Volume"
                      valueLabel={`${Math.round(clip.volume * 100)}%`}
                      min={0}
                      max={1.8}
                      step={0.05}
                      disabled={disabled}
                      value={clip.volume}
                      onChange={(volume) => onUpdateAudioClip(track, clip.id, { volume })}
                    />

                    {track === 'music' && duckCfg.enabled && (
                      <p className="rounded-[6px] border border-[#2a313c] bg-[#0d0f13] px-2 py-1.5 text-[10px] text-[#8d98a8]">
                        Auto-ducking active: {Math.round(duckCfg.duringNarration * 100)}% under narration /{' '}
                        {Math.round(duckCfg.inPauses * 100)}% in pauses.
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <SliderRow
                        label="Fade in"
                        valueLabel={`${clip.fadeInMs ?? 0}ms`}
                        min={0}
                        max={4000}
                        step={50}
                        disabled={disabled}
                        value={clip.fadeInMs ?? 0}
                        onChange={(fadeInMs) => onUpdateAudioClip(track, clip.id, { fadeInMs })}
                      />
                      <SliderRow
                        label="Fade out"
                        valueLabel={`${clip.fadeOutMs ?? 0}ms`}
                        min={0}
                        max={4000}
                        step={50}
                        disabled={disabled}
                        value={clip.fadeOutMs ?? 0}
                        onChange={(fadeOutMs) => onUpdateAudioClip(track, clip.id, { fadeOutMs })}
                      />
                    </div>

                    <label className="flex cursor-pointer items-center gap-2 text-xs text-[#edf0f5]">
                      <input
                        type="checkbox"
                        checked={Boolean(clip.normalize)}
                        disabled={disabled}
                        onChange={(e) =>
                          onUpdateAudioClip(track, clip.id, { normalize: e.target.checked })
                        }
                        className="accent-[#ffb224]"
                      />
                      Normalize peak (-1 dBFS)
                    </label>

                    {/* Volume Keyframes */}
                    <div className="space-y-1.5 rounded-[7px] border border-[#2a313c] bg-[#0d0f13] p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#edf0f5]">
                          Volume keyframes ({kfs.length})
                        </span>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={addVolKeyframe}
                          className="inline-flex items-center gap-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-0.5 text-[10px] font-medium text-[#ffb224] hover:border-[#ffb224]"
                        >
                          <Plus className="h-2.5 w-2.5" />
                          + @ {(relT * 100).toFixed(0)}%
                        </button>
                      </div>

                      {kfs.map((kf, idx) => (
                        <div key={kf.id} className="space-y-1 border-t border-[#2a313c]/70 pt-1.5">
                          <div className="flex items-center justify-between text-[10px] text-[#8d98a8]">
                            <span>
                              Point #{idx + 1} · {Math.round(kf.t * 100)}%
                            </span>
                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() => {
                                const next = kfs.filter((x) => x.id !== kf.id);
                                onUpdateAudioClip(track, clip.id, {
                                  volumeKeyframes: next.length > 0 ? next : undefined,
                                });
                              }}
                              className="text-[#8d98a8] hover:text-[#ff8a6b]"
                              title="Remove volume keyframe"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                          <SliderRow
                            label="Gain"
                            valueLabel={`${Math.round(kf.volume * 100)}%`}
                            min={0}
                            max={1.8}
                            step={0.05}
                            disabled={disabled}
                            value={kf.volume}
                            onChange={(v) => {
                              const next = kfs.map((x) => (x.id === kf.id ? { ...x, volume: v } : x));
                              onUpdateAudioClip(track, clip.id, { volumeKeyframes: next });
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
            </>
          )}

          {selectedSfx && (() => {
            const meta = sfxMetadata[selectedSfx.sfxName];
            const kfs = selectedSfx.volumeKeyframes || [];
            const relT =
              selectedSfx.endMs > selectedSfx.startMs
                ? Math.max(
                    0,
                    Math.min(1, (playheadMs - selectedSfx.startMs) / (selectedSfx.endMs - selectedSfx.startMs))
                  )
                : 0.5;

            const addSfxVolKeyframe = () => {
              const base: VolumeKeyframe[] =
                kfs.length >= 2
                  ? kfs.map((k) => ({ ...k }))
                  : [
                      { id: nextClipId('svkf'), t: 0, volume: selectedSfx.volume },
                      { id: nextClipId('svkf'), t: 1, volume: selectedSfx.volume },
                    ];
              if (!base.some((k) => Math.abs(k.t - relT) < 0.04)) {
                base.push({
                  id: nextClipId('svkf'),
                  t: Math.round(relT * 100) / 100,
                  volume: selectedSfx.volume,
                });
                base.sort((a, b) => a.t - b.t);
              }
              onUpdateSfxClip(selectedSfx.id, {
                volumeKeyframes: base,
                manual: true,
                autoKey: undefined,
              });
            };

            return (
              <>
                <div className="flex items-end gap-1.5">
                  <label className="min-w-0 flex-1 text-xs font-medium text-[#8d98a8]">
                    Sound effect
                    <select
                      value={selectedSfx.sfxName}
                      disabled={disabled}
                      onChange={(e) =>
                        onUpdateSfxClip(selectedSfx.id, {
                          sfxName: e.target.value,
                          manual: true,
                          autoKey: undefined,
                        })
                      }
                      className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2 py-1.5 text-xs text-[#edf0f5]"
                    >
                      {sfxNames.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={onOpenSfxLibrary}
                    className="rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-[11px] font-medium text-[#ffb224] hover:border-[#ffb224] shrink-0"
                    title="Freesound, upload SFX & licence credits"
                  >
                    Library
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <MsInput
                    label="Start (s)"
                    valueMs={selectedSfx.startMs}
                    disabled={disabled}
                    onCommitMs={(ms) =>
                      onUpdateSfxClip(selectedSfx.id, {
                        startMs: ms,
                        endMs: Math.max(ms + 40, selectedSfx.endMs),
                        manual: true,
                        autoKey: undefined,
                      })
                    }
                  />
                  <MsInput
                    label="End (s)"
                    valueMs={selectedSfx.endMs}
                    disabled={disabled}
                    onCommitMs={(ms) =>
                      onUpdateSfxClip(selectedSfx.id, {
                        endMs: Math.max(selectedSfx.startMs + 40, ms),
                        manual: true,
                        autoKey: undefined,
                      })
                    }
                  />
                </div>

                <SliderRow
                  label="Volume"
                  valueLabel={`${Math.round(selectedSfx.volume * 100)}%`}
                  min={0}
                  max={1.8}
                  step={0.05}
                  disabled={disabled}
                  value={selectedSfx.volume}
                  onChange={(volume) =>
                    onUpdateSfxClip(selectedSfx.id, {
                      volume,
                      manual: true,
                      autoKey: undefined,
                    })
                  }
                />

                <div className="grid grid-cols-2 gap-2">
                  <SliderRow
                    label="Fade in"
                    valueLabel={`${selectedSfx.fadeInMs ?? 0}ms`}
                    min={0}
                    max={2000}
                    step={20}
                    disabled={disabled}
                    value={selectedSfx.fadeInMs ?? 0}
                    onChange={(fadeInMs) =>
                      onUpdateSfxClip(selectedSfx.id, { fadeInMs, manual: true, autoKey: undefined })
                    }
                  />
                  <SliderRow
                    label="Fade out"
                    valueLabel={`${selectedSfx.fadeOutMs ?? 0}ms`}
                    min={0}
                    max={2000}
                    step={20}
                    disabled={disabled}
                    value={selectedSfx.fadeOutMs ?? 0}
                    onChange={(fadeOutMs) =>
                      onUpdateSfxClip(selectedSfx.id, { fadeOutMs, manual: true, autoKey: undefined })
                    }
                  />
                </div>

                <SliderRow
                  label="Speed"
                  valueLabel={`${(selectedSfx.playbackRate ?? 1).toFixed(2)}x`}
                  min={0.5}
                  max={2}
                  step={0.05}
                  disabled={disabled}
                  value={selectedSfx.playbackRate ?? 1}
                  onChange={(playbackRate) =>
                    onUpdateSfxClip(selectedSfx.id, { playbackRate, manual: true, autoKey: undefined })
                  }
                />

                <label className="flex cursor-pointer items-center gap-2 text-xs text-[#edf0f5]">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedSfx.loop)}
                    disabled={disabled}
                    onChange={(e) =>
                      onUpdateSfxClip(selectedSfx.id, {
                        loop: e.target.checked,
                        manual: true,
                        autoKey: undefined,
                      })
                    }
                    className="accent-[#ffb224]"
                  />
                  Loop SFX across clip duration
                </label>

                <div className="space-y-1.5 rounded-[7px] border border-[#2a313c] bg-[#0d0f13] p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#edf0f5]">
                      Volume keyframes ({kfs.length})
                    </span>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={addSfxVolKeyframe}
                      className="inline-flex items-center gap-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-0.5 text-[10px] font-medium text-[#ffb224] hover:border-[#ffb224]"
                    >
                      <Plus className="h-2.5 w-2.5" />
                      + @ {(relT * 100).toFixed(0)}%
                    </button>
                  </div>
                  {kfs.map((kf, idx) => (
                    <div key={kf.id} className="space-y-1 border-t border-[#2a313c]/70 pt-1.5">
                      <div className="flex items-center justify-between text-[10px] text-[#8d98a8]">
                        <span>
                          Point #{idx + 1} · {Math.round(kf.t * 100)}%
                        </span>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            const next = kfs.filter((x) => x.id !== kf.id);
                            onUpdateSfxClip(selectedSfx.id, {
                              volumeKeyframes: next.length > 0 ? next : undefined,
                              manual: true,
                              autoKey: undefined,
                            });
                          }}
                          className="text-[#8d98a8] hover:text-[#ff8a6b]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <SliderRow
                        label="Gain"
                        valueLabel={`${Math.round(kf.volume * 100)}%`}
                        min={0}
                        max={1.8}
                        step={0.05}
                        disabled={disabled}
                        value={kf.volume}
                        onChange={(v) => {
                          const next = kfs.map((x) => (x.id === kf.id ? { ...x, volume: v } : x));
                          onUpdateSfxClip(selectedSfx.id, {
                            volumeKeyframes: next,
                            manual: true,
                            autoKey: undefined,
                          });
                        }}
                      />
                    </div>
                  ))}
                </div>

                {meta && (
                  <div className="rounded-[6px] border border-[#2a313c] bg-[#0d0f13] p-2 text-[10px] text-[#8d98a8]">
                    <div className="font-semibold text-[#ffb224]">{meta.license}</div>
                    <div className="mt-0.5">{meta.attribution}</div>
                  </div>
                )}
              </>
            );
          })()}

          {selectedCue && (
            <>
              <label className="block text-xs font-medium text-[#8d98a8]">
                Subtitle text
                <textarea
                  value={selectedCue.text}
                  disabled={disabled}
                  onChange={(e) => onUpdateSubtitleCue(selectedCue.id, { text: e.target.value })}
                  className="mt-1 min-h-[70px] w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] p-2 text-xs text-[#edf0f5]"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <MsInput
                  label="Start (s)"
                  valueMs={selectedCue.startMs}
                  disabled={disabled}
                  onCommitMs={(ms) =>
                    onUpdateSubtitleCue(selectedCue.id, {
                      startMs: ms,
                      endMs: Math.max(ms + 100, selectedCue.endMs),
                    })
                  }
                />
                <MsInput
                  label="End (s)"
                  valueMs={selectedCue.endMs}
                  disabled={disabled}
                  onCommitMs={(ms) =>
                    onUpdateSubtitleCue(selectedCue.id, {
                      endMs: Math.max(selectedCue.startMs + 100, ms),
                    })
                  }
                />
              </div>
              <button
                type="button"
                onClick={onOpenSubtitleEditor}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-xs font-medium text-[#edf0f5] hover:border-[#ffb224]"
              >
                <Captions className="h-3.5 w-3.5 text-[#ffb224]" />
                Open Subtitle Editor &amp; Style
              </button>
            </>
          )}

          {selectedGfx && (
            <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-0.5">
              <div className="flex items-center justify-between gap-2 border-b border-[#2a313c] pb-2">
                <span className="text-[11px] font-semibold text-violet-300">
                  {MOTION_KIND_LABELS[selectedGfx.kind]}
                </span>
                <button
                  type="button"
                  onClick={onOpenMotionModal}
                  className="text-[11px] text-[#ffb224] hover:underline"
                >
                  Open Studio
                </button>
              </div>

              {selectedGfx.unverified && (
                <div className="space-y-1.5 rounded-[7px] border border-amber-500/60 bg-amber-950/30 p-2 text-[11px] text-amber-200">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Unverified data — enter your verified numbers/dates
                  </div>
                  {selectedGfx.unverifiedReason && (
                    <p className="text-[10px] text-amber-200/80">{selectedGfx.unverifiedReason}</p>
                  )}
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      onUpdateMotionClip(selectedGfx.id, {
                        unverified: false,
                        unverifiedReason: undefined,
                      })
                    }
                    className="inline-flex w-full items-center justify-center gap-1 rounded-[5px] border border-emerald-500/60 bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    Mark as verified
                  </button>
                </div>
              )}

              <label className="block text-[11px] font-medium text-[#8d98a8]">
                Title
                <input
                  type="text"
                  disabled={disabled}
                  value={selectedGfx.title}
                  onChange={(e) => onUpdateMotionClip(selectedGfx.id, { title: e.target.value })}
                  className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <MsInput
                  label="Start (s)"
                  valueMs={selectedGfx.startMs}
                  disabled={disabled}
                  onCommitMs={(ms) =>
                    onUpdateMotionClip(selectedGfx.id, {
                      startMs: ms,
                      endMs: Math.max(ms + 250, selectedGfx.endMs),
                    })
                  }
                />
                <MsInput
                  label="End (s)"
                  valueMs={selectedGfx.endMs}
                  disabled={disabled}
                  onCommitMs={(ms) =>
                    onUpdateMotionClip(selectedGfx.id, {
                      endMs: Math.max(selectedGfx.startMs + 250, ms),
                    })
                  }
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[11px] font-medium text-[#8d98a8]">
                  Enter anim
                  <select
                    disabled={disabled}
                    value={selectedGfx.enterAnim}
                    onChange={(e) =>
                      onUpdateMotionClip(selectedGfx.id, {
                        enterAnim: e.target.value as MotionAnimKind,
                      })
                    }
                    className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                  >
                    {MOTION_ANIM_OPTIONS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-[11px] font-medium text-[#8d98a8]">
                  Exit anim
                  <select
                    disabled={disabled}
                    value={selectedGfx.exitAnim}
                    onChange={(e) =>
                      onUpdateMotionClip(selectedGfx.id, {
                        exitAnim: e.target.value as MotionAnimKind,
                      })
                    }
                    className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                  >
                    {MOTION_ANIM_OPTIONS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <SliderRow
                label="Opacity"
                valueLabel={`${Math.round(selectedGfx.opacity * 100)}%`}
                min={0.1}
                max={1}
                step={0.02}
                value={selectedGfx.opacity}
                disabled={disabled}
                onChange={(opacity) => onUpdateMotionClip(selectedGfx.id, { opacity })}
              />

              {/* Per-kind Editors */}
              {selectedGfx.kind === 'stickman' && selectedGfx.stickman && (() => {
                const sc = selectedGfx.stickman!;
                const patchStickman = (patch: Partial<typeof sc>) =>
                  onUpdateMotionClip(selectedGfx.id, { stickman: { ...sc, ...patch } });
                return (
                  <div className="space-y-2.5 border-t border-[#2a313c] pt-2">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block text-[11px] font-medium text-[#8d98a8]">
                        Background
                        <select
                          disabled={disabled}
                          value={sc.background}
                          onChange={(e) =>
                            patchStickman({ background: e.target.value as MotionBackgroundKind })
                          }
                          className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                        >
                          {MOTION_BG_ENTRIES.map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block text-[11px] font-medium text-[#8d98a8]">
                        Camera move
                        <select
                          disabled={disabled}
                          value={sc.cameraMove}
                          onChange={(e) =>
                            patchStickman({ cameraMove: e.target.value as MotionCameraMove })
                          }
                          className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                        >
                          {MOTION_CAM_ENTRIES.map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {/* Characters */}
                    <div className="space-y-2 rounded-[7px] border border-[#2a313c] bg-[#0d0f13] p-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#edf0f5]">
                          Stickmen ({sc.characters.length})
                        </span>
                        <button
                          type="button"
                          disabled={disabled || sc.characters.length >= 4}
                          onClick={() =>
                            patchStickman({
                              characters: [
                                ...sc.characters,
                                {
                                  id: nextClipId('char'),
                                  label: `Character ${sc.characters.length + 1}`,
                                  pose: 'idle',
                                  expression: 'neutral',
                                  x: 0.65,
                                  y: 0.72,
                                  scale: 1,
                                  facing: 'left',
                                  color:
                                    sc.background === 'whiteboard' || sc.background === 'warmPaper'
                                      ? '#1e293b'
                                      : '#f8fafc',
                                },
                              ],
                            })
                          }
                          className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#ffb224] hover:underline disabled:opacity-40"
                        >
                          <Plus className="h-3 w-3" />
                          Add character
                        </button>
                      </div>

                      {sc.characters.map((ch, idx) => {
                        const patchChar = (p: Partial<typeof ch>) =>
                          patchStickman({
                            characters: sc.characters.map((x) =>
                              x.id === ch.id ? { ...x, ...p } : x
                            ),
                          });
                        return (
                          <div key={ch.id} className="space-y-1.5 border-t border-[#2a313c]/70 pt-2">
                            <div className="flex items-center justify-between text-[11px] font-medium text-[#edf0f5]">
                              <span>
                                #{idx + 1} {ch.label || 'Stickman'}
                              </span>
                              {sc.characters.length > 1 && (
                                <button
                                  type="button"
                                  disabled={disabled}
                                  onClick={() =>
                                    patchStickman({
                                      characters: sc.characters.filter((x) => x.id !== ch.id),
                                    })
                                  }
                                  className="text-[#8d98a8] hover:text-[#ff8a6b]"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                              <label className="block text-[10px] text-[#8d98a8]">
                                Pose
                                <select
                                  disabled={disabled}
                                  value={ch.pose}
                                  onChange={(e) =>
                                    patchChar({ pose: e.target.value as StickmanPose })
                                  }
                                  className="mt-0.5 block w-full rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-[11px] text-[#edf0f5]"
                                >
                                  {STICKMAN_POSE_ENTRIES.map(([v, l]) => (
                                    <option key={v} value={v}>
                                      {l}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <label className="block text-[10px] text-[#8d98a8]">
                                Expression
                                <select
                                  disabled={disabled}
                                  value={ch.expression}
                                  onChange={(e) =>
                                    patchChar({
                                      expression: e.target.value as StickmanExpression,
                                    })
                                  }
                                  className="mt-0.5 block w-full rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-[11px] text-[#edf0f5]"
                                >
                                  {STICKMAN_EXPR_ENTRIES.map(([v, l]) => (
                                    <option key={v} value={v}>
                                      {l}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                              <SliderRow
                                label="Pos X"
                                valueLabel={`${Math.round(ch.x * 100)}%`}
                                min={0.08}
                                max={0.92}
                                step={0.02}
                                value={ch.x}
                                disabled={disabled}
                                onChange={(x) => patchChar({ x })}
                              />
                              <SliderRow
                                label="Pos Y"
                                valueLabel={`${Math.round(ch.y * 100)}%`}
                                min={0.3}
                                max={0.95}
                                step={0.02}
                                value={ch.y}
                                disabled={disabled}
                                onChange={(y) => patchChar({ y })}
                              />
                            </div>

                            <SliderRow
                              label="Scale"
                              valueLabel={`${Math.round(ch.scale * 100)}%`}
                              min={0.5}
                              max={1.8}
                              step={0.05}
                              value={ch.scale}
                              disabled={disabled}
                              onChange={(scale) => patchChar({ scale })}
                            />

                            <div className="flex flex-wrap items-center gap-2 text-[10px] text-[#edf0f5]">
                              <select
                                disabled={disabled}
                                value={ch.facing}
                                onChange={(e) =>
                                  patchChar({ facing: e.target.value as 'left' | 'right' })
                                }
                                className="rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-0.5 text-[10px]"
                              >
                                <option value="right">Face right</option>
                                <option value="left">Face left</option>
                              </select>
                              <label className="inline-flex items-center gap-1">
                                <input
                                  type="checkbox"
                                  checked={Boolean(ch.hasTie)}
                                  disabled={disabled}
                                  onChange={(e) => patchChar({ hasTie: e.target.checked })}
                                  className="accent-[#ffb224]"
                                />
                                Tie
                              </label>
                              <label className="inline-flex items-center gap-1">
                                <input
                                  type="checkbox"
                                  checked={Boolean(ch.hasHat)}
                                  disabled={disabled}
                                  onChange={(e) => patchChar({ hasHat: e.target.checked })}
                                  className="accent-[#ffb224]"
                                />
                                Hat
                              </label>
                              <input
                                type="color"
                                value={ch.color}
                                disabled={disabled}
                                onChange={(e) => patchChar({ color: e.target.value })}
                                title="Stickman color"
                                className="h-5 w-7 cursor-pointer rounded border border-[#2a313c] bg-transparent"
                              />
                            </div>

                            <input
                              type="text"
                              value={ch.speechText || ''}
                              disabled={disabled}
                              placeholder="Optional speech bubble..."
                              onChange={(e) => patchChar({ speechText: e.target.value })}
                              className="block w-full rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-[11px] text-[#edf0f5]"
                            />
                          </div>
                        );
                      })}
                    </div>

                    {/* Props */}
                    <div className="space-y-2 rounded-[7px] border border-[#2a313c] bg-[#0d0f13] p-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#edf0f5]">
                          Props ({sc.props.length})
                        </span>
                        <button
                          type="button"
                          disabled={disabled || sc.props.length >= 6}
                          onClick={() =>
                            patchStickman({
                              props: [
                                ...sc.props,
                                {
                                  id: nextClipId('prop'),
                                  type: 'lightbulb',
                                  x: 0.68,
                                  y: 0.42,
                                  scale: 1,
                                },
                              ],
                            })
                          }
                          className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#ffb224] hover:underline disabled:opacity-40"
                        >
                          <Plus className="h-3 w-3" />
                          Add prop
                        </button>
                      </div>

                      {sc.props.map((pr) => {
                        const patchProp = (p: Partial<typeof pr>) =>
                          patchStickman({
                            props: sc.props.map((x) => (x.id === pr.id ? { ...x, ...p } : x)),
                          });
                        return (
                          <div key={pr.id} className="space-y-1.5 border-t border-[#2a313c]/70 pt-2">
                            <div className="flex items-center gap-1.5">
                              <select
                                disabled={disabled}
                                value={pr.type}
                                onChange={(e) =>
                                  patchProp({ type: e.target.value as StickmanPropType })
                                }
                                className="flex-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-[11px] text-[#edf0f5]"
                              >
                                {STICKMAN_PROP_ENTRIES.map(([v, l]) => (
                                  <option key={v} value={v}>
                                    {l}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={disabled}
                                onClick={() =>
                                  patchStickman({
                                    props: sc.props.filter((x) => x.id !== pr.id),
                                  })
                                }
                                className="text-[#8d98a8] hover:text-[#ff8a6b]"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                              <SliderRow
                                label="X"
                                valueLabel={`${Math.round(pr.x * 100)}%`}
                                min={0.08}
                                max={0.92}
                                step={0.02}
                                value={pr.x}
                                disabled={disabled}
                                onChange={(x) => patchProp({ x })}
                              />
                              <SliderRow
                                label="Y"
                                valueLabel={`${Math.round(pr.y * 100)}%`}
                                min={0.12}
                                max={0.9}
                                step={0.02}
                                value={pr.y}
                                disabled={disabled}
                                onChange={(y) => patchProp({ y })}
                              />
                              <SliderRow
                                label="Size"
                                valueLabel={`${Math.round(pr.scale * 100)}%`}
                                min={0.5}
                                max={2}
                                step={0.05}
                                value={pr.scale}
                                disabled={disabled}
                                onChange={(scale) => patchProp({ scale })}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {selectedGfx.kind === 'chart' && selectedGfx.chart && (() => {
                const cfg = selectedGfx.chart!;
                const patchChart = (p: Partial<typeof cfg>) =>
                  onUpdateMotionClip(selectedGfx.id, { chart: { ...cfg, ...p } });
                return (
                  <div className="space-y-2 border-t border-[#2a313c] pt-2">
                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="block text-[10px] text-[#8d98a8]">
                        Type
                        <select
                          disabled={disabled}
                          value={cfg.variant}
                          onChange={(e) =>
                            patchChart({ variant: e.target.value as 'bar' | 'line' })
                          }
                          className="mt-0.5 block w-full rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-xs text-[#edf0f5]"
                        >
                          <option value="bar">Bar chart</option>
                          <option value="line">Line chart</option>
                        </select>
                      </label>
                      <label className="block text-[10px] text-[#8d98a8]">
                        Background
                        <select
                          disabled={disabled}
                          value={cfg.background}
                          onChange={(e) =>
                            patchChart({ background: e.target.value as MotionBackgroundKind })
                          }
                          className="mt-0.5 block w-full rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-xs text-[#edf0f5]"
                        >
                          {MOTION_BG_ENTRIES.map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <input
                      type="text"
                      value={cfg.heading}
                      disabled={disabled}
                      placeholder="Chart heading"
                      onChange={(e) => patchChart({ heading: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                    />
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={cfg.unit}
                        disabled={disabled}
                        placeholder="Unit (e.g. %, $M)"
                        onChange={(e) => patchChart({ unit: e.target.value })}
                        className="flex-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                      />
                      <input
                        type="color"
                        value={cfg.accentColor}
                        disabled={disabled}
                        onChange={(e) => patchChart({ accentColor: e.target.value })}
                        className="h-6 w-8 cursor-pointer rounded border border-[#2a313c] bg-transparent"
                      />
                    </div>
                    <div className="space-y-1.5 rounded-[7px] border border-[#2a313c] bg-[#0d0f13] p-2">
                      <div className="flex items-center justify-between text-[11px] font-medium text-[#edf0f5]">
                        <span>Data rows</span>
                        <button
                          type="button"
                          disabled={disabled || cfg.items.length >= 8}
                          onClick={() =>
                            patchChart({
                              items: [...cfg.items, { label: `Row ${cfg.items.length + 1}`, value: 50 }],
                            })
                          }
                          className="text-[10px] text-[#ffb224] hover:underline"
                        >
                          + Row
                        </button>
                      </div>
                      {cfg.items.map((row, rIdx) => (
                        <div key={rIdx} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={row.label}
                            disabled={disabled}
                            onChange={(e) =>
                              patchChart({
                                items: cfg.items.map((it, i) =>
                                  i === rIdx ? { ...it, label: e.target.value } : it
                                ),
                              })
                            }
                            className="min-w-0 flex-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-[11px] text-[#edf0f5]"
                          />
                          <input
                            type="number"
                            value={row.value}
                            disabled={disabled}
                            onChange={(e) =>
                              patchChart({
                                items: cfg.items.map((it, i) =>
                                  i === rIdx ? { ...it, value: Number(e.target.value) || 0 } : it
                                ),
                              })
                            }
                            className="w-16 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-[11px] text-[#edf0f5] font-mono-tabular"
                          />
                          {cfg.items.length > 1 && (
                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() =>
                                patchChart({
                                  items: cfg.items.filter((_, i) => i !== rIdx),
                                })
                              }
                              className="text-[#8d98a8] hover:text-[#ff8a6b]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {selectedGfx.kind === 'counter' && selectedGfx.counter && (() => {
                const cfg = selectedGfx.counter!;
                const patchCounter = (p: Partial<typeof cfg>) =>
                  onUpdateMotionClip(selectedGfx.id, { counter: { ...cfg, ...p } });
                return (
                  <div className="space-y-2 border-t border-[#2a313c] pt-2">
                    <input
                      type="text"
                      value={cfg.heading}
                      disabled={disabled}
                      placeholder="Heading"
                      onChange={(e) => patchCounter({ heading: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="text-[10px] text-[#8d98a8]">
                        Start value
                        <input
                          type="number"
                          value={cfg.startValue}
                          disabled={disabled}
                          onChange={(e) => patchCounter({ startValue: Number(e.target.value) || 0 })}
                          className="mt-0.5 block w-full rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5] font-mono-tabular"
                        />
                      </label>
                      <label className="text-[10px] text-[#8d98a8]">
                        End value
                        <input
                          type="number"
                          value={cfg.endValue}
                          disabled={disabled}
                          onChange={(e) => patchCounter({ endValue: Number(e.target.value) || 0 })}
                          className="mt-0.5 block w-full rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5] font-mono-tabular"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        value={cfg.prefix}
                        disabled={disabled}
                        placeholder="Prefix ($)"
                        onChange={(e) => patchCounter({ prefix: e.target.value })}
                        className="rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-xs text-[#edf0f5]"
                      />
                      <input
                        type="text"
                        value={cfg.suffix}
                        disabled={disabled}
                        placeholder="Suffix (%)"
                        onChange={(e) => patchCounter({ suffix: e.target.value })}
                        className="rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-xs text-[#edf0f5]"
                      />
                      <input
                        type="number"
                        min={0}
                        max={3}
                        value={cfg.decimals}
                        disabled={disabled}
                        title="Decimal places"
                        onChange={(e) =>
                          patchCounter({
                            decimals: Math.max(0, Math.min(3, Number(e.target.value) || 0)),
                          })
                        }
                        className="rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-xs text-[#edf0f5] font-mono-tabular"
                      />
                    </div>
                    <input
                      type="text"
                      value={cfg.subtext}
                      disabled={disabled}
                      placeholder="Source / caption subtext"
                      onChange={(e) => patchCounter({ subtext: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        disabled={disabled}
                        value={cfg.background}
                        onChange={(e) =>
                          patchCounter({ background: e.target.value as MotionBackgroundKind })
                        }
                        className="flex-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                      >
                        {MOTION_BG_ENTRIES.map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                      <input
                        type="color"
                        value={cfg.accentColor}
                        disabled={disabled}
                        onChange={(e) => patchCounter({ accentColor: e.target.value })}
                        className="h-6 w-8 cursor-pointer rounded border border-[#2a313c] bg-transparent"
                      />
                    </div>
                  </div>
                );
              })()}

              {selectedGfx.kind === 'mapRoute' && selectedGfx.mapRoute && (() => {
                const cfg = selectedGfx.mapRoute!;
                const patchMap = (p: Partial<typeof cfg>) =>
                  onUpdateMotionClip(selectedGfx.id, { mapRoute: { ...cfg, ...p } });
                return (
                  <div className="space-y-2 border-t border-[#2a313c] pt-2">
                    <p className="text-[10px] text-[#8d98a8]">
                      Schematic point-to-point route — no geographic borders invented.
                    </p>
                    <input
                      type="text"
                      value={cfg.heading}
                      disabled={disabled}
                      placeholder="Route heading"
                      onChange={(e) => patchMap({ heading: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                    />
                    <input
                      type="text"
                      value={cfg.note}
                      disabled={disabled}
                      placeholder="Note"
                      onChange={(e) => patchMap({ note: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                    />
                    <div className="space-y-1.5 rounded-[7px] border border-[#2a313c] bg-[#0d0f13] p-2">
                      <div className="flex items-center justify-between text-[11px] font-medium text-[#edf0f5]">
                        <span>Waypoints</span>
                        <button
                          type="button"
                          disabled={disabled || cfg.waypoints.length >= 6}
                          onClick={() =>
                            patchMap({
                              waypoints: [
                                ...cfg.waypoints,
                                { x: 0.75, y: 0.5, label: `Stop ${cfg.waypoints.length + 1}` },
                              ],
                            })
                          }
                          className="text-[10px] text-[#ffb224] hover:underline"
                        >
                          + Stop
                        </button>
                      </div>
                      {cfg.waypoints.map((wp, wIdx) => (
                        <div key={wIdx} className="space-y-1 border-t border-[#2a313c]/70 pt-1.5">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={wp.label}
                              disabled={disabled}
                              onChange={(e) =>
                                patchMap({
                                  waypoints: cfg.waypoints.map((w, i) =>
                                    i === wIdx ? { ...w, label: e.target.value } : w
                                  ),
                                })
                              }
                              className="min-w-0 flex-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-0.5 text-[11px] text-[#edf0f5]"
                            />
                            {cfg.waypoints.length > 2 && (
                              <button
                                type="button"
                                disabled={disabled}
                                onClick={() =>
                                  patchMap({
                                    waypoints: cfg.waypoints.filter((_, i) => i !== wIdx),
                                  })
                                }
                                className="text-[#8d98a8] hover:text-[#ff8a6b]"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <SliderRow
                              label="X"
                              valueLabel={`${Math.round(wp.x * 100)}%`}
                              min={0.08}
                              max={0.92}
                              step={0.02}
                              value={wp.x}
                              disabled={disabled}
                              onChange={(x) =>
                                patchMap({
                                  waypoints: cfg.waypoints.map((w, i) =>
                                    i === wIdx ? { ...w, x } : w
                                  ),
                                })
                              }
                            />
                            <SliderRow
                              label="Y"
                              valueLabel={`${Math.round(wp.y * 100)}%`}
                              min={0.22}
                              max={0.84}
                              step={0.02}
                              value={wp.y}
                              disabled={disabled}
                              onChange={(y) =>
                                patchMap({
                                  waypoints: cfg.waypoints.map((w, i) =>
                                    i === wIdx ? { ...w, y } : w
                                  ),
                                })
                              }
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {selectedGfx.kind === 'timelineBar' && selectedGfx.timelineBar && (() => {
                const cfg = selectedGfx.timelineBar!;
                const patchTl = (p: Partial<typeof cfg>) =>
                  onUpdateMotionClip(selectedGfx.id, { timelineBar: { ...cfg, ...p } });
                return (
                  <div className="space-y-2 border-t border-[#2a313c] pt-2">
                    <input
                      type="text"
                      value={cfg.heading}
                      disabled={disabled}
                      placeholder="Timeline heading"
                      onChange={(e) => patchTl({ heading: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                    />
                    <div className="space-y-1.5 rounded-[7px] border border-[#2a313c] bg-[#0d0f13] p-2">
                      <div className="flex items-center justify-between text-[11px] font-medium text-[#edf0f5]">
                        <span>Milestones</span>
                        <button
                          type="button"
                          disabled={disabled || cfg.events.length >= 6}
                          onClick={() =>
                            patchTl({
                              events: [
                                ...cfg.events,
                                { dateLabel: `Step ${cfg.events.length + 1}`, label: 'Milestone' },
                              ],
                            })
                          }
                          className="text-[10px] text-[#ffb224] hover:underline"
                        >
                          + Milestone
                        </button>
                      </div>
                      {cfg.events.map((ev, eIdx) => (
                        <div key={eIdx} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={ev.dateLabel}
                            disabled={disabled}
                            placeholder="Date"
                            onChange={(e) =>
                              patchTl({
                                events: cfg.events.map((x, i) =>
                                  i === eIdx ? { ...x, dateLabel: e.target.value } : x
                                ),
                              })
                            }
                            className="w-20 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-[11px] text-[#ffb224] font-mono-tabular"
                          />
                          <input
                            type="text"
                            value={ev.label}
                            disabled={disabled}
                            placeholder="Label"
                            onChange={(e) =>
                              patchTl({
                                events: cfg.events.map((x, i) =>
                                  i === eIdx ? { ...x, label: e.target.value } : x
                                ),
                              })
                            }
                            className="min-w-0 flex-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-1.5 py-1 text-[11px] text-[#edf0f5]"
                          />
                          {cfg.events.length > 1 && (
                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() =>
                                patchTl({ events: cfg.events.filter((_, i) => i !== eIdx) })
                              }
                              className="text-[#8d98a8] hover:text-[#ff8a6b]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {selectedGfx.kind === 'lowerThird' && selectedGfx.lowerThird && (() => {
                const cfg = selectedGfx.lowerThird!;
                const patchLt = (p: Partial<typeof cfg>) =>
                  onUpdateMotionClip(selectedGfx.id, { lowerThird: { ...cfg, ...p } });
                return (
                  <div className="space-y-2 border-t border-[#2a313c] pt-2">
                    <input
                      type="text"
                      value={cfg.headline}
                      disabled={disabled}
                      placeholder="Headline / Name"
                      onChange={(e) => patchLt({ headline: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                    />
                    <input
                      type="text"
                      value={cfg.subheadline}
                      disabled={disabled}
                      placeholder="Subtitle / Role"
                      onChange={(e) => patchLt({ subheadline: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        disabled={disabled}
                        value={cfg.align}
                        onChange={(e) => patchLt({ align: e.target.value as 'left' | 'right' })}
                        className="flex-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                      >
                        <option value="left">Align left</option>
                        <option value="right">Align right</option>
                      </select>
                      <input
                        type="color"
                        value={cfg.accentColor}
                        disabled={disabled}
                        onChange={(e) => patchLt({ accentColor: e.target.value })}
                        className="h-6 w-8 cursor-pointer rounded border border-[#2a313c] bg-transparent"
                      />
                    </div>
                  </div>
                );
              })()}

              {selectedGfx.kind === 'chapterTitle' && selectedGfx.chapterTitle && (() => {
                const cfg = selectedGfx.chapterTitle!;
                const patchCh = (p: Partial<typeof cfg>) =>
                  onUpdateMotionClip(selectedGfx.id, { chapterTitle: { ...cfg, ...p } });
                return (
                  <div className="space-y-2 border-t border-[#2a313c] pt-2">
                    <input
                      type="text"
                      value={cfg.kicker}
                      disabled={disabled}
                      placeholder="Kicker (e.g. CHAPTER 01)"
                      onChange={(e) => patchCh({ kicker: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#ffb224]"
                    />
                    <input
                      type="text"
                      value={cfg.heading}
                      disabled={disabled}
                      placeholder="Chapter heading"
                      onChange={(e) => patchCh({ heading: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                    />
                    <input
                      type="text"
                      value={cfg.subtitle}
                      disabled={disabled}
                      placeholder="Subtitle"
                      onChange={(e) => patchCh({ subtitle: e.target.value })}
                      className="block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        disabled={disabled}
                        value={cfg.background}
                        onChange={(e) =>
                          patchCh({ background: e.target.value as MotionBackgroundKind })
                        }
                        className="flex-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                      >
                        {MOTION_BG_ENTRIES.map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                      <input
                        type="color"
                        value={cfg.accentColor}
                        disabled={disabled}
                        onChange={(e) => patchCh({ accentColor: e.target.value })}
                        className="h-6 w-8 cursor-pointer rounded border border-[#2a313c] bg-transparent"
                      />
                    </div>
                  </div>
                );
              })()}

              {selectedGfx.kind === 'arrowLabel' && selectedGfx.arrowLabel && (() => {
                const cfg = selectedGfx.arrowLabel!;
                const patchArr = (p: Partial<typeof cfg>) =>
                  onUpdateMotionClip(selectedGfx.id, { arrowLabel: { ...cfg, ...p } });
                return (
                  <div className="space-y-2 border-t border-[#2a313c] pt-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={cfg.label}
                        disabled={disabled}
                        placeholder="Callout label"
                        onChange={(e) => patchArr({ label: e.target.value })}
                        className="flex-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5]"
                      />
                      <input
                        type="color"
                        value={cfg.color}
                        disabled={disabled}
                        onChange={(e) => patchArr({ color: e.target.value })}
                        className="h-6 w-8 cursor-pointer rounded border border-[#2a313c] bg-transparent"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <SliderRow
                        label="From X"
                        valueLabel={`${Math.round(cfg.fromX * 100)}%`}
                        min={0.05}
                        max={0.95}
                        step={0.02}
                        value={cfg.fromX}
                        disabled={disabled}
                        onChange={(fromX) => patchArr({ fromX })}
                      />
                      <SliderRow
                        label="From Y"
                        valueLabel={`${Math.round(cfg.fromY * 100)}%`}
                        min={0.05}
                        max={0.95}
                        step={0.02}
                        value={cfg.fromY}
                        disabled={disabled}
                        onChange={(fromY) => patchArr({ fromY })}
                      />
                      <SliderRow
                        label="To X"
                        valueLabel={`${Math.round(cfg.toX * 100)}%`}
                        min={0.05}
                        max={0.95}
                        step={0.02}
                        value={cfg.toX}
                        disabled={disabled}
                        onChange={(toX) => patchArr({ toX })}
                      />
                      <SliderRow
                        label="To Y"
                        valueLabel={`${Math.round(cfg.toY * 100)}%`}
                        min={0.05}
                        max={0.95}
                        step={0.02}
                        value={cfg.toY}
                        disabled={disabled}
                        onChange={(toY) => patchArr({ toY })}
                      />
                    </div>
                    <SliderRow
                      label="Line width"
                      valueLabel={`${cfg.strokeWidth} px`}
                      min={2}
                      max={10}
                      step={0.5}
                      value={cfg.strokeWidth}
                      disabled={disabled}
                      onChange={(strokeWidth) => patchArr({ strokeWidth })}
                    />
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <label className="block text-xs font-medium text-[#8d98a8]">
            Camera movement (default)
            <select
              value={style.motion}
              disabled={disabled}
              onChange={(e) => onUpdateStyle('motion', e.target.value as ZoomMotion)}
              className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
            >
              {CAMERA_PRESET_ENTRIES.map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-medium text-[#8d98a8]">
            Image enters with
            <select
              value={style.allIn}
              disabled={disabled}
              onChange={(e) => onUpdateStyle('allIn', e.target.value as TransitionChoice)}
              className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
            >
              {GLOBAL_TRANSITION_ENTRIES.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-medium text-[#8d98a8]">
            Image leaves with
            <select
              value={style.allOut}
              disabled={disabled}
              onChange={(e) => onUpdateStyle('allOut', e.target.value as TransitionChoice)}
              className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
            >
              {GLOBAL_TRANSITION_ENTRIES.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-medium text-[#8d98a8]">
            Sound on image change
            <select
              value={style.allSfx}
              disabled={disabled}
              onChange={(e) => onUpdateStyle('allSfx', e.target.value)}
              className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
            >
              <option value="">No sound</option>
              {sfxNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              <option value="mix">Mix (different each time)</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-[#8d98a8]">
            Sound volume
            <select
              value={String(style.vol)}
              disabled={disabled}
              onChange={(e) => onUpdateStyle('vol', Number(e.target.value))}
              className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
            >
              <option value="0.15">Very soft</option>
              <option value="0.3">Soft</option>
              <option value="0.6">Strong</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-[#8d98a8]">
            Image timing
            <select
              value={style.mode}
              disabled={disabled}
              onChange={(e) => onUpdateStyle('mode', e.target.value as TimingMode)}
              className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
            >
              <option value="spread">Spread over the SRT</option>
              <option value="line">One per subtitle line</option>
            </select>
          </label>

          {snapshot.hasManualVideoTiming && (
            <button
              type="button"
              disabled={disabled}
              onClick={onResetTimingToSrt}
              className="w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-[11px] text-[#ffb224] hover:border-[#ffb224]"
            >
              Manual edits kept — Reset video timing to SRT
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-[#8d98a8]">
              Video shape
              <select
                value={style.shape}
                disabled={disabled}
                onChange={(e) => onUpdateStyle('shape', e.target.value)}
                className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2 py-1.5 text-xs text-[#edf0f5]"
              >
                {availableShapes.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-[#8d98a8]">
              Frame rate
              <select
                value={String(style.fps)}
                disabled={disabled}
                onChange={(e) => onUpdateStyle('fps', Number(e.target.value) as ExportFps)}
                className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2 py-1.5 text-xs text-[#edf0f5]"
              >
                {FPS_OPTIONS.map((f) => (
                  <option key={f} value={String(f)}>
                    {f} FPS (CFR)
                  </option>
                ))}
              </select>
            </label>
          </div>

          {exportCaps && (!exportCaps.qhd1440Supported || !exportCaps.uhd4kSupported) && (
            <p className="text-[11px] text-[#8d98a8]">
              1440p/4K disabled unless browser WebCodecs H.264 supports them reliably.
            </p>
          )}

          <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-[#edf0f5]">
            <input
              type="checkbox"
              checked={style.showSubs}
              disabled={disabled}
              onChange={(e) => onUpdateStyle('showSubs', e.target.checked)}
              className="accent-[#ffb224]"
            />
            Show subtitles
          </label>

          <button
            type="button"
            onClick={onOpenSubtitleEditor}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-xs font-medium text-[#edf0f5] hover:border-[#ffb224]"
          >
            <Captions className="h-3.5 w-3.5 text-[#ffb224]" />
            Subtitle Editor &amp; Style ({snapshot.cues.length})
          </button>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-[#edf0f5]">
            <input
              type="checkbox"
              checked={style.fill}
              disabled={disabled}
              onChange={(e) => onUpdateStyle('fill', e.target.checked)}
              className="accent-[#ffb224]"
            />
            Crop images to fill
          </label>

          {/* Audio Mix, Ducking, AI SFX & Clipping */}
          {(() => {
            const duck = style.ducking || DEFAULT_DUCKING;
            const updateDuck = (patch: Partial<AudioDuckingSettings>) => {
              onUpdateStyle('ducking', { ...duck, ...patch });
            };
            return (
              <div className="space-y-2 rounded-[8px] border border-[#2a313c] bg-[#0d0f13] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#edf0f5]">
                    <Music className="h-3.5 w-3.5 text-[#ffb224]" />
                    Sound Mix &amp; Ducking
                  </span>
                  <span
                    className={`font-mono-tabular text-[10px] ${
                      headroomReport.clipping ? 'font-bold text-[#ff8a6b]' : 'text-[#8d98a8]'
                    }`}
                  >
                    Peak {headroomReport.peakDb} dBFS
                  </span>
                </div>

                {headroomReport.clipping && (
                  <div className="space-y-1 rounded-[6px] border border-[#ff8a6b]/60 bg-[#ff8a6b]/10 p-2 text-[11px] text-[#ff8a6b]">
                    <div className="flex items-center gap-1 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Clipping warning ({headroomReport.clippedRegions.length} region
                      {headroomReport.clippedRegions.length === 1 ? '' : 's'})
                    </div>
                    <div className="text-[10px] text-[#edf0f5]">
                      First clip @{' '}
                      {(headroomReport.clippedRegions[0]?.startMs / 1000).toFixed(2)}s (
                      {headroomReport.clippedRegions[0]?.peakDb} dBFS)
                    </div>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={onFixAudioClipping}
                      className="mt-1 w-full rounded-[5px] border border-[#ff8a6b] bg-[#161a21] px-2 py-1 text-[10px] font-semibold text-[#ff8a6b] hover:bg-[#ff8a6b]/20"
                    >
                      Reduce mix to safe headroom
                    </button>
                  </div>
                )}

                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#edf0f5]">
                  <input
                    type="checkbox"
                    checked={duck.enabled}
                    disabled={disabled}
                    onChange={(e) => updateDuck({ enabled: e.target.checked })}
                    className="accent-[#ffb224]"
                  />
                  Auto-duck music under voice ({headroomReport.duckActivePercent}% speech)
                </label>

                {duck.enabled && (
                  <div className="space-y-1.5 border-t border-[#2a313c]/70 pt-1.5">
                    <SliderRow
                      label="During narration"
                      valueLabel={`${Math.round(duck.duringNarration * 100)}%`}
                      min={0.05}
                      max={0.28}
                      step={0.01}
                      disabled={disabled}
                      value={duck.duringNarration}
                      onChange={(duringNarration) => updateDuck({ duringNarration })}
                    />
                    <SliderRow
                      label="In pauses"
                      valueLabel={`${Math.round(duck.inPauses * 100)}%`}
                      min={0.15}
                      max={0.55}
                      step={0.01}
                      disabled={disabled}
                      value={duck.inPauses}
                      onChange={(inPauses) => updateDuck({ inPauses })}
                    />
                  </div>
                )}

                <div className="border-t border-[#2a313c]/70 pt-2">
                  <button
                    type="button"
                    onClick={onOpenSfxLibrary}
                    className="inline-flex w-full items-center justify-center gap-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-1.5 text-[11px] font-medium text-[#edf0f5] hover:border-[#8d98a8]"
                  >
                    <Volume2 className="h-3 w-3 text-[#ffb224]" />
                    Sound library
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Stickman & Motion Graphics Card */}
          <div className="space-y-2 rounded-[8px] border border-[#2a313c] bg-[#0d0f13] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#edf0f5]">
                <Layers className="h-3.5 w-3.5 text-violet-300" />
                Stickman &amp; Motion Graphics
              </span>
              <span className="text-[10px] text-[#8d98a8] font-mono-tabular">
                {(snapshot.motionClips || []).length} clips
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenMotionModal}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-[5px] border border-violet-500/60 bg-violet-950/50 px-2 py-1.5 text-[11px] font-medium text-violet-200 hover:border-violet-400"
              >
                <Plus className="h-3 w-3" />
                Open Studio
              </button>

            </div>
          </div>

        </div>
      )}
    </section>
  );
}
