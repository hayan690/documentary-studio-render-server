import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Film,
  Layers,
  Plus,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { Cue, MotionGraphicClip, MotionGraphicKind } from '../types/studio';
import {
  createDefaultMotionClip,
  drawMotionGraphicsFrame,
  MOTION_KIND_LABELS,
} from '../lib/motionGraphics';

export interface AiGfxState {
  running: boolean;
  done: number;
  total: number;
  message: string;
  isError: boolean;
}

interface TemplateOption {
  id: string;
  label: string;
  kind: MotionGraphicKind;
  preset?: 'losingMoney' | 'default';
  description: string;
  unverifiedNote?: string;
}

const TEMPLATES: TemplateOption[] = [
  {
    id: 'losingMoney',
    label: 'Worried Businessman (Losing Money)',
    kind: 'stickman',
    preset: 'losingMoney',
    description: 'Animated worried stickman with tie, open wallet, flying dollar bills, and falling chart.',
  },
  {
    id: 'stickman',
    label: 'Presenter Stickman',
    kind: 'stickman',
    preset: 'default',
    description: 'Transparent overlay presenter stickman with glowing lightbulb idea prop.',
  },
  {
    id: 'lowerThird',
    label: 'Lower Third Title',
    kind: 'lowerThird',
    description: 'Clean documentary interviewee name and title banner.',
  },
  {
    id: 'chapterTitle',
    label: 'Chapter Title Card',
    kind: 'chapterTitle',
    description: 'Full-frame documentary section heading with animated accent bar.',
  },
  {
    id: 'arrowLabel',
    label: 'Callout Arrow & Label',
    kind: 'arrowLabel',
    description: 'Curved animated pointer highlighting any area on a photo or frame.',
  },
  {
    id: 'chart',
    label: 'Animated Bar / Line Chart',
    kind: 'chart',
    description: 'Editable comparison bar or line graph.',
    unverifiedNote: 'Sample numbers start flagged as Unverified until you enter your own figures.',
  },
  {
    id: 'counter',
    label: 'Animated Number Counter',
    kind: 'counter',
    description: 'Big rolling figure counter with prefix, suffix, and subtext.',
    unverifiedNote: 'Sample count starts flagged as Unverified until you confirm your statistic.',
  },
  {
    id: 'timelineBar',
    label: 'Milestone Timeline',
    kind: 'timelineBar',
    description: 'Horizontal progress line with editable date and event markers.',
    unverifiedNote: 'Milestone dates start flagged as Unverified until updated.',
  },
  {
    id: 'mapRoute',
    label: 'Schematic Route Map',
    kind: 'mapRoute',
    description: 'Animated point-to-point route diagram on a coordinate grid (never draws political borders).',
    unverifiedNote: 'Marked schematic/unverified until you confirm route labels.',
  },
];

interface MotionGraphicsModalProps {
  open: boolean;
  playheadMs: number;
  cues: Cue[];
  motionClipsCount: number;
  disabled: boolean;
  onClose: () => void;
  onInsertClip: (clip: MotionGraphicClip) => void;
}

export function MotionGraphicsModal({
  open,
  playheadMs,
  cues,
  motionClipsCount,
  disabled,
  onClose,
  onInsertClip,
}: MotionGraphicsModalProps) {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('losingMoney');
  const [durationSec, setDurationSec] = useState<number>(3.5);
  const [verifiedNotes, setVerifiedNotes] = useState<string>('');
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const selectedTemplate = useMemo(
    () => TEMPLATES.find((t) => t.id === selectedTemplateId) || TEMPLATES[0],
    [selectedTemplateId]
  );

  // Live animated mini-preview inside modal
  useEffect(() => {
    if (!open) return;
    const cv = previewCanvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    const previewClip = createDefaultMotionClip(
      selectedTemplate.kind,
      0,
      Math.round(durationSec * 1000),
      selectedTemplate.preset
    );
    const clipLen = Math.max(1000, previewClip.endMs - previewClip.startMs);
    let rafId = 0;
    const tStart = performance.now();

    const tick = (now: number) => {
      const localMs = (now - tStart) % clipLen;
      ctx.fillStyle = '#090b0f';
      ctx.fillRect(0, 0, cv.width, cv.height);
      // Checkerboard hint for transparent overlays
      ctx.fillStyle = '#11151d';
      const sz = 24;
      for (let y = 0; y < cv.height; y += sz) {
        for (let x = ((y / sz) % 2) * sz; x < cv.width; x += sz * 2) {
          ctx.fillRect(x, y, sz, sz);
        }
      }
      drawMotionGraphicsFrame({
        ctx,
        width: cv.width,
        height: cv.height,
        timeMs: localMs,
        clips: [previewClip],
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [open, selectedTemplate, durationSec]);

  if (!open) return null;

  const handleInsertSelected = () => {
    const startMs = Math.max(0, Math.round(playheadMs));
    const endMs = startMs + Math.max(800, Math.round(durationSec * 1000));
    const clip = createDefaultMotionClip(
      selectedTemplate.kind,
      startMs,
      endMs,
      selectedTemplate.preset
    );
    onInsertClip(clip);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Stickman and Motion Graphics Studio"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[12px] border border-[#2a313c] bg-[#161a21] text-[#edf0f5] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#2a313c] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Layers className="h-4 w-4 text-violet-300" />
            <h2 className="text-sm font-bold">Stickman &amp; Motion Graphics Studio</h2>
            <span className="text-xs text-[#8d98a8] font-mono-tabular">
              ({motionClipsCount} on timeline)
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close motion graphics studio"
            className="rounded-[6px] p-1 text-[#8d98a8] hover:bg-[#1f252e] hover:text-[#edf0f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 lg:grid-cols-1">
          {/* Left: Template Picker & Live Animated Preview */}
          <div className="space-y-3.5">
            <div>
              <h3 className="mb-2 text-xs font-semibold tracking-wider text-[#8d98a8] uppercase">
                1. Live Vector Preview &amp; Templates
              </h3>
              <div className="overflow-hidden rounded-[8px] border border-[#2a313c] bg-[#090b0f]">
                <canvas
                  ref={previewCanvasRef}
                  width={640}
                  height={360}
                  className="block aspect-video w-full"
                />
              </div>
              <p className="mt-1.5 text-xs text-[#8d98a8]">{selectedTemplate.description}</p>
              {selectedTemplate.unverifiedNote && (
                <div className="mt-1.5 flex items-center gap-1.5 rounded-[6px] border border-amber-500/40 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{selectedTemplate.unverifiedNote}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {TEMPLATES.map((tpl) => {
                const active = tpl.id === selectedTemplateId;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedTemplateId(tpl.id)}
                    className={`rounded-[7px] border px-2.5 py-2 text-left transition-colors ${
                      active
                        ? 'border-[#ffb224] bg-[#2d2410]/60 text-[#edf0f5]'
                        : 'border-[#2a313c] bg-[#1f252e] text-[#cbd5e1] hover:border-[#8d98a8]'
                    }`}
                  >
                    <div className="truncate text-xs font-semibold">{tpl.label}</div>
                    <div className="text-[10px] text-[#8d98a8]">
                      {MOTION_KIND_LABELS[tpl.kind]}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#2a313c] bg-[#0d0f13] p-3">
              <label className="flex items-center gap-2 text-xs text-[#8d98a8]">
                Duration (s)
                <input
                  type="number"
                  min={0.5}
                  max={30}
                  step={0.5}
                  value={durationSec}
                  onChange={(e) =>
                    setDurationSec(Math.max(0.5, Math.min(30, Number(e.target.value) || 3)))
                  }
                  className="w-20 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5] font-mono-tabular"
                />
              </label>

              <button
                type="button"
                disabled={disabled}
                onClick={handleInsertSelected}
                className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#ffb224] bg-[#ffb224] px-3.5 py-1.5 text-xs font-bold text-[#1a1200] hover:bg-[#ffc14a] disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Insert at Playhead ({(playheadMs / 1000).toFixed(2)}s)
              </button>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
