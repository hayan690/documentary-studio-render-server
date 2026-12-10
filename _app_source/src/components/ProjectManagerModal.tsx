import { useState } from 'react';
import { FolderOpen, History, Save, Trash2, Upload, X } from 'lucide-react';
import type { BackupRecord, SavedProjectRecord } from '../lib/projectDb';

interface ProjectManagerModalProps {
  open: boolean;
  currentProjectId: string;
  currentProjectName: string;
  projects: SavedProjectRecord[];
  backups: BackupRecord[];
  onClose: () => void;
  onRenameProject: (name: string) => void;
  onSaveSnapshot: (label: string) => void;
  onOpenProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onRestoreBackup: (backup: BackupRecord) => void;
  onExportProjectFile: () => void;
  onImportProjectFile: (file: File) => void;
}

export function ProjectManagerModal({
  open,
  currentProjectId,
  currentProjectName,
  projects,
  backups,
  onClose,
  onRenameProject,
  onSaveSnapshot,
  onOpenProject,
  onDeleteProject,
  onRestoreBackup,
  onExportProjectFile,
  onImportProjectFile,
}: ProjectManagerModalProps) {
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [tab, setTab] = useState<'projects' | 'history'>('projects');

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-2xl rounded-[10px] border border-[#2a313c] bg-[#161a21] p-5 text-[#edf0f5]">
        <div className="mb-4 flex items-center justify-between gap-2 border-b border-[#2a313c] pb-3">
          <h2 className="font-display text-base font-bold">Projects, Backups & Version History</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close project manager"
            className="rounded p-1 text-[#8d98a8] hover:text-[#edf0f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Project Name & Export / Import */}
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <label className="block text-xs font-medium text-[#8d98a8]">
            Current project name
            <input
              type="text"
              value={currentProjectName}
              onChange={(e) => onRenameProject(e.target.value)}
              className="mt-1 block w-full rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-sm text-[#edf0f5]"
            />
          </label>
          <button
            type="button"
            onClick={onExportProjectFile}
            className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-2 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8]"
          >
            <Save className="h-3.5 w-3.5 text-[#ffb224]" />
            Export project (.zip)
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-2 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8]">
            <Upload className="h-3.5 w-3.5" />
            Import project
            <input
              type="file"
              accept=".zip"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImportProjectFile(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {/* Tabs */}
        <div className="mb-3 flex items-center gap-1 rounded-[7px] bg-[#0d0f13] p-1">
          <button
            type="button"
            onClick={() => setTab('projects')}
            className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-medium ${
              tab === 'projects'
                ? 'bg-[#1f252e] text-[#edf0f5]'
                : 'text-[#8d98a8] hover:text-[#edf0f5]'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Saved projects ({projects.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-medium ${
              tab === 'history'
                ? 'bg-[#1f252e] text-[#edf0f5]'
                : 'text-[#8d98a8] hover:text-[#edf0f5]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Version history & backups ({backups.length})
          </button>
        </div>

        {tab === 'projects' ? (
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {projects.length === 0 && (
              <p className="py-6 text-center text-xs text-[#8d98a8]">
                No saved projects yet. Projects auto-save automatically once you load media.
              </p>
            )}
            {projects.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-3 rounded-[8px] border border-[#2a313c] bg-[#1f252e] px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[#edf0f5]">
                    {p.name} {p.id === currentProjectId ? '(Open)' : ''}
                  </div>
                  <div className="text-[11px] text-[#8d98a8] font-mono-tabular">
                    {p.images.length} images · {p.timeline.cues.length} cues · Updated{' '}
                    {new Date(p.updatedAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {p.id !== currentProjectId && (
                    <button
                      type="button"
                      onClick={() => onOpenProject(p.id)}
                      className="rounded-[6px] border border-[#ffb224] bg-[#ffb224] px-3 py-1 text-xs font-bold text-[#1a1200]"
                    >
                      Reopen
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Delete ${p.name}`}
                    onClick={() => onDeleteProject(p.id)}
                    className="rounded-[6px] border border-[#2a313c] bg-[#161a21] p-1.5 text-[#8d98a8] hover:border-[#ff8a6b] hover:text-[#ff8a6b]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.target.value)}
                placeholder="Optional snapshot note (e.g. Before timeline edits)"
                className="flex-1 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-xs text-[#edf0f5]"
              />
              <button
                type="button"
                onClick={() => {
                  onSaveSnapshot(snapshotLabel.trim() || 'Manual snapshot');
                  setSnapshotLabel('');
                }}
                className="rounded-[7px] border border-[#ffb224] bg-[#ffb224] px-3 py-1.5 text-xs font-bold text-[#1a1200]"
              >
                Create backup
              </button>
            </div>

            <div className="max-h-60 space-y-2 overflow-y-auto">
              {backups.length === 0 && (
                <p className="py-6 text-center text-xs text-[#8d98a8]">
                  No backups yet for this project. Auto-backups run automatically while you work.
                </p>
              )}
              {backups.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-3 rounded-[8px] border border-[#2a313c] bg-[#1f252e] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[#edf0f5]">{b.label}</div>
                    <div className="text-[11px] text-[#8d98a8] font-mono-tabular">
                      {b.reason} · {new Date(b.createdAt).toLocaleString()} ·{' '}
                      {b.payload.timeline.videoClips.length} video clips
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRestoreBackup(b)}
                    className="rounded-[6px] border border-[#2a313c] bg-[#161a21] px-3 py-1 text-xs font-medium text-[#edf0f5] hover:border-[#ffb224]"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
