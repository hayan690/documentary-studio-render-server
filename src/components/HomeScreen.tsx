import React, { useRef, useState } from 'react';
import {
  AVAILABLE_VIDEO_SIZES,
  BackupEntity,
  CloudState,
  PersistedProjectPayload,
} from '../types/studio';
import { formatTimeShort } from '../engine/srtParser';
import { getMasterClockDurationMs } from '../engine/timelineActions';
import {
  Film,
  Plus,
  Sparkles,
  FolderArchive,
  Images,
  Settings,
  Trash2,
  FolderOpen,
  RotateCcw,
  X,
  Cloud,
  Loader2,
  CheckCircle2,
} from 'lucide-react';

interface HomeScreenProps {
  savedProjects: PersistedProjectPayload[];
  crashRecovery: BackupEntity | null;
  cloud: CloudState;
  importingBusy: boolean;
  importingMessage: string;
  onCreateBlankProject: (name: string, size: string) => void;
  onOpenSampleProject: () => void;
  onOpenProject: (project: PersistedProjectPayload) => void;
  onDeleteProject: (id: string) => void;
  onImportZipBundle: (file: File) => void;
  onCreateProjectFromImages: (files: FileList) => void;
  onRestoreCrashRecovery: () => void;
  onDismissCrashRecovery: () => void;
  onOpenSettings: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  savedProjects,
  crashRecovery,
  cloud,
  importingBusy,
  importingMessage,
  onCreateBlankProject,
  onOpenSampleProject,
  onOpenProject,
  onDeleteProject,
  onImportZipBundle,
  onCreateProjectFromImages,
  onRestoreCrashRecovery,
  onDismissCrashRecovery,
  onOpenSettings,
}) => {
  const [newTitle, setNewTitle] = useState('New Documentary');
  const [newSize, setNewSize] = useState('1920x1080');
  const zipInputRef = useRef<HTMLInputElement>(null);
  const batchImgInputRef = useRef<HTMLInputElement>(null);

  const activeJobsCount = cloud.history.filter(
    (j) => j.status === 'queued' || j.status === 'rendering' || j.status === 'uploading'
  ).length;
  const doneJobsCount = cloud.history.filter((j) => j.status === 'done').length;

  const formatDate = (ts?: number) => {
    if (!ts) return 'Recent';
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="min-h-screen bg-[#080A0E] text-slate-100 flex flex-col">
      <input
        ref={zipInputRef}
        type="file"
        accept=".zip"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            onImportZipBundle(f);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={batchImgInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onCreateProjectFromImages(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Top Navigation */}
      <header className="border-b border-slate-800/80 bg-[#0D1017]/90 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shadow-inner">
              <Film className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <div className="text-base font-extrabold tracking-tight text-white">DocStudio</div>
              <div className="text-[11px] text-slate-400">
                Multitrack Documentary Editor & Cloud Render Studio
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={onOpenSettings}
              className="flex items-center gap-2 px-3.5 py-2 bg-[#141926] hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-200 transition-colors"
            >
              {activeJobsCount > 0 ? (
                <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
              ) : doneJobsCount > 0 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <Cloud className="w-4 h-4 text-amber-400" />
              )}
              <span>
                {activeJobsCount > 0
                  ? `Rendering (${activeJobsCount})`
                  : doneJobsCount > 0
                    ? `Cloud Downloads (${doneJobsCount})`
                    : 'Cloud Renders & Settings'}
              </span>
              <Settings className="w-3.5 h-3.5 text-slate-400" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* Importing Progress Banner */}
        {importingBusy && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/40 flex items-center gap-3">
            <Loader2 className="w-5 h-5 text-amber-400 animate-spin shrink-0" />
            <div className="text-xs font-semibold text-amber-200">{importingMessage}</div>
          </div>
        )}

        {/* Crash Recovery Checkpoint */}
        {crashRecovery && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/45 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-amber-300">
                Unsaved Session Checkpoint Found
              </div>
              <div className="text-xs text-slate-300">
                {crashRecovery.label} · {crashRecovery.clipCount} clips ·{' '}
                {formatDate(crashRecovery.createdAt)}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={onRestoreCrashRecovery}
                className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Session
              </button>
              <button
                onClick={onDismissCrashRecovery}
                className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-400 rounded-xl"
                title="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Studio Launch Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Create New Project Card */}
          <div className="lg:col-span-5 p-5 rounded-2xl bg-[#11151F] border border-slate-800/90 space-y-4 shadow-xl">
            <div>
              <h1 className="text-lg font-extrabold text-white">Start a Documentary</h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Configure aspect ratio and open the multitrack timeline immediately.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                  Project Title
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#080A0E] border border-slate-800 rounded-xl text-xs text-white focus:outline-hidden focus:border-amber-400"
                  placeholder="e.g. The Dawn of Flight"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                  Canvas Format
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {AVAILABLE_VIDEO_SIZES.slice(0, 4).map((sz) => (
                    <button
                      key={sz.value}
                      type="button"
                      onClick={() => setNewSize(sz.value)}
                      className={`px-3 py-2 rounded-xl border text-left text-[11px] font-semibold transition-colors ${
                        newSize === sz.value
                          ? 'bg-amber-500/15 border-amber-500 text-amber-200'
                          : 'bg-[#080A0E] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {sz.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={() =>
                  onCreateBlankProject(newTitle.trim() || 'Untitled Documentary', newSize)
                }
                className="w-full py-3 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-colors shadow-lg shadow-amber-500/10"
              >
                <Plus className="w-4 h-4" />
                Create Blank Timeline
              </button>
            </div>
          </div>

          {/* Instant Media & Sample Actions */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              onClick={() => batchImgInputRef.current?.click()}
              className="p-5 rounded-2xl bg-[#11151F] hover:bg-[#161C29] border border-slate-800 hover:border-amber-500/50 text-left flex flex-col justify-between gap-4 transition-all group"
            >
              <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 group-hover:scale-105 transition-transform">
                <Images className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">
                  Instant Batch Upload (Up to 1,000+ Images)
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  Select hundreds of images at once — sorted naturally and dropped straight onto the timeline with zero lag.
                </div>
              </div>
            </button>

            <button
              onClick={() => zipInputRef.current?.click()}
              className="p-5 rounded-2xl bg-[#11151F] hover:bg-[#161C29] border border-slate-800 hover:border-amber-500/50 text-left flex flex-col justify-between gap-4 transition-all group"
            >
              <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 group-hover:scale-105 transition-transform">
                <FolderArchive className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Import .ZIP Bundle or Archive</div>
                <div className="text-xs text-slate-400 mt-1">
                  Load a media bundle (images, voiceover, music, SRT, prompts) or restore an exported .zip archive.
                </div>
              </div>
            </button>

            <button
              onClick={onOpenSampleProject}
              className="sm:col-span-2 p-5 rounded-2xl bg-gradient-to-r from-[#131926] to-[#1A1610] hover:from-[#182030] hover:to-[#221C13] border border-amber-500/30 text-left flex items-center justify-between gap-4 transition-all"
            >
              <div className="flex items-center gap-4">
                <div className="w-11 h-11 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">
                    Open Apollo 11 Sample Documentary
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Includes Ken Burns motion, lower-third & chapter graphics, SFX cues, and karaoke subtitles.
                  </div>
                </div>
              </div>
              <span className="hidden sm:inline-flex px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 text-xs font-bold shrink-0">
                Launch Demo →
              </span>
            </button>
          </div>
        </section>

        {/* Recent Saved Projects */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-200 tracking-wide">
              Saved Projects ({savedProjects.length})
            </h2>
          </div>

          {savedProjects.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#0D1017] border border-slate-800/80 text-center text-xs text-slate-500">
              No saved projects yet. Start a blank timeline, upload images, or launch the Apollo 11 demo.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {savedProjects.map((proj) => {
                const dur = getMasterClockDurationMs(proj.voice, proj.music, proj.timeline);
                return (
                  <div
                    key={proj.id}
                    className="p-4 rounded-2xl bg-[#11151F] border border-slate-800 hover:border-slate-700 flex flex-col justify-between gap-3 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-100 truncate">
                          {proj.name}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1 font-mono">
                          {proj.images.length} imgs · {proj.style.size} · {formatTimeShort(dur)}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Updated {formatDate(proj.updatedAt)}
                        </div>
                      </div>
                      <button
                        onClick={() => onDeleteProject(proj.id)}
                        className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors shrink-0"
                        title="Delete project"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <button
                      onClick={() => onOpenProject(proj)}
                      className="w-full py-2 px-3 bg-[#181E2C] hover:bg-amber-500 hover:text-slate-950 border border-slate-700/80 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Open in Timeline
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
