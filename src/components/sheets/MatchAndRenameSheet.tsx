import React, { useState, useMemo } from 'react';
import { ImageAsset } from '../../types/studio';

interface MatchAndRenameSheetProps {
  images: ImageAsset[];
  promptsText: string;
  onUpdatePrompts: (text: string) => void;
  onUpdateMatch: (id: string, prompt: number | null, cue: number | null) => void;
  onApplyToTimeline: () => void;
  onExportRenamedZip: () => void;
}

export const MatchAndRenameSheet: React.FC<MatchAndRenameSheetProps> = ({
  images,
  promptsText,
  onUpdatePrompts,
  onUpdateMatch,
  onApplyToTimeline,
  onExportRenamedZip,
}) => {
  const [filterMode, setFilterMode] = useState<0 | 1 | 2>(0); // 0 = All, 1 = Review, 2 = Confident
  const [visibleLimit, setVisibleLimit] = useState(60);

  const filtered = useMemo(() => {
    return images.filter((img) => {
      const conf = img.conf ?? 0;
      if (filterMode === 1) return conf < 0.8;
      if (filterMode === 2) return conf >= 0.8;
      return true;
    });
  }, [images, filterMode]);

  return (
    <div className="space-y-4">
      {/* Prompts Input */}
      <div>
        <label className="text-xs font-semibold text-slate-300 mb-1.5 block">
          Paste Numbered Prompts Script
        </label>
        <textarea
          value={promptsText}
          onChange={(e) => onUpdatePrompts(e.target.value)}
          placeholder={'1. The market crash began quietly...\n2. Bankers rushed to the trading floor...'}
          rows={3}
          className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-amber-400 font-mono"
        />
      </div>

      {/* Filter Tabs */}
      <div className="grid grid-cols-3 gap-2">
        <button
          onClick={() => setFilterMode(0)}
          className={`py-1.5 px-3 rounded-lg border text-xs font-medium transition-colors ${
            filterMode === 0
              ? 'bg-amber-500/15 border-amber-500 text-amber-200'
              : 'bg-[#181E2C] border-slate-800 text-slate-300'
          }`}
        >
          All ({images.length})
        </button>
        <button
          onClick={() => setFilterMode(1)}
          className={`py-1.5 px-3 rounded-lg border text-xs font-medium transition-colors ${
            filterMode === 1
              ? 'bg-amber-500/15 border-amber-500 text-amber-200'
              : 'bg-[#181E2C] border-slate-800 text-slate-300'
          }`}
        >
          Needs Review
        </button>
        <button
          onClick={() => setFilterMode(2)}
          className={`py-1.5 px-3 rounded-lg border text-xs font-medium transition-colors ${
            filterMode === 2
              ? 'bg-amber-500/15 border-amber-500 text-amber-200'
              : 'bg-[#181E2C] border-slate-800 text-slate-300'
          }`}
        >
          Confident
        </button>
      </div>

      {/* Images List */}
      <div className="max-h-[220px] overflow-y-auto space-y-2 pr-1">
        {filtered.slice(0, visibleLimit).map((img) => (
          <div
            key={img.id}
            className="p-3 bg-[#181E2C] border border-slate-800 rounded-xl space-y-2"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-200 truncate max-w-[240px]">{img.name}</span>
              <span className="text-[10px] text-slate-400">{img.reason || 'Unmatched'}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-400 font-medium block mb-0.5">
                  Prompt #
                </label>
                <input
                  type="number"
                  value={img.prompt ?? ''}
                  onChange={(e) => {
                    const val = e.target.value ? parseInt(e.target.value, 10) : null;
                    onUpdateMatch(img.id, val, img.cue ?? null);
                  }}
                  className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 font-medium block mb-0.5">
                  Cue #
                </label>
                <input
                  type="number"
                  value={img.cue ?? ''}
                  onChange={(e) => {
                    const val = e.target.value ? parseInt(e.target.value, 10) : null;
                    onUpdateMatch(img.id, img.prompt ?? null, val);
                  }}
                  className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                />
              </div>
            </div>
          </div>
        ))}
        {filtered.length > visibleLimit && (
          <button
            onClick={() => setVisibleLimit((l) => l + 100)}
            className="w-full py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg text-xs text-amber-400 font-semibold"
          >
            Show +{Math.min(100, filtered.length - visibleLimit)} more images ({filtered.length - visibleLimit} remaining)
          </button>
        )}
      </div>

      {/* Buttons */}
      <div className="grid grid-cols-2 gap-3 pt-2">
        <button
          onClick={onApplyToTimeline}
          className="py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-450 hover:to-amber-550 text-slate-950 font-bold text-xs rounded-xl transition-all shadow-sm"
        >
          Apply Order to Timeline
        </button>
        <button
          onClick={onExportRenamedZip}
          className="py-2.5 bg-[#181E2C] hover:bg-slate-800 border border-slate-700/80 text-slate-200 font-semibold text-xs rounded-xl transition-colors"
        >
          Export Renamed ZIP
        </button>
      </div>
    </div>
  );
};
