import { useState } from 'react';
import { Download, Play, Plus, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import type {
  Cue,
  SubtitleAnimation,
  SubtitlePosition,
  SubtitleStyle,
  SubtitleWordHighlight,
} from '../types/studio';
import { DEFAULT_SUBTITLE_STYLE } from '../lib/renderer';
import { formatSecDisplay, nextCueId } from '../lib/srt';

interface SubtitleEditorModalProps {
  open: boolean;
  cues: Cue[];
  subtitleStyle: SubtitleStyle;
  playheadMs: number;
  disabled: boolean;
  onClose: () => void;
  onUpdateCue: (id: string, patch: Partial<Cue>) => void;
  onAddCue: (cue: Cue) => void;
  onDeleteCue: (id: string) => void;
  onShiftAllCues: (deltaMs: number) => void;
  onImportSrt: (file: File) => void;
  onExportSrt: () => void;
  onUpdateSubtitleStyle: (patch: Partial<SubtitleStyle>) => void;
  onResetSubtitleStyle: () => void;
  onJumpToMs: (ms: number) => void;
}

const FONT_OPTIONS = [
  'Plus Jakarta Sans',
  'Inter',
  'Space Grotesk',
  'Georgia',
  'Playfair Display',
  'JetBrains Mono',
];

export function SubtitleEditorModal({
  open,
  cues,
  subtitleStyle,
  playheadMs,
  disabled,
  onClose,
  onUpdateCue,
  onAddCue,
  onDeleteCue,
  onShiftAllCues,
  onImportSrt,
  onExportSrt,
  onUpdateSubtitleStyle,
  onResetSubtitleStyle,
  onJumpToMs,
}: SubtitleEditorModalProps) {
  const [shiftMsInput, setShiftMsInput] = useState<string>('0');
  const [tab, setTab] = useState<'cues' | 'style'>('cues');

  if (!open) return null;

  const s = subtitleStyle || DEFAULT_SUBTITLE_STYLE;

  const handleAddCueAtPlayhead = () => {
    const startMs = Math.max(0, Math.round(playheadMs));
    onAddCue({
      id: nextCueId(),
      startMs,
      endMs: startMs + 2500,
      text: 'New subtitle line',
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="flex max-h-[90vh] w-full max-w-[1040px] flex-col rounded-[12px] border border-[#2a313c] bg-[#161a21] text-[#edf0f5] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2a313c] px-4 py-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-bold text-[#edf0f5]">Subtitle Editor &amp; Styler</h2>
            <div className="inline-flex rounded-[6px] bg-[#0d0f13] p-0.5">
              <button
                type="button"
                onClick={() => setTab('cues')}
                className={`rounded-[5px] px-3 py-1 text-xs font-medium ${
                  tab === 'cues' ? 'bg-[#1f252e] text-[#edf0f5]' : 'text-[#8d98a8]'
                }`}
              >
                Lines &amp; Timing ({cues.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('style')}
                className={`rounded-[5px] px-3 py-1 text-xs font-medium ${
                  tab === 'style' ? 'bg-[#1f252e] text-[#edf0f5]' : 'text-[#8d98a8]'
                }`}
              >
                Font, Style &amp; Animation
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8]">
              <Upload className="h-3.5 w-3.5" />
              Import .srt
              <input
                type="file"
                accept=".srt,text/plain"
                disabled={disabled}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportSrt(f);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
            <button
              type="button"
              disabled={cues.length === 0}
              onClick={onExportSrt}
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#ffb224] bg-[#ffb224] px-3 py-1.5 text-xs font-bold text-[#1a1200] hover:bg-[#ffc14a] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export .srt
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-[6px] border border-[#2a313c] bg-[#1f252e] p-1.5 text-[#8d98a8] hover:text-[#edf0f5]"
              aria-label="Close subtitle editor"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'cues' ? (
            <div className="space-y-3">
              {/* Batch tools */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#2a313c] bg-[#0d0f13] px-3 py-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={handleAddCueAtPlayhead}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#ffb224] bg-[#ffb224]/15 px-3 py-1 text-xs font-medium text-[#ffb224] hover:bg-[#ffb224]/25 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add line at {(playheadMs / 1000).toFixed(2)}s
                </button>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[#8d98a8]">Shift all lines (ms):</span>
                  <button
                    type="button"
                    disabled={disabled || cues.length === 0}
                    onClick={() => onShiftAllCues(-100)}
                    className="rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 font-mono-tabular text-[11px] hover:border-[#8d98a8] disabled:opacity-40"
                  >
                    -100 ms
                  </button>
                  <button
                    type="button"
                    disabled={disabled || cues.length === 0}
                    onClick={() => onShiftAllCues(100)}
                    className="rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 font-mono-tabular text-[11px] hover:border-[#8d98a8] disabled:opacity-40"
                  >
                    +100 ms
                  </button>
                  <input
                    type="number"
                    step={50}
                    value={shiftMsInput}
                    disabled={disabled || cues.length === 0}
                    onChange={(e) => setShiftMsInput(e.target.value)}
                    className="w-20 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 font-mono-tabular text-[11px] text-[#edf0f5]"
                  />
                  <button
                    type="button"
                    disabled={disabled || cues.length === 0}
                    onClick={() => {
                      const d = Math.round(Number(shiftMsInput));
                      if (Number.isFinite(d) && d !== 0) {
                        onShiftAllCues(d);
                        setShiftMsInput('0');
                      }
                    }}
                    className="rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-[11px] font-medium hover:border-[#ffb224] disabled:opacity-40"
                  >
                    Apply shift
                  </button>
                </div>
              </div>

              {/* Cue table */}
              {cues.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#8d98a8]">
                  No subtitles yet. Import an .srt file or click &quot;Add line&quot; above.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-[8px] border border-[#2a313c]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-[#0d0f13] text-[11px] text-[#8d98a8] uppercase">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Start (s)</th>
                        <th className="px-3 py-2">End (s)</th>
                        <th className="px-3 py-2">Dur</th>
                        <th className="px-3 py-2">Subtitle text</th>
                        <th className="px-3 py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2a313c]">
                      {cues.map((c, idx) => (
                        <tr key={c.id} className="hover:bg-[#1f252e]/60">
                          <td className="px-3 py-2 font-mono-tabular text-[#8d98a8]">{idx + 1}</td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              step="0.05"
                              min={0}
                              disabled={disabled}
                              value={formatSecDisplay(c.startMs)}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (Number.isFinite(n) && n >= 0) {
                                  const ms = Math.round(n * 1000);
                                  onUpdateCue(c.id, {
                                    startMs: ms,
                                    endMs: Math.max(ms + 100, c.endMs),
                                  });
                                }
                              }}
                              className="w-20 rounded-[5px] border border-[#2a313c] bg-[#0d0f13] px-2 py-1 font-mono-tabular text-xs"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              step="0.05"
                              min={0.1}
                              disabled={disabled}
                              value={formatSecDisplay(c.endMs)}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (Number.isFinite(n) && n > 0) {
                                  onUpdateCue(c.id, {
                                    endMs: Math.max(c.startMs + 100, Math.round(n * 1000)),
                                  });
                                }
                              }}
                              className="w-20 rounded-[5px] border border-[#2a313c] bg-[#0d0f13] px-2 py-1 font-mono-tabular text-xs"
                            />
                          </td>
                          <td className="px-3 py-2 font-mono-tabular text-[11px] text-[#8d98a8]">
                            {((c.endMs - c.startMs) / 1000).toFixed(2)}s
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text"
                              disabled={disabled}
                              value={c.text}
                              onChange={(e) => onUpdateCue(c.id, { text: e.target.value })}
                              className="w-full min-w-[240px] rounded-[5px] border border-[#2a313c] bg-[#0d0f13] px-2.5 py-1 text-xs text-[#edf0f5]"
                            />
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onJumpToMs(c.startMs)}
                              title="Jump playhead to line"
                              className="mr-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] p-1 text-[#8d98a8] hover:text-[#edf0f5]"
                            >
                              <Play className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() => onDeleteCue(c.id)}
                              title="Delete line"
                              className="rounded-[5px] border border-[#2a313c] bg-[#1f252e] p-1 text-[#8d98a8] hover:border-[#ff8a6b] hover:text-[#ff8a6b] disabled:opacity-40"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Typography & Colors */}
              <div className="space-y-3 rounded-[9px] border border-[#2a313c] bg-[#0d0f13] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#edf0f5]">
                    Typography &amp; Colours
                  </span>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={onResetSubtitleStyle}
                    className="inline-flex items-center gap-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-[11px] text-[#8d98a8] hover:text-[#edf0f5]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset style
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Font family
                    <select
                      value={s.fontFamily}
                      disabled={disabled}
                      onChange={(e) => onUpdateSubtitleStyle({ fontFamily: e.target.value })}
                      className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1.5 text-xs text-[#edf0f5]"
                    >
                      {FONT_OPTIONS.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Font weight
                    <select
                      value={s.fontWeight}
                      disabled={disabled}
                      onChange={(e) =>
                        onUpdateSubtitleStyle({
                          fontWeight: e.target.value as SubtitleStyle['fontWeight'],
                        })
                      }
                      className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1.5 text-xs text-[#edf0f5]"
                    >
                      <option value="600">Semibold (600)</option>
                      <option value="700">Bold (700)</option>
                      <option value="800">Extra Bold (800)</option>
                    </select>
                  </label>
                </div>

                <label className="block text-[11px] font-medium text-[#8d98a8]">
                  Font size ({s.fontSize}px at 720p)
                  <input
                    type="range"
                    min={20}
                    max={76}
                    step={2}
                    disabled={disabled}
                    value={s.fontSize}
                    onChange={(e) =>
                      onUpdateSubtitleStyle({ fontSize: Number(e.target.value) })
                    }
                    className="mt-1 block w-full accent-[#ffb224]"
                  />
                </label>

                <div className="grid grid-cols-3 gap-2">
                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Text colour
                    <input
                      type="color"
                      disabled={disabled}
                      value={s.color}
                      onChange={(e) => onUpdateSubtitleStyle({ color: e.target.value })}
                      className="mt-1 block h-8 w-full cursor-pointer rounded-[6px] border border-[#2a313c] bg-[#1f252e] p-0.5"
                    />
                  </label>

                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Outline colour
                    <input
                      type="color"
                      disabled={disabled}
                      value={s.outlineColor}
                      onChange={(e) => onUpdateSubtitleStyle({ outlineColor: e.target.value })}
                      className="mt-1 block h-8 w-full cursor-pointer rounded-[6px] border border-[#2a313c] bg-[#1f252e] p-0.5"
                    />
                  </label>

                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Highlight colour
                    <input
                      type="color"
                      disabled={disabled}
                      value={s.highlightColor}
                      onChange={(e) => onUpdateSubtitleStyle({ highlightColor: e.target.value })}
                      className="mt-1 block h-8 w-full cursor-pointer rounded-[6px] border border-[#2a313c] bg-[#1f252e] p-0.5"
                    />
                  </label>
                </div>

                <label className="block text-[11px] font-medium text-[#8d98a8]">
                  Outline width ({s.outlineWidth}px)
                  <input
                    type="range"
                    min={0}
                    max={14}
                    step={1}
                    disabled={disabled}
                    value={s.outlineWidth}
                    onChange={(e) =>
                      onUpdateSubtitleStyle({ outlineWidth: Number(e.target.value) })
                    }
                    className="mt-1 block w-full accent-[#ffb224]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Shadow blur ({s.shadowBlur}px)
                    <input
                      type="range"
                      min={0}
                      max={20}
                      step={1}
                      disabled={disabled}
                      value={s.shadowBlur}
                      onChange={(e) =>
                        onUpdateSubtitleStyle({ shadowBlur: Number(e.target.value) })
                      }
                      className="mt-1 block w-full accent-[#ffb224]"
                    />
                  </label>

                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Shadow Y ({s.shadowOffsetY}px)
                    <input
                      type="range"
                      min={0}
                      max={10}
                      step={1}
                      disabled={disabled}
                      value={s.shadowOffsetY}
                      onChange={(e) =>
                        onUpdateSubtitleStyle({ shadowOffsetY: Number(e.target.value) })
                      }
                      className="mt-1 block w-full accent-[#ffb224]"
                    />
                  </label>
                </div>
              </div>

              {/* Box, Position, Animation, Word Highlight */}
              <div className="space-y-3 rounded-[9px] border border-[#2a313c] bg-[#0d0f13] p-3.5">
                <span className="block text-xs font-semibold text-[#edf0f5]">
                  Box, Position &amp; Word Highlighting
                </span>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Box background colour
                    <input
                      type="color"
                      disabled={disabled}
                      value={s.backgroundColor}
                      onChange={(e) =>
                        onUpdateSubtitleStyle({ backgroundColor: e.target.value })
                      }
                      className="mt-1 block h-8 w-full cursor-pointer rounded-[6px] border border-[#2a313c] bg-[#1f252e] p-0.5"
                    />
                  </label>

                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Box opacity ({Math.round(s.backgroundOpacity * 100)}%)
                    <input
                      type="range"
                      min={0}
                      max={0.95}
                      step={0.05}
                      disabled={disabled}
                      value={s.backgroundOpacity}
                      onChange={(e) =>
                        onUpdateSubtitleStyle({ backgroundOpacity: Number(e.target.value) })
                      }
                      className="mt-2 block w-full accent-[#ffb224]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Position
                    <select
                      value={s.position}
                      disabled={disabled}
                      onChange={(e) =>
                        onUpdateSubtitleStyle({ position: e.target.value as SubtitlePosition })
                      }
                      className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1.5 text-xs text-[#edf0f5]"
                    >
                      <option value="bottom">Bottom</option>
                      <option value="middle">Center / Middle</option>
                      <option value="top">Top</option>
                    </select>
                  </label>

                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Edge margin ({s.marginY}%)
                    <input
                      type="range"
                      min={4}
                      max={30}
                      step={1}
                      disabled={disabled}
                      value={s.marginY}
                      onChange={(e) =>
                        onUpdateSubtitleStyle({ marginY: Number(e.target.value) })
                      }
                      className="mt-2 block w-full accent-[#ffb224]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Entrance animation
                    <select
                      value={s.animation}
                      disabled={disabled}
                      onChange={(e) =>
                        onUpdateSubtitleStyle({ animation: e.target.value as SubtitleAnimation })
                      }
                      className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1.5 text-xs text-[#edf0f5]"
                    >
                      <option value="none">None (instant cut)</option>
                      <option value="fade">Smooth fade</option>
                      <option value="pop">Subtle pop scale</option>
                      <option value="slideUp">Slide up</option>
                    </select>
                  </label>

                  <label className="block text-[11px] font-medium text-[#8d98a8]">
                    Word highlighting
                    <select
                      value={s.wordHighlight}
                      disabled={disabled}
                      onChange={(e) =>
                        onUpdateSubtitleStyle({
                          wordHighlight: e.target.value as SubtitleWordHighlight,
                        })
                      }
                      className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1.5 text-xs text-[#edf0f5]"
                    >
                      <option value="none">Off</option>
                      <option value="highlight">Active word spotlight</option>
                      <option value="karaoke">Cumulative word fill</option>
                    </select>
                  </label>
                </div>

                {s.wordHighlight !== 'none' && (
                  <p className="rounded-[6px] border border-[#ffb224]/40 bg-[#2d2410] p-2.5 text-[11px] text-[#edf0f5]">
                    <strong>Estimated timing notice:</strong> Standard .srt files only include
                    line-level start/end timestamps, so word highlighting estimates each word&apos;s
                    timing proportionally across the line duration.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
