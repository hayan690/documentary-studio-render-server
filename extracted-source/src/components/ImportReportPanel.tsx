import { AlertTriangle, FileCheck2 } from 'lucide-react';
import type { ImportReportData } from '../types/studio';

interface ImportReportPanelProps {
  report: ImportReportData;
  onSelectAudio: (idx: number) => void;
  onSelectMusic: (idx: number) => void;
  onSelectSrt: (idx: number) => void;
  onSelectText: (idx: number) => void;
}

export function ImportReportPanel({
  report,
  onSelectAudio,
  onSelectMusic,
  onSelectSrt,
  onSelectText,
}: ImportReportPanelProps) {
  const unusedAudio = report.auds
    .filter((_, idx) => idx !== report.selectedAudioIdx && idx !== report.selectedMusicIdx)
    .map((a) => `${a.name}: extra audio, not placed on a track yet`);
  const items = [...report.notes, ...unusedAudio];

  return (
    <section className="rounded-[10px] border border-[#2a313c] bg-[#161a21] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#8d98a8] uppercase">
          <FileCheck2 className="h-3.5 w-3.5 text-[#ffb224]" />
          Import report
        </h2>
        <p className="text-xs text-[#8d98a8] font-mono-tabular">
          {report.picsCount} images · {report.auds.length} audio · {report.srts.length} SRT ·{' '}
          {report.texts.length} text
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <label className="block text-xs font-medium text-[#8d98a8]">
          Voiceover (master clock)
          <select
            value={report.selectedAudioIdx}
            onChange={(e) => onSelectAudio(Number(e.target.value))}
            className="mt-1.5 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-2 text-sm text-[#edf0f5] focus-visible:outline-2 focus-visible:outline-[#ffb224]"
          >
            <option value={-1}>None</option>
            {report.auds.map((a, i) => (
              <option key={a.name + i} value={i}>
                {a.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs font-medium text-[#8d98a8]">
          Background music
          <select
            value={report.selectedMusicIdx}
            onChange={(e) => onSelectMusic(Number(e.target.value))}
            className="mt-1.5 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-2 text-sm text-[#edf0f5] focus-visible:outline-2 focus-visible:outline-[#ffb224]"
          >
            <option value={-1}>None</option>
            {report.auds.map((a, i) => (
              <option key={a.name + i} value={i}>
                {a.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs font-medium text-[#8d98a8]">
          Subtitles
          <select
            value={report.selectedSrtIdx}
            onChange={(e) => onSelectSrt(Number(e.target.value))}
            className="mt-1.5 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-2 text-sm text-[#edf0f5] focus-visible:outline-2 focus-visible:outline-[#ffb224]"
          >
            <option value={-1}>None</option>
            {report.srts.map((s, i) => (
              <option key={s.name + i} value={i}>
                {s.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs font-medium text-[#8d98a8]">
          Prompts file
          <select
            value={report.selectedTextIdx}
            onChange={(e) => onSelectText(Number(e.target.value))}
            className="mt-1.5 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-2 text-sm text-[#edf0f5] focus-visible:outline-2 focus-visible:outline-[#ffb224]"
          >
            <option value={-1}>None</option>
            {report.texts.map((t, i) => (
              <option key={t.name + i} value={i}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {items.length > 0 && (
        <div className="mt-3 border-t border-[#2a313c] pt-3">
          <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#ff8a6b]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {items.length} item(s) to check
          </p>
          <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-xs text-[#8d98a8] break-words">
            {items.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
