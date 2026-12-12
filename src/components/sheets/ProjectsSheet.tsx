import React, { useState, useEffect, useRef } from 'react';
import { StudioSheetContainer } from './StudioSheetContainer';
import { BackupEntity, PersistedProjectPayload } from '../../types/studio';
import { projectRepo } from '../../data/projectRepository';
import { formatTimeShort } from '../../engine/srtParser';
import { getMasterClockDurationMs } from '../../engine/timelineActions';
import {
  FolderGit2,
  Download,
  Upload,
  Save,
  Trash2,
  RotateCcw,
  Clock,
  Film,
  Check,
  FolderOpen,
  Plus,
} from 'lucide-react';

interface ProjectsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  currentProject: PersistedProjectPayload;
  onRenameProject: (name: string) => void;
  onSaveProject: () => void;
  onLoadProject: (project: PersistedProjectPayload) => void;
  onNewBlankProject: () => void;
  onExportProjectZip: () => void;
  onImportProjectZip: (file: File) => void;
}

export const ProjectsSheet: React.FC<ProjectsSheetProps> = ({
  isOpen,
  onClose,
  currentProject,
  onRenameProject,
  onSaveProject,
  onLoadProject,
  onNewBlankProject,
  onExportProjectZip,
  onImportProjectZip,
}) => {
  const [projectName, setProjectName] = useState(currentProject.name);
  const [savedProjects, setSavedProjects] = useState<PersistedProjectPayload[]>([]);
  const [backups, setBackups] = useState<BackupEntity[]>([]);
  const [activeTab, setActiveTab] = useState<'current' | 'all' | 'history'>('current');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const importZipRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setProjectName(currentProject.name);
  }, [currentProject.name]);

  const loadLists = () => {
    setSavedProjects(projectRepo.getProjects());
    setBackups(projectRepo.getBackups(currentProject.id));
  };

  useEffect(() => {
    if (isOpen) {
      loadLists();
    }
  }, [isOpen, currentProject.id]);

  const showToast = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 2800);
  };

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = projectName.trim();
    if (clean) {
      onRenameProject(clean);
      showToast('Project renamed');
    }
  };

  const handleSaveManualBackup = () => {
    projectRepo.saveBackup(
      currentProject.id,
      `Manual backup (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`,
      'manual',
      currentProject
    );
    loadLists();
    showToast('Backup snapshot created');
  };

  const handleDeleteSavedProject = (id: string) => {
    projectRepo.deleteProject(id);
    loadLists();
    showToast('Project deleted');
  };

  const formatDate = (ts?: number) => {
    if (!ts) return 'Just now';
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <StudioSheetContainer
      isOpen={isOpen}
      onClose={onClose}
      title="Projects & Backups"
      subtitle="Manage saved documentaries, archives, and version snapshots"
      icon={<FolderGit2 className="w-5 h-5 text-amber-400" />}
    >
      <input
        ref={importZipRef}
        type="file"
        accept=".zip"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            onImportProjectZip(f);
            e.target.value = '';
          }
        }}
      />

      {statusMessage && (
        <div className="px-3 py-2 bg-emerald-500/15 border border-emerald-500/40 rounded-lg text-emerald-300 text-xs flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
        {[
          { id: 'current', label: 'Current Project' },
          { id: 'all', label: `All Saved (${savedProjects.length})` },
          { id: 'history', label: `Backups (${backups.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id as 'current' | 'all' | 'history')}
            className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === t.id
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'current' && (
        <div className="space-y-4">
          <form onSubmit={handleRenameSubmit} className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Project Name
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-hidden focus:border-amber-500"
                placeholder="Enter documentary name..."
              />
              <button
                type="submit"
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-xl text-xs font-semibold transition-colors"
              >
                Rename
              </button>
            </div>
          </form>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={() => {
                onSaveProject();
                loadLists();
                showToast('Saved to browser storage');
              }}
              className="flex items-center justify-center gap-2 p-3 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-bold transition-colors"
            >
              <Save className="w-4 h-4" />
              Save Project
            </button>

            <button
              onClick={handleSaveManualBackup}
              className="flex items-center justify-center gap-2 p-3 bg-[#181E2C] hover:bg-slate-800 border border-slate-800 text-slate-200 rounded-xl text-xs font-semibold transition-colors"
            >
              <Clock className="w-4 h-4 text-amber-400" />
              Create Snapshot
            </button>

            <button
              onClick={onExportProjectZip}
              className="flex items-center justify-center gap-2 p-3 bg-[#181E2C] hover:bg-slate-800 border border-slate-800 text-slate-200 rounded-xl text-xs font-semibold transition-colors"
            >
              <Download className="w-4 h-4 text-amber-400" />
              Export .zip Archive
            </button>

            <button
              onClick={() => importZipRef.current?.click()}
              className="flex items-center justify-center gap-2 p-3 bg-[#181E2C] hover:bg-slate-800 border border-slate-800 text-slate-200 rounded-xl text-xs font-semibold transition-colors"
            >
              <Upload className="w-4 h-4 text-amber-400" />
              Import .zip Archive
            </button>
          </div>

          <button
            onClick={() => {
              onNewBlankProject();
              onClose();
            }}
            className="w-full py-2.5 flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 rounded-xl text-xs font-semibold transition-colors"
          >
            <Plus className="w-4 h-4 text-amber-400" />
            Create New Blank Project
          </button>

          <div className="p-3 bg-[#0A0D14] border border-slate-800 rounded-xl flex items-center justify-between text-xs text-slate-400">
            <span>
              {currentProject.images.length} images · {currentProject.timeline.cues.length} cues ·{' '}
              {currentProject.timeline.sfxClips.length} SFX
            </span>
            <span className="font-mono text-amber-400 font-semibold">
              {formatTimeShort(
                getMasterClockDurationMs(
                  currentProject.voice,
                  currentProject.music,
                  currentProject.timeline
                )
              )}
            </span>
          </div>
        </div>
      )}

      {activeTab === 'all' && (
        <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
          {savedProjects.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-500">
              No saved projects yet. Click "Save Project" to store this documentary.
            </div>
          ) : (
            savedProjects.map((proj) => {
              const isCurrent = proj.id === currentProject.id;
              return (
                <div
                  key={proj.id}
                  className={`flex items-center justify-between p-3 rounded-xl border ${
                    isCurrent
                      ? 'bg-amber-500/10 border-amber-500/40'
                      : 'bg-[#0A0D14] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center shrink-0">
                      <Film className="w-4 h-4 text-amber-400" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-100 truncate">
                          {proj.name}
                        </span>
                        {isCurrent && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-500 text-slate-950 rounded">
                            OPEN
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {proj.images.length} imgs · {proj.style.size} · {formatDate(proj.updatedAt)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isCurrent && (
                      <button
                        onClick={() => {
                          onLoadProject(proj);
                          onClose();
                        }}
                        className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-xs font-bold flex items-center gap-1"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        Open
                      </button>
                    )}
                    <button
                      onClick={() => handleDeleteSavedProject(proj.id)}
                      className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                      title="Delete project"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
          <div className="flex items-center justify-between text-xs text-slate-400 pb-1">
            <span>Restore an earlier state of this project</span>
            <button
              onClick={handleSaveManualBackup}
              className="text-amber-400 hover:text-amber-300 font-semibold"
            >
              + New Snapshot
            </button>
          </div>
          {backups.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-500">
              No snapshots yet for this project.
            </div>
          ) : (
            backups.map((bak) => (
              <div
                key={bak.id}
                className="flex items-center justify-between p-3 rounded-xl bg-[#0A0D14] border border-slate-800"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-200 truncate">{bak.label}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {bak.clipCount} clips · {bak.reason} · {formatDate(bak.createdAt)}
                  </div>
                </div>
                <button
                  onClick={() => {
                    onLoadProject(bak.payload);
                    onClose();
                  }}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                  Restore
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </StudioSheetContainer>
  );
};
