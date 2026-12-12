import React, { useRef, useState } from 'react';
import {
  FolderArchive,
  Image as ImageIcon,
  Mic,
  Music,
  FileText,
} from 'lucide-react';
import { ImageAsset, AudioAsset, Cue } from '../../types/studio';
import { BUILTIN_MUSIC_OPTIONS, BuiltInMusicOption } from '../../engine/audioSynth';
import { formatTimeShort } from '../../engine/srtParser';

interface MediaSheetProps {
  images: ImageAsset[];
  voiceAsset?: AudioAsset | null;
  musicAsset?: AudioAsset | null;
  cues: Cue[];
  onImportZip: (file: File) => void;
  onAddImages: (files: FileList) => void;
  onAddVoice: (file: File) => void;
  onAddMusic: (file: File) => void;
  onAddSrt: (file: File) => void;
  onSelectBuiltInMusic: (opt: BuiltInMusicOption) => void;
  onRemoveVoice: () => void;
  onRemoveMusic: () => void;
  onRemoveSubs: () => void;
}

export const MediaSheet: React.FC<MediaSheetProps> = ({
  images,
  voiceAsset,
  musicAsset,
  cues,
  onImportZip,
  onAddImages,
  onAddVoice,
  onAddMusic,
  onAddSrt,
  onSelectBuiltInMusic,
  onRemoveVoice,
  onRemoveMusic,
  onRemoveSubs,
}) => {
  const zipInputRef = useRef<HTMLInputElement>(null);
  const imagesInputRef = useRef<HTMLInputElement>(null);
  const voiceInputRef = useRef<HTMLInputElement>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);
  const [visibleLimit, setVisibleLimit] = useState(60);

  return (
    <div className="space-y-5">
      {/* Hidden File Inputs */}
      <input
        ref={zipInputRef}
        type="file"
        accept=".zip"
        className="hidden"
        onChange={(e) => e.target.files?.[0] && onImportZip(e.target.files[0])}
      />
      <input
        ref={imagesInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => e.target.files && onAddImages(e.target.files)}
      />
      <input
        ref={voiceInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => e.target.files?.[0] && onAddVoice(e.target.files[0])}
      />
      <input
        ref={musicInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => e.target.files?.[0] && onAddMusic(e.target.files[0])}
      />
      <input
        ref={srtInputRef}
        type="file"
        accept=".srt,.vtt,.txt"
        className="hidden"
        onChange={(e) => e.target.files?.[0] && onAddSrt(e.target.files[0])}
      />

      {/* Primary Action Buttons */}
      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => zipInputRef.current?.click()}
          className="flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-450 hover:to-amber-550 text-slate-950 font-bold rounded-xl text-xs transition-all shadow-sm"
        >
          <FolderArchive className="w-4 h-4" />
          <span>Import Media ZIP</span>
        </button>
        <button
          onClick={() => imagesInputRef.current?.click()}
          className="flex items-center justify-center gap-2 px-4 py-2.5 bg-[#181E2C] hover:bg-slate-800 border border-slate-700/80 text-slate-200 font-semibold rounded-xl text-xs transition-colors"
        >
          <ImageIcon className="w-4 h-4 text-amber-400" />
          <span>Add Images (Up to 1000)</span>
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <button
          onClick={() => voiceInputRef.current?.click()}
          className="flex items-center justify-center gap-1.5 px-3 py-2 bg-[#181E2C] hover:bg-slate-800 border border-slate-700/80 text-slate-200 rounded-lg text-xs transition-colors"
        >
          <Mic className="w-3.5 h-3.5 text-emerald-400" />
          <span>Voiceover</span>
        </button>
        <button
          onClick={() => musicInputRef.current?.click()}
          className="flex items-center justify-center gap-1.5 px-3 py-2 bg-[#181E2C] hover:bg-slate-800 border border-slate-700/80 text-slate-200 rounded-lg text-xs transition-colors"
        >
          <Music className="w-3.5 h-3.5 text-purple-400" />
          <span>Music File</span>
        </button>
        <button
          onClick={() => srtInputRef.current?.click()}
          className="flex items-center justify-center gap-1.5 px-3 py-2 bg-[#181E2C] hover:bg-slate-800 border border-slate-700/80 text-slate-200 rounded-lg text-xs transition-colors"
        >
          <FileText className="w-3.5 h-3.5 text-amber-400" />
          <span>SRT Subs</span>
        </button>
      </div>

      {/* Loaded Media Summary */}
      {(voiceAsset || musicAsset || cues.length > 0) && (
        <div className="bg-[#0A0D14] rounded-xl border border-slate-800 p-3.5 space-y-2.5">
          <div className="text-[10px] font-bold text-slate-400 tracking-wider">LOADED MEDIA</div>
          {voiceAsset && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-emerald-400 font-medium truncate max-w-[280px]">
                Voice: {voiceAsset.name} ({formatTimeShort(voiceAsset.durationMs)})
              </span>
              <button
                onClick={onRemoveVoice}
                className="text-red-400 hover:text-red-300 text-[11px] font-medium"
              >
                Remove
              </button>
            </div>
          )}
          {musicAsset && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-purple-400 font-medium truncate max-w-[280px]">
                Music: {musicAsset.name}
              </span>
              <button
                onClick={onRemoveMusic}
                className="text-red-400 hover:text-red-300 text-[11px] font-medium"
              >
                Remove
              </button>
            </div>
          )}
          {cues.length > 0 && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-amber-300 font-medium">Subtitles: {cues.length} cues</span>
              <button
                onClick={onRemoveSubs}
                className="text-red-400 hover:text-red-300 text-[11px] font-medium"
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}

      {/* Built-in Documentary Music Beds */}
      <div className="space-y-2">
        <div className="text-[11px] font-bold text-slate-400 tracking-wider">
          BUILT-IN DOCUMENTARY MUSIC BEDS
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {BUILTIN_MUSIC_OPTIONS.map((opt) => {
            const active = musicAsset?.builtInMusicId === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => onSelectBuiltInMusic(opt)}
                className={`text-left p-3 rounded-xl border transition-all ${
                  active
                    ? 'bg-amber-500/15 border-amber-500 text-amber-200'
                    : 'bg-[#181E2C] border-slate-800 text-slate-300 hover:bg-slate-800/80'
                }`}
              >
                <div className="text-xs font-bold text-slate-100">{opt.label}</div>
                <div className="text-[10px] text-slate-400 line-clamp-2 mt-0.5">
                  {opt.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>

        {/* Images Carousel (Windowed for instant 1000-image performance) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-bold text-slate-400 tracking-wider">
            IMAGES ({images.length})
          </div>
          {images.length > visibleLimit && (
            <button
              onClick={() => setVisibleLimit((l) => l + 100)}
              className="text-[11px] font-semibold text-amber-400 hover:text-amber-300"
            >
              Show +{Math.min(100, images.length - visibleLimit)} more
            </button>
          )}
        </div>
        {images.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">
            No images yet. Import a ZIP or select up to 1,000 images at once.
          </div>
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-2">
            {images.slice(0, visibleLimit).map((img) => {
              const src = img.objectUrl || img.dataUrl;
              return (
                <div
                  key={img.id}
                  className="w-24 shrink-0 rounded-lg overflow-hidden border border-slate-800 bg-[#181E2C]"
                >
                  {src ? (
                    <img
                      src={src}
                      alt={img.name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-14 object-cover"
                    />
                  ) : (
                    <div className="w-full h-14 bg-sky-950 flex items-center justify-center text-amber-400 text-xs font-bold">
                      Slide
                    </div>
                  )}
                  <div className="p-1.5 text-[10px] truncate text-slate-300" title={img.name}>
                    {img.name}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
