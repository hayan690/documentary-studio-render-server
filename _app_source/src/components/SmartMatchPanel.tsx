import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import type { AiBatchState, Cue, ImageAsset } from '../types/studio';
import { computeRenamedFilenames, getOrderedMatchedImages, parsePrompts } from '../lib/srt';

interface SmartMatchPanelProps {
  sample: boolean;
  images: ImageAsset[];
  cues: Cue[];
  promptsText: string;
  statusMessage: string;
  statusIsError: boolean;
  busy: boolean;
  onPromptsChange: (text: string) => void;
  onUploadPromptsFile: (file: File) => void;
  onMatchByNumber: () => void;
  onApplyToTimeline: () => void;
  onDownloadRenamed: () => void;
  onReplaceImage: (imgId: string, file: File) => void;
  onManualEditMatch: (imgId: string, field: 'prompt' | 'cue', value: number | null) => void;
}

type TableFilter = 'all' | 'flagged' | 'matched';

export function SmartMatchPanel({
  sample,
  images,
  cues,
  promptsText,
  statusMessage,
  statusIsError,
  busy,
  onPromptsChange,
  onUploadPromptsFile,
  onMatchByNumber,
  onApplyToTimeline,
  onDownloadRenamed,
  onReplaceImage,
  onManualEditMatch,
}: SmartMatchPanelProps) {
  const [filter, setFilter] = useState<TableFilter>('all');

  const showTable = !sample && images.length > 0;
  const parsedPrompts = useMemo(() => parsePrompts(promptsText), [promptsText]);
  const orderedMatched = useMemo(() => getOrderedMatchedImages(images, cues), [images, cues]);
  const renamedMap = useMemo(() => computeRenamedFilenames(images, cues), [images, cues]);

  const stats = useMemo(() => {
    let matchedCount = 0;
    let doubtfulCount = 0;
    let unmatchedCount = 0;
    let untouchedCount = 0;

    for (const m of images) {
      const hasValidCue = m.cue !== null && Boolean(cues[m.cue - 1]);
      if (!m.by) {
        untouchedCount++;
      } else if (!hasValidCue) {
        unmatchedCount++;
      } else if (m.by === 'ai' && (m.conf ?? 0) < 65) {
        doubtfulCount++;
        matchedCount++;
      } else {
        matchedCount++;
      }
    }
    return {
      matchedCount,
      doubtfulCount,
      unmatchedCount,
      untouchedCount,
      flaggedCount: doubtfulCount + unmatchedCount,
      hasResumable: untouchedCount > 0 && (matchedCount > 0 || unmatchedCount > 0),
    };
  }, [images, cues]);

  const filteredImages = useMemo(() => {
    if (filter === 'all') return images;
    return images.filter((m) => {
      const ok = m.cue !== null && Boolean(cues[m.cue - 1]);
      const isDoubtful = m.by === 'ai' && (m.conf ?? 0) < 65;
      if (filter === 'flagged') {
        return !m.by || !ok || isDoubtful;
      }
      return ok && !isDoubtful;
    });
  }, [images, cues, filter]);

  const canApplyOrZip = showTable && orderedMatched.length > 0 && !busy;

  return (
    <section className="rounded-[10px] border border-[#2a313c] bg-[#161a21] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wider text-[#8d98a8] uppercase">
          Match and rename images
        </h2>
        {showTable && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#8d98a8] font-mono-tabular">
            <span>{parsedPrompts.length} prompts</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#edf0f5]">
              {orderedMatched.length}/{images.length} matched
            </span>
            {stats.flaggedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#ff8a6b]">{stats.flaggedCount} flagged</span>
              </>
            )}
          </div>
        )}
      </div>

      <label className="block text-xs font-medium text-[#8d98a8]">
        Image prompts, numbered (paste here, or choose a .txt file)
        <textarea
          value={promptsText}
          disabled={busy}
          onChange={(e) => onPromptsChange(e.target.value)}
          placeholder={'1. A samurai village at sunrise\n2. A wooden ship in a storm'}
          className="mt-1.5 min-h-[76px] w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-2 text-sm text-[#edf0f5] placeholder:text-[#8d98a8]/60 focus-visible:outline-2 focus-visible:outline-[#ffb224] disabled:opacity-40"
        />
      </label>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8] focus-within:outline-2 focus-within:outline-[#ffb224]">
          <Upload className="h-3.5 w-3.5 text-[#8d98a8]" />
          <span>Load prompts .txt</span>
          <input
            type="file"
            accept=".txt,.md,text/plain"
            disabled={busy}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadPromptsFile(file);
              e.target.value = '';
            }}
          />
        </label>

        <button
          type="button"
          disabled={busy}
          onClick={onMatchByNumber}
          className="rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          Match by file numbers (1, 2, 3…)
        </button>

        <button
          type="button"
          disabled={!canApplyOrZip}
          onClick={onApplyToTimeline}
          className="rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          Apply to timeline
        </button>

        <button
          type="button"
          disabled={!canApplyOrZip}
          onClick={onDownloadRenamed}
          className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          Download renamed images
        </button>
      </div>

      {(
        <p className={`mt-2.5 text-xs ${statusIsError ? 'text-[#ff8a6b]' : 'text-[#8d98a8]'}`}>
          {statusMessage}
        </p>
      )}

      {showTable && (
        <div className="mt-3 border-t border-[#2a313c] pt-3">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-[7px] bg-[#0d0f13] p-1">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`rounded-[5px] px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === 'all'
                    ? 'bg-[#1f252e] text-[#edf0f5]'
                    : 'text-[#8d98a8] hover:text-[#edf0f5]'
                }`}
              >
                All ({images.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('flagged')}
                className={`rounded-[5px] px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === 'flagged'
                    ? 'bg-[#1f252e] text-[#ff8a6b]'
                    : 'text-[#8d98a8] hover:text-[#edf0f5]'
                }`}
              >
                Needs review ({stats.flaggedCount + stats.untouchedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilter('matched')}
                className={`rounded-[5px] px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === 'matched'
                    ? 'bg-[#1f252e] text-[#edf0f5]'
                    : 'text-[#8d98a8] hover:text-[#edf0f5]'
                }`}
              >
                Confident ({Math.max(0, stats.matchedCount - stats.doubtfulCount)})
              </button>
            </div>
            <p className="text-xs text-[#8d98a8]">
              Unmatched images are never placed on the timeline automatically.
            </p>
          </div>

          <div className="max-h-[420px] overflow-auto">
            <table className="w-full border-collapse text-left text-xs font-mono-tabular">
              <thead className="sticky top-0 z-10 bg-[#161a21]">
                <tr className="border-b border-[#2a313c] text-[11px] font-semibold text-[#8d98a8]">
                  <th className="py-2 pr-3">Image (click to replace)</th>
                  <th className="py-2 pr-3">Current name</th>
                  <th className="py-2 pr-3">Prompt no.</th>
                  <th className="py-2 pr-3">SRT line no.</th>
                  <th className="py-2 pr-3">Match & confidence</th>
                  <th className="py-2">New name</th>
                </tr>
              </thead>
              <tbody>
                {filteredImages.map((m) => {
                  const matchedCue = m.cue !== null ? cues[m.cue - 1] : undefined;
                  const isOk = Boolean(matchedCue);
                  const isDoubtful = m.by === 'ai' && (m.conf ?? 0) < 65;
                  const isFlagged = Boolean(m.by) && (!isOk || isDoubtful);

                  return (
                    <tr key={m.id} className="border-b border-[#2a313c]/70 hover:bg-[#1f252e]/40">
                      <td className="py-2 pr-3">
                        <label className="relative block w-[72px] cursor-pointer overflow-hidden rounded-[5px] focus-within:outline-2 focus-within:outline-[#ffb224]">
                          <img
                            src={m.thumb}
                            alt={`Replace ${m.name}`}
                            className="block h-[44px] w-[72px] object-cover"
                          />
                          <input
                            type="file"
                            accept="image/*"
                            disabled={busy}
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) onReplaceImage(m.id, file);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </td>
                      <td className="max-w-[180px] py-2 pr-3 font-sans text-[#edf0f5] break-words">
                        {m.name}
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          min={1}
                          value={m.prompt ?? ''}
                          disabled={busy}
                          aria-label={`Prompt number for ${m.name}`}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            onManualEditMatch(
                              m.id,
                              'prompt',
                              val > 0 ? Math.round(val) : null
                            );
                          }}
                          className="w-20 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5] focus-visible:outline-2 focus-visible:outline-[#ffb224]"
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex flex-col gap-1">
                          <input
                            type="number"
                            min={1}
                            value={m.cue ?? ''}
                            disabled={busy}
                            aria-label={`SRT line number for ${m.name}`}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              onManualEditMatch(
                                m.id,
                                'cue',
                                val > 0 ? Math.round(val) : null
                              );
                            }}
                            className="w-20 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-xs text-[#edf0f5] focus-visible:outline-2 focus-visible:outline-[#ffb224]"
                          />
                          {matchedCue && (
                            <span className="max-w-[200px] truncate font-sans text-[11px] text-[#8d98a8]">
                              {matchedCue.text}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[240px] py-2 pr-3 font-sans">
                        {!m.by ? (
                          <span className="text-[#8d98a8]">Not matched yet</span>
                        ) : !isOk ? (
                          <div className="text-[#ff8a6b]">
                            <span className="inline-flex items-center gap-1 font-medium">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              Unmatched — excluded
                            </span>
                            {m.reason && (
                              <p className="mt-0.5 text-[11px] text-[#8d98a8]">{m.reason}</p>
                            )}
                          </div>
                        ) : m.by === 'you' ? (
                          <span className="inline-flex items-center gap-1 text-[#edf0f5]">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#ffb224]" />
                            Set by you
                          </span>
                        ) : m.by === 'number' ? (
                          <span className="text-[#8d98a8]">By number, not checked</span>
                        ) : isFlagged ? (
                          <div className="text-[#ff8a6b]">
                            <span className="inline-flex items-center gap-1 font-medium">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              Doubtful ({m.conf}%) — review
                            </span>
                            {m.reason && (
                              <p className="mt-0.5 text-[11px] text-[#8d98a8]">{m.reason}</p>
                            )}
                          </div>
                        ) : (
                          <div>
                            <span className="inline-flex items-center gap-1 text-[#edf0f5]">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                              Matched
                            </span>
                            {m.reason && (
                              <p className="mt-0.5 text-[11px] text-[#8d98a8]">{m.reason}</p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="max-w-[230px] py-2 text-[#8d98a8] break-all">
                        {isOk ? renamedMap.get(m.id) : '—'}
                      </td>
                    </tr>
                  );
                })}
                {filteredImages.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center font-sans text-[#8d98a8]">
                      No images in this filter view.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
