import React, { useState, useEffect, useCallback } from 'react';
import { StudioSheetContainer } from './StudioSheetContainer';
import { CloudState, CloudJobSummary } from '../../types/studio';
import { cloudRenderClient } from '../../data/cloudRenderClient';
import { formatTimeShort } from '../../engine/srtParser';
import {
  Settings,
  Server,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Download,
  Trash2,
  RotateCcw,
  Wifi,
  Clock,
  Film,
  Loader2,
} from 'lucide-react';

interface SettingsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  cloud: CloudState;
  onUpdateServerConfig: (url: string, token: string) => void;
  onTestHealth: (url: string, token: string) => Promise<void>;
  onRefreshJobs: (url?: string, token?: string) => Promise<CloudJobSummary[]>;
  onDownloadCloudMp4: (jobId: string, projectTitle: string) => Promise<void>;
  onRetryCloudJob: (jobId: string) => Promise<void>;
  onDeleteCloudJob: (jobId: string) => Promise<void>;
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  isOpen,
  onClose,
  cloud,
  onUpdateServerConfig,
  onTestHealth,
  onRefreshJobs,
  onDownloadCloudMp4,
  onRetryCloudJob,
  onDeleteCloudJob,
}) => {
  const [urlInput, setUrlInput] = useState(cloud.serverUrl);
  const [tokenInput, setTokenInput] = useState(cloud.authToken);
  const [activeTab, setActiveTab] = useState<'jobs' | 'server'>('jobs');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [jobsError, setJobsError] = useState<string>('');

  useEffect(() => {
    setUrlInput(cloud.serverUrl);
    setTokenInput(cloud.authToken);
  }, [cloud.serverUrl, cloud.authToken]);

  const fetchJobsSafe = useCallback(
    async (silent = false) => {
      if (!silent) setIsRefreshing(true);
      setJobsError('');
      try {
        await onRefreshJobs(urlInput.trim(), tokenInput.trim());
      } catch (err) {
        if (!silent) {
          setJobsError((err as Error).message || 'Could not load cloud renders');
        }
      } finally {
        if (!silent) setIsRefreshing(false);
      }
    },
    [onRefreshJobs, urlInput, tokenInput]
  );

  // Load jobs immediately when Settings opens
  useEffect(() => {
    if (isOpen) {
      fetchJobsSafe(false);
    }
  }, [isOpen, fetchJobsSafe]);

  // Live auto-poll every 1.5s while Settings is open and any job is active/rendering
  const hasActiveJobs =
    cloud.jobStatus === 'queued' ||
    cloud.jobStatus === 'rendering' ||
    cloud.jobStatus === 'uploading' ||
    cloud.history.some(
      (j) => j.status === 'queued' || j.status === 'rendering' || j.status === 'uploading'
    );

  useEffect(() => {
    if (!isOpen || !hasActiveJobs) return;
    const timer = window.setInterval(() => {
      fetchJobsSafe(true);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [isOpen, hasActiveJobs, fetchJobsSafe]);

  const handleSaveServer = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = urlInput.trim().replace(/\/+$/, '');
    const cleanToken = tokenInput.trim();
    cloudRenderClient.updateConfig(cleanUrl, cleanToken);
    onUpdateServerConfig(cleanUrl, cleanToken);
    onTestHealth(cleanUrl, cleanToken);
  };

  const handleDownloadClick = async (job: CloudJobSummary) => {
    setDownloadingId(job.id);
    try {
      await onDownloadCloudMp4(job.id, job.projectTitle);
    } finally {
      setDownloadingId(null);
    }
  };

  const formatBytes = (bytes: number) => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatStamp = (ts: number) => {
    if (!ts) return '';
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const activeCount = cloud.history.filter(
    (j) => j.status === 'queued' || j.status === 'rendering' || j.status === 'uploading'
  ).length;
  const doneCount = cloud.history.filter((j) => j.status === 'done').length;

  return (
    <StudioSheetContainer
      isOpen={isOpen}
      onClose={onClose}
      title="Settings & Cloud Renders"
      subtitle="Monitor live server render progress, download finished MP4s anytime, or configure server"
      icon={<Settings className="w-5 h-5 text-amber-400" />}
    >
      {/* Tabs */}
      <div className="flex gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
        <button
          onClick={() => setActiveTab('jobs')}
          className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
            activeTab === 'jobs'
              ? 'bg-amber-500 text-slate-950'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>Cloud Renders & Downloads</span>
          {activeCount > 0 ? (
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                activeTab === 'jobs'
                  ? 'bg-slate-950 text-amber-400'
                  : 'bg-amber-500 text-slate-950'
              }`}
            >
              {activeCount} LIVE
            </span>
          ) : doneCount > 0 ? (
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                activeTab === 'jobs'
                  ? 'bg-slate-950/20 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {doneCount}
            </span>
          ) : null}
        </button>

        <button
          onClick={() => setActiveTab('server')}
          className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
            activeTab === 'server'
              ? 'bg-amber-500 text-slate-950'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Server className="w-3.5 h-3.5" />
          <span>Server & Connection</span>
        </button>
      </div>

      {activeTab === 'jobs' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-slate-400 flex items-center gap-2">
              {hasActiveJobs && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  LIVE PROGRESS POLLING
                </span>
              )}
              <span>
                {cloud.history.length} render job{cloud.history.length === 1 ? '' : 's'} on server
              </span>
            </div>
            <button
              onClick={() => fetchJobsSafe(false)}
              disabled={isRefreshing}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#181E2C] hover:bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {jobsError && (
            <div className="p-2.5 rounded-xl bg-red-950/40 border border-red-500/40 text-xs text-red-300 flex items-center gap-2">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{jobsError}</span>
            </div>
          )}

          {/* Active local upload progress banner if a job is currently uploading assets before server job ID is created */}
          {cloud.jobStatus === 'uploading' && !cloud.activeJobId && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-amber-200">Uploading Assets to Cloud Server...</span>
                <span className="font-mono font-bold text-amber-400">{cloud.progress}%</span>
              </div>
              <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-200"
                  style={{ width: `${Math.max(4, Math.min(100, cloud.progress))}%` }}
                />
              </div>
              <div className="text-[11px] text-slate-300 truncate">{cloud.message}</div>
            </div>
          )}

          <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
            {cloud.history.length === 0 ? (
              <div className="text-center py-10 px-4 bg-[#0A0D14] border border-slate-800 rounded-xl space-y-1.5">
                <Film className="w-7 h-7 text-slate-600 mx-auto" />
                <div className="text-xs font-semibold text-slate-300">
                  No cloud renders found yet
                </div>
                <div className="text-[11px] text-slate-500">
                  Start a Cloud MP4 Render from the Export sheet — live progress and finished downloads will appear here anytime.
                </div>
              </div>
            ) : (
              cloud.history.map((job) => {
                const isRendering =
                  job.status === 'rendering' ||
                  job.status === 'queued' ||
                  job.status === 'uploading';
                const isDone = job.status === 'done';
                const isFailed = job.status === 'failed' || job.status === 'cancelled';

                return (
                  <div
                    key={job.id}
                    className={`p-3.5 rounded-xl border space-y-2.5 ${
                      isRendering
                        ? 'bg-[#121826] border-amber-500/45'
                        : isDone
                          ? 'bg-[#0A0D14] border-emerald-500/30'
                          : 'bg-[#0A0D14] border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-100 truncate max-w-[240px]">
                            {job.projectTitle || 'Documentary'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                              isDone
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                : isRendering
                                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                  : 'bg-red-500/15 text-red-400 border border-red-500/30'
                            }`}
                          >
                            {isRendering ? `${job.status} · ${job.progress}%` : job.status}
                          </span>
                        </div>

                        <div className="text-[11px] text-slate-400 mt-1 font-mono flex items-center gap-2 flex-wrap">
                          <span>
                            {job.width}x{job.height} @ {job.fps}fps
                          </span>
                          {job.durationMs > 0 && <span>· {formatTimeShort(job.durationMs)}</span>}
                          {job.size > 0 && <span>· {formatBytes(job.size)}</span>}
                          {job.createdAt > 0 && <span>· {formatStamp(job.createdAt)}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isDone && (
                          <button
                            onClick={() => handleDownloadClick(job)}
                            disabled={downloadingId === job.id}
                            className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors"
                          >
                            {downloadingId === job.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            Download MP4
                          </button>
                        )}
                        {isFailed && (
                          <button
                            onClick={() => onRetryCloudJob(job.id)}
                            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1"
                            title="Retry render job"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                            Retry
                          </button>
                        )}
                        <button
                          onClick={() => onDeleteCloudJob(job.id)}
                          className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                          title="Delete render job"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Live Progress Bar for Rendering/Queued */}
                    {isRendering && (
                      <div className="space-y-1">
                        <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-amber-400 transition-all duration-300"
                            style={{ width: `${Math.max(4, Math.min(100, job.progress))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-300 truncate max-w-[280px]">
                            {job.message || 'Processing frames on cloud workers...'}
                          </span>
                          <span className="font-mono text-amber-400 font-semibold flex items-center gap-1 shrink-0">
                            {job.etaSeconds ? (
                              <>
                                <Clock className="w-3 h-3" />~{job.etaSeconds}s left
                              </>
                            ) : (
                              `${job.progress}%`
                            )}
                          </span>
                        </div>
                      </div>
                    )}

                    {isFailed && job.message && (
                      <div className="text-[11px] text-red-400 bg-red-950/30 border border-red-500/20 rounded-lg px-2.5 py-1.5">
                        {job.message}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeTab === 'server' && (
        <form onSubmit={handleSaveServer} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Render Server URL
            </label>
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://documentary-studio-render-server-production.up.railway.app"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs font-mono text-slate-100 focus:outline-hidden focus:border-amber-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Auth Token (Optional)
            </label>
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Leave blank if server uses session cookies"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs font-mono text-slate-100 focus:outline-hidden focus:border-amber-500"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="submit"
              disabled={cloud.checkingHealth}
              className="flex-1 py-2.5 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors"
            >
              {cloud.checkingHealth ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wifi className="w-4 h-4" />
              )}
              Save & Test Connection
            </button>
          </div>

          {cloud.healthOk !== null && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2.5 ${
                cloud.healthOk
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-300'
              }`}
            >
              {cloud.healthOk ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{cloud.healthMessage}</span>
            </div>
          )}

          <div className="p-3 bg-[#0A0D14] border border-slate-800 rounded-xl text-[11px] text-slate-400 space-y-1">
            <div className="font-semibold text-slate-300">Default Railway Render Cluster</div>
            <div className="font-mono text-[10px] text-slate-500 break-all">
              https://documentary-studio-render-server-production.up.railway.app
            </div>
          </div>
        </form>
      )}
    </StudioSheetContainer>
  );
};
