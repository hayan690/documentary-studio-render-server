import { useEffect, useState } from 'react';
import type { Cue, TimelineClip, TransitionId } from '../types/studio';
import { TRANSITIONS } from '../lib/renderer';
import { formatSecDisplay } from '../lib/srt';

interface TimelineTableProps {
  clips: TimelineClip[];
  cues: Cue[];
  totalDurationMs: number;
  sfxNames: string[];
  busy: boolean;
  onChangeStartMs: (clipId: string, nextMs: number) => void;
  onChangeClipProp: (clipId: string, key: 'in' | 'out' | 'sfx', value: string) => void;
  onReplaceClipImage: (imgId: string, file: File) => void;
}

const transitionEntries = Object.entries(TRANSITIONS) as Array<[TransitionId, string]>;

function MsSecondsInput({
  valueMs,
  disabled,
  ariaLabel,
  onCommitMs,
}: {
  valueMs: number;
  disabled: boolean;
  ariaLabel: string;
  onCommitMs: (nextMs: number) => void;
}) {
  const [draft, setDraft] = useState<string>(() => formatSecDisplay(valueMs));

  useEffect(() => {
    setDraft(formatSecDisplay(valueMs));
  }, [valueMs]);

  const commit = () => {
    const parsed = Number(draft);
    if (Number.isFinite(parsed) && parsed >= 0) {
      onCommitMs(Math.round(parsed * 1000));
    } else {
      setDraft(formatSecDisplay(valueMs));
    }
  };

  return (
    <div className="flex flex-col gap-0.5">
      <input
        type="number"
        step="0.01"
        min={0}
        value={draft}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit();
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="w-24 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[#ffb224]"
      />
      <span className="text-[10px] text-[#8d98a8]">{valueMs} ms</span>
    </div>
  );
}

export function TimelineTable({
  clips,
  cues,
  totalDurationMs,
  sfxNames,
  busy,
  onChangeStartMs,
  onChangeClipProp,
  onReplaceClipImage,
}: TimelineTableProps) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[#8d98a8] font-mono-tabular">
        <span>
          {clips.length} video clips · {(totalDurationMs / 1000).toFixed(3)} s ({totalDurationMs} ms)
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs font-mono-tabular">
          <thead>
            <tr className="border-b border-[#2a313c] text-[11px] font-semibold text-[#8d98a8]">
              <th className="py-2 pr-3">Image</th>
              <th className="py-2 pr-3">Starts (s)</th>
              <th className="py-2 pr-3">Subtitle</th>
              <th className="py-2 pr-3">Enters</th>
              <th className="py-2 pr-3">Leaves</th>
              <th className="py-2">Sound</th>
            </tr>
          </thead>
          <tbody>
            {clips.map((c, i) => {
              const subText =
                cues
                  .filter((q) => q.startMs < c.endMs - 10 && q.endMs > c.tMs + 10)
                  .map((q) => q.text)
                  .join(' ')
                  .slice(0, 90) || '—';

              return (
                <tr key={c.id} className="border-b border-[#2a313c]/70">
                  <td className="py-2 pr-3">
                    <label className="relative block w-[72px] cursor-pointer overflow-hidden rounded-[5px] focus-within:outline-2 focus-within:outline-[#ffb224]">
                      <img
                        src={c.img.thumb}
                        alt={c.img.name}
                        className="block h-[44px] w-[72px] object-cover"
                      />
                      <input
                        type="file"
                        accept="image/*"
                        disabled={busy}
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) onReplaceClipImage(c.img.id, file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </td>
                  <td className="py-2 pr-3">
                    <MsSecondsInput
                      valueMs={c.tMs}
                      disabled={busy || i === 0}
                      ariaLabel={`Start time of image ${i + 1}`}
                      onCommitMs={(nextMs) => onChangeStartMs(c.id, nextMs)}
                    />
                  </td>
                  <td className="min-w-[180px] py-2 pr-3 font-sans text-[#8d98a8]">{subText}</td>
                  <td className="py-2 pr-3">
                    <select
                      value={c.in}
                      disabled={busy}
                      aria-label={`in for image ${i + 1}`}
                      onChange={(e) => onChangeClipProp(c.id, 'in', e.target.value)}
                      className="rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 font-sans text-xs text-[#edf0f5] focus-visible:outline-2 focus-visible:outline-[#ffb224]"
                    >
                      {transitionEntries.map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 pr-3">
                    <select
                      value={c.out}
                      disabled={busy}
                      aria-label={`out for image ${i + 1}`}
                      onChange={(e) => onChangeClipProp(c.id, 'out', e.target.value)}
                      className="rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 font-sans text-xs text-[#edf0f5] focus-visible:outline-2 focus-visible:outline-[#ffb224]"
                    >
                      {transitionEntries.map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2">
                    <select
                      value={c.sfx}
                      disabled={busy}
                      aria-label={`sfx for image ${i + 1}`}
                      onChange={(e) => onChangeClipProp(c.id, 'sfx', e.target.value)}
                      className="rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 font-sans text-xs text-[#edf0f5] focus-visible:outline-2 focus-visible:outline-[#ffb224]"
                    >
                      <option value="">No sound</option>
                      {sfxNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
