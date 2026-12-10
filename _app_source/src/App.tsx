import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Film,
  FolderKanban,
  Layers,
  Play,
  RotateCcw,
  Square,
  Table2,
} from 'lucide-react';
import type {
  AudioAsset,
  AudioChoice,
  AudioClip,
  CameraKeyframe,
  ClipCameraMode,
  Cue,
  ExportFps,
  ExportResult,
  FreesoundResult,
  ImageAsset,
  ImportReportData,
  MotionGraphicClip,
  PlanEntry,
  ProjectStyle,
  SfxClip,
  SfxMetadata,
  SrtChoice,
  SubtitleStyle,
  TextChoice,
  TimelineClip,
  TimelineSelection,
  TimelineSnapshot,
  TimingMode,
  VideoClip,
} from './types/studio';
import {
  baseOf,
  computeRenamedFilenames,
  escapeCsvCell,
  exportSrt,
  extOf,
  formatStampMs,
  getOrderedMatchedImages,
  MIME_BY_EXT,
  naturalCompare,
  nextCueId,
  parsePrompts,
  parseSrt,
} from './lib/srt';
import {
  analyzeAudioHeadroom,
  BUILT_IN_SFX_METADATA,
  buildClipEnvelopeArray,
  buildMusicDuckingCurve,
  createAudioAsset,
  createBuiltInSfx,
  createBuiltInMusic,
  audioBufferToWavBlob,
  decodeAudioBlob,
  DEFAULT_DUCKING,
  getAudioContext,
  getNormalizeGain,
  playAudioBuffer,
  scheduleClipBuffer,
} from './lib/audio';
import { downloadBlob, makeZip, unzipFile, type UnzippedEntry } from './lib/zip';
import {
  CLOUD_IDLE,
  cancelCloudJob,
  cloudHealth,
  cloudResultUrl,
  getCloudJob,
  loadCloudCfg,
  loadSavedJob,
  saveCloudCfg,
  saveJob,
  submitCloudJob,
  type CloudCfg,
  type CloudState,
} from './lib/cloudRender';
import {
  buildAutoVideoClips,
  createSampleAssets,
  DEFAULT_SUBTITLE_STYLE,
  drawCanvasFrame,
  prefetchClips,
  getMasterClockDurationMs,
  loadImageAsset,
  getBlankBitmap,
  nextClipId,
  nextImageId,
  resizeImageForClaude,
  resolveRenderClips,
} from './lib/renderer';
import {
  computeFrameBudget,
  exportConstantFpsMp4,
  probeExportCapabilities,
  type ExportCapabilities,
} from './lib/exporter';
import {
  applyGlobalStylePreservingEdits,
  cloneSnapshot,
  createEmptyTimelineSnapshot,
  deleteClipInSnapshot,
  duplicateClipInSnapshot,
  getClipFromSnapshot,
  moveClipInSnapshot,
  pasteClipboardAt,
  splitClipAtPlayhead,
  syncAutoSfxForCuts,
  trimClipInSnapshot,
  type ClipboardItem,
} from './lib/timelineActions';
import {
  deleteProjectFromDb,
  exportProjectArchive,
  getCachedSfxFromDb,
  getProjectFromDb,
  getSessionMeta,
  hydrateProjectPayload,
  importProjectArchive,
  listBackupsForProject,
  listProjectsFromDb,
  saveBackupToDb,
  saveCachedSfxToDb,
  saveProjectToDb,
  setSessionMeta,
  type BackupRecord,
  type SavedProjectPayload,
  type SavedProjectRecord,
} from './lib/projectDb';
import { ImportReportPanel } from './components/ImportReportPanel';
import { MotionGraphicsModal } from './components/MotionGraphicsModal';
import { MobileStudioView } from './components/MobileStudioView';
import { MultitrackTimeline } from './components/MultitrackTimeline';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { PropertiesPanel } from './components/PropertiesPanel';
import { SfxLibraryModal } from './components/SfxLibraryModal';
import { SmartMatchPanel } from './components/SmartMatchPanel';
import { SubtitleEditorModal } from './components/SubtitleEditorModal';
import { TimelineTable } from './components/TimelineTable';

const SAMPLE_SRT =
  '1\n00:00:00,000 --> 00:00:03,000\nAdd your SRT, audio and images\n\n2\n00:00:03,000 --> 00:00:06,000\nImages change with your subtitles\n\n3\n00:00:06,000 --> 00:00:09,000\nThen press Create video';

const BASE_SHAPES = [
  { value: '1280x720', label: '16:9 YouTube 720p', tier: 'hd' as const },
  { value: '1920x1080', label: '16:9 YouTube 1080p', tier: 'fhd' as const },
  { value: '2560x1440', label: '16:9 YouTube 1440p', tier: 'qhd' as const },
  { value: '3840x2160', label: '16:9 YouTube 4K', tier: 'uhd' as const },
  { value: '720x1280', label: '9:16 Shorts 720p', tier: 'hd' as const },
  { value: '1080x1920', label: '9:16 Shorts 1080p', tier: 'fhd' as const },
  { value: '1080x1080', label: '1:1 Square 1080p', tier: 'fhd' as const },
];

const DEFAULT_STYLE: ProjectStyle = {
  motion: 'alt',
  allIn: 'cross',
  allOut: 'none',
  allSfx: 'Soft click',
  vol: 0.3,
  mode: 'spread',
  shape: '1280x720',
  fps: 30,
  showSubs: true,
  fill: true,
  ducking: DEFAULT_DUCKING,
  subtitleStyle: DEFAULT_SUBTITLE_STYLE,
};

const DEFAULT_MATCH_HINT =
  'Claude looks at each picture on the server and matches by meaning. Matching by file numbers is offline and does not inspect images.';

function createWorkerTicker(fn: () => void): () => void {
  const blob = new Blob(['setInterval(()=>postMessage(0),33)'], { type: 'text/javascript' });
  const url = URL.createObjectURL(blob);
  const worker = new Worker(url);
  worker.onmessage = fn;
  return () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}

function makeProjectId(): string {
  return `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sfxRef = useRef<Record<string, AudioBuffer> | null>(null);
  const customSfxFilesRef = useRef<Record<string, Blob>>({});
  const sfxMetaRef = useRef<Record<string, SfxMetadata>>({ ...BUILT_IN_SFX_METADATA });
  if (!sfxRef.current) {
    sfxRef.current = createBuiltInSfx();
  }

  const [sfxNames, setSfxNames] = useState<string[]>(() => Object.keys(sfxRef.current || {}));
  const [sfxMetadata, setSfxMetadata] = useState<Record<string, SfxMetadata>>(() => ({
    ...BUILT_IN_SFX_METADATA,
  }));
  const [freesoundConfigured, setFreesoundConfigured] = useState<boolean>(false);
  const [sfxModalOpen, setSfxModalOpen] = useState<boolean>(false);
  const [subtitleModalOpen, setSubtitleModalOpen] = useState<boolean>(false);
  const [motionModalOpen, setMotionModalOpen] = useState<boolean>(false);
  const [mobileViewMode, setMobileViewMode] = useState<boolean>(typeof window === 'undefined' ? true : window.innerWidth < 900);

  // Project identity & persistence state
  const [projectId, setProjectId] = useState<string>(() => makeProjectId());
  const [projectName, setProjectName] = useState<string>('Untitled Documentary');
  const [sample, setSample] = useState<boolean>(true);
  const [style, setStyle] = useState<ProjectStyle>(DEFAULT_STYLE);
  const [exportCaps, setExportCaps] = useState<ExportCapabilities | null>(null);

  // Media assets
  const [images, setImages] = useState<ImageAsset[]>([]);
  const [voiceAsset, setVoiceAsset] = useState<AudioAsset | null>(null);
  const [musicAsset, setMusicAsset] = useState<AudioAsset | null>(null);
  const [promptsText, setPromptsText] = useState<string>('');

  // Multitrack timeline state + undo/redo history
  const [timeline, setTimeline] = useState<TimelineSnapshot>(() => createEmptyTimelineSnapshot());
  const [undoStack, setUndoStack] = useState<TimelineSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<TimelineSnapshot[]>([]);
  const [selection, setSelection] = useState<TimelineSelection | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardItem | null>(null);
  const [playheadMs, setPlayheadMs] = useState<number>(0);
  const [timelineView, setTimelineView] = useState<'multitrack' | 'table'>('multitrack');

  // Playback / export / status
  const [playing, setPlaying] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [status, setStatus] = useState<{ text: string; bad: boolean }>({
    text: 'Showing a sample. Add your own files to replace it.',
    bad: false,
  });
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const cancelLoadRef = useRef(false);
  const [previewJob, setPreviewJob] = useState<{ done: number; total: number } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{
    active: boolean;
    percent: number;
    message: string;
    detail?: string;
    done?: number;
    total?: number;
  }>({
    active: false,
    percent: 0,
    message: '',
    detail: '',
  });

  // Import report & AI matching
  const [importReport, setImportReport] = useState<ImportReportData | null>(null);
  const [matchMsg, setMatchMsg] = useState<{ text: string; bad: boolean }>({
    text: DEFAULT_MATCH_HINT,
    bad: false,
  });
  // Saved projects, backups, crash recovery
  const [projectModalOpen, setProjectModalOpen] = useState<boolean>(false);
  const [savedProjects, setSavedProjects] = useState<SavedProjectRecord[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [recoveryBanner, setRecoveryBanner] = useState<{
    projectName: string;
    backup: BackupRecord;
  } | null>(null);
  const [dirtyVersion, setDirtyVersion] = useState<number>(0);

  const playStopRef = useRef<((finished: boolean) => void) | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const lastAutoBackupVersionRef = useRef<number>(0);
  const dirtyVersionRef = useRef<number>(0);
  dirtyVersionRef.current = dirtyVersion;

  // Refs for fresh closures in keyboard shortcuts and debounced persistence
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;
  const styleRef = useRef(style);
  styleRef.current = style;
  const imagesRef = useRef(images);
  imagesRef.current = images;
  const voiceRef = useRef(voiceAsset);
  voiceRef.current = voiceAsset;
  const musicRef = useRef(musicAsset);
  musicRef.current = musicAsset;
  const playheadRef = useRef(playheadMs);
  playheadRef.current = playheadMs;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const clipboardRef = useRef(clipboard);
  clipboardRef.current = clipboard;
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;
  const projectNameRef = useRef(projectName);
  projectNameRef.current = projectName;
  const sampleRef = useRef(sample);
  sampleRef.current = sample;
  const promptsRef = useRef(promptsText);
  promptsRef.current = promptsText;

  const [canvasW, canvasH] = useMemo(() => style.shape.split('x').map(Number), [style.shape]);

  const totalDurationMs = useMemo(
    () =>
      getMasterClockDurationMs({
        voiceAsset,
        voiceClips: timeline.voiceClips,
        musicClips: timeline.musicClips,
        sfxClips: timeline.sfxClips,
        videoClips: timeline.videoClips,
        motionClips: timeline.motionClips,
        cues: timeline.cues,
        imagesCount: images.length,
      }),
    [
      voiceAsset,
      timeline.voiceClips,
      timeline.musicClips,
      timeline.sfxClips,
      timeline.videoClips,
      timeline.motionClips,
      timeline.cues,
      images.length,
    ]
  );

  const resolvedClips = useMemo(
    () => resolveRenderClips(timeline.videoClips, images, timeline.sfxClips),
    [timeline.videoClips, images, timeline.sfxClips]
  );

  const frameBudget = useMemo(
    () => computeFrameBudget(totalDurationMs, style.fps),
    [totalDurationMs, style.fps]
  );

  const headroomReport = useMemo(
    () =>
      analyzeAudioHeadroom({
        totalDurationMs,
        voiceAsset,
        musicAsset,
        voiceClips: timeline.voiceClips,
        musicClips: timeline.musicClips,
        sfxClips: timeline.sfxClips,
        sfxMap: sfxRef.current || {},
        cues: timeline.cues,
        mutes: timeline.mutes,
        ducking: style.ducking || DEFAULT_DUCKING,
      }),
    [
      totalDurationMs,
      voiceAsset,
      musicAsset,
      timeline.voiceClips,
      timeline.musicClips,
      timeline.sfxClips,
      timeline.cues,
      timeline.mutes,
      style.ducking,
      sfxNames,
    ]
  );

  const say = useCallback((text: string, bad = false) => {
    setStatus({ text, bad });
  }, []);

  const msay = useCallback((text: string, bad = false) => {
    setMatchMsg({ text, bad });
  }, []);

  const buildPayloadFromRefs = useCallback((): SavedProjectPayload => {
    const customSfx = Object.entries(customSfxFilesRef.current).map(([name, file]) => ({
      name,
      file,
      meta: sfxMetaRef.current[name],
    }));
    const v = voiceRef.current;
    const m = musicRef.current;
    return {
      id: projectIdRef.current,
      name: projectNameRef.current,
      sample: sampleRef.current,
      promptsText: promptsRef.current,
      style: styleRef.current,
      timeline: timelineRef.current,
      images: imagesRef.current.map((img) => ({
        id: img.id,
        name: img.name,
        file: img.file,
        prompt: img.prompt,
        cue: img.cue,
        conf: img.conf,
        reason: img.reason,
        by: img.by,
      })),
      voice: v ? { id: v.id, name: v.name, file: v.file } : null,
      music: m ? { id: m.id, name: m.name, file: m.file } : null,
      customSfx,
    };
  }, []);

  const refreshProjectLists = useCallback(async (pid?: string) => {
    try {
      const [allProjects, projBackups] = await Promise.all([
        listProjectsFromDb(),
        listBackupsForProject(pid || projectIdRef.current),
      ]);
      setSavedProjects(allProjects);
      setBackups(projBackups);
    } catch {
      // IndexedDB unavailable in restricted environments
    }
  }, []);

  const markDirty = useCallback(() => {
    if (sampleRef.current) return;
    setDirtyVersion((v) => v + 1);
    setSessionMeta({
      activeProjectId: projectIdRef.current,
      dirty: true,
      lastHeartbeatAt: Date.now(),
    }).catch(() => {});
  }, []);

  const commitTimeline = useCallback(
    (
      nextOrFn: TimelineSnapshot | ((prev: TimelineSnapshot) => TimelineSnapshot),
      options?: { pushHistory?: boolean; markSessionDirty?: boolean }
    ) => {
      const pushHistory = options?.pushHistory !== false;
      const shouldMarkDirty = options?.markSessionDirty !== false;
      const prev = timelineRef.current;
      const next = typeof nextOrFn === 'function' ? nextOrFn(prev) : nextOrFn;
      if (pushHistory) {
        setUndoStack((stack) => [...stack.slice(-59), cloneSnapshot(prev)]);
        setRedoStack([]);
      }
      timelineRef.current = next;
      setTimeline(next);
      setExportResult(null);
      if (shouldMarkDirty) {
        markDirty();
      }
    },
    [markDirty]
  );

  // Probe hardware/browser WebCodecs 1440p & 4K reliability whenever FPS changes
  useEffect(() => {
    let active = true;
    probeExportCapabilities(style.fps).then((caps) => {
      if (!active) return;
      setExportCaps(caps);
      setStyle((curr) => {
        if (curr.shape === '2560x1440' && !caps.qhd1440Supported) {
          return { ...curr, shape: '1920x1080' };
        }
        if (curr.shape === '3840x2160' && !caps.uhd4kSupported) {
          return { ...curr, shape: '1920x1080' };
        }
        return curr;
      });
    });
    return () => {
      active = false;
    };
  }, [style.fps]);

  // Startup: check IndexedDB first for existing user project and last session, only loading sample if no user project exists
  useEffect(() => {
    let active = true;

    (async () => {
      try {
        fetch('/api/health')
          .then((r) => (r.ok ? r.json() : null))
          .then((d: { freesoundConfigured?: boolean } | null) => {
            if (active && d) {
              setFreesoundConfigured(Boolean(d.freesoundConfigured));
            }
          })
          .catch(() => {});

        const [meta, projects] = await Promise.all([getSessionMeta(), listProjectsFromDb()]);
        if (!active) return;
        setSavedProjects(projects);

        if (meta?.mobileViewMode !== undefined) {
          setMobileViewMode(meta.mobileViewMode);
        }

        const targetProjId = meta?.activeProjectId || projects.find((p) => !p.sample)?.id;
        if (targetProjId) {
          const targetProj =
            projects.find((p) => p.id === targetProjId) || (await getProjectFromDb(targetProjId));
          if (targetProj && !targetProj.sample) {
            await loadPayloadIntoStudio(
              targetProj,
              `Resumed project "${targetProj.name}" from where you left off.`
            );
            if (meta?.lastPlayheadMs) {
              setPlayheadMs(meta.lastPlayheadMs);
              drawAtMs(meta.lastPlayheadMs);
            }
            return;
          }
        }

        if (meta?.dirty && meta.activeProjectId) {
          const baks = await listBackupsForProject(meta.activeProjectId);
          const recov = baks.find((b) => b.reason === 'crash-recovery') || baks[0];
          if (recov && !recov.payload.sample) {
            setRecoveryBanner({
              projectName: recov.payload.name,
              backup: recov,
            });
          }
        }
      } catch {
        // Ignore IndexedDB errors if disabled
      }

      // If no saved user project exists, only then initialize the starter sample
      if (!active) return;
      try {
        const made = await createSampleAssets();
        if (!active) return;
        if (!sampleRef.current && imagesRef.current.length > 0) return;
        const sampleCues = parseSrt(SAMPLE_SRT);
        const durMs = getMasterClockDurationMs({
          voiceAsset: null,
          voiceClips: [],
          musicClips: [],
          sfxClips: [],
          videoClips: [],
          cues: sampleCues,
          imagesCount: made.length,
        });
        const autoVideo = buildAutoVideoClips({
          images: made,
          cues: sampleCues,
          durMs,
          mode: DEFAULT_STYLE.mode,
          plan: null,
          allIn: DEFAULT_STYLE.allIn,
          allOut: DEFAULT_STYLE.allOut,
        });
        const snap = syncAutoSfxForCuts(
          {
            ...createEmptyTimelineSnapshot(),
            videoClips: autoVideo,
            cues: sampleCues,
          },
          DEFAULT_STYLE.allSfx,
          Object.keys(sfxRef.current || {}),
          sfxRef.current || {},
          DEFAULT_STYLE.vol
        );
        setImages(made);
        timelineRef.current = snap;
        setTimeline(snap);
      } catch (err) {
        console.error('Failed to initialize sample assets:', err);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  // Debounced auto-save (runs 1.5s after edits for non-sample projects)
  useEffect(() => {
    if (sample || dirtyVersion === 0) return;
    const timer = window.setTimeout(async () => {
      try {
        const payload = buildPayloadFromRefs();
        await saveProjectToDb(payload);
        await saveBackupToDb({
          projectId: payload.id,
          label: 'Auto recovery checkpoint',
          reason: 'crash-recovery',
          payload,
        });
        await setSessionMeta({
          activeProjectId: payload.id,
          dirty: false,
          lastHeartbeatAt: Date.now(),
        });
        setLastSavedAt(Date.now());
        refreshProjectLists(payload.id);
      } catch {
        // Ignore storage quota errors silently in status bar
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [dirtyVersion, sample, buildPayloadFromRefs, refreshProjectLists]);

  // Periodic rolling auto-backup every 90 seconds if modified
  useEffect(() => {
    const interval = window.setInterval(async () => {
      if (sampleRef.current) return;
      if (dirtyVersionRef.current === lastAutoBackupVersionRef.current) return;
      try {
        const payload = buildPayloadFromRefs();
        await saveBackupToDb({
          projectId: payload.id,
          label: `Auto backup (${new Date().toLocaleTimeString()})`,
          reason: 'auto',
          payload,
          maxAutoKeep: 15,
        });
        lastAutoBackupVersionRef.current = dirtyVersionRef.current;
        refreshProjectLists(payload.id);
      } catch {
        // ignore
      }
    }, 90_000);
    return () => window.clearInterval(interval);
  }, [buildPayloadFromRefs, refreshProjectLists]);

  // Warn on tab close if edits have not flushed yet
  useEffect(() => {
    const onBeforeUnload = () => {
      if (!sampleRef.current) {
        const payload = buildPayloadFromRefs();
        saveProjectToDb(payload).catch(() => {});
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [buildPayloadFromRefs]);

  const drawAtMs = useCallback(
    (timeMs: number, overrideSnap?: TimelineSnapshot) => {
      const cv = canvasRef.current;
      if (!cv) return;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      const snap = overrideSnap || timelineRef.current;
      const renderClips = resolveRenderClips(snap.videoClips, imagesRef.current, snap.sfxClips);
      const visibleMotionClips = snap.mutes?.graphics ? [] : snap.motionClips || [];
      const effectiveDur = getMasterClockDurationMs({
        voiceAsset: voiceRef.current,
        voiceClips: snap.voiceClips,
        musicClips: snap.musicClips,
        sfxClips: snap.sfxClips,
        videoClips: snap.videoClips,
        motionClips: snap.motionClips,
        cues: snap.cues,
        imagesCount: imagesRef.current.length,
      });
      drawCanvasFrame({
        ctx,
        width: cv.width,
        height: cv.height,
        timeMs,
        clips: renderClips,
        motionClips: visibleMotionClips,
        cues: snap.cues,
        totalDurationMs: effectiveDur,
        motion: style.motion,
        fill: style.fill,
        showSubs: style.showSubs && !snap.mutes.subtitles,
        subtitleStyle: style.subtitleStyle || DEFAULT_SUBTITLE_STYLE,
      });
      // load full-size pictures for scenes near this time, then redraw once
      void prefetchClips(renderClips, timeMs).then((loaded) => {
        if (loaded && !overrideSnap) drawAtMsRef.current?.(timeMs);
      });
    },
    [style.motion, style.fill, style.showSubs, style.subtitleStyle]
  );

  // keep the screen awake while loading or exporting (a locked phone pauses web pages)
  useEffect(() => {
    if (!(uploadProgress.active || exporting)) return;
    let lock: { release: () => Promise<void> } | null = null;
    let gone = false;
    (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } })
      .wakeLock?.request('screen')
      .then((l) => {
        if (gone) l.release().catch(() => {});
        else lock = l;
      })
      .catch(() => {});
    return () => {
      gone = true;
      lock?.release().catch(() => {});
    };
  }, [uploadProgress.active, exporting]);

  const drawAtMsRef = useRef<((t: number) => void) | null>(null);
  drawAtMsRef.current = (t: number) => drawAtMs(t);

  // Redraw preview frame whenever playhead, timeline, images, or canvas style change while idle
  useEffect(() => {
    if (
      !playing &&
      !exporting &&
      (resolvedClips.length > 0 || (timeline.motionClips?.length ?? 0) > 0)
    ) {
      drawAtMs(playheadMs);
    }
  }, [
    playheadMs,
    timeline,
    images,
    style.motion,
    style.fill,
    style.showSubs,
    style.subtitleStyle,
    canvasW,
    canvasH,
    playing,
    exporting,
    resolvedClips.length,
    drawAtMs,
  ]);

  const haltActiveTask = useCallback(() => {
    if (playStopRef.current) {
      playStopRef.current(false);
    }
    if (exportAbortRef.current) {
      exportAbortRef.current.abort();
    }
  }, []);

  const startPreview = useCallback(
    async (fromMsOverride?: number) => {
      if (playing || exporting) return;
      const snap = timelineRef.current;
      const currentClips = resolveRenderClips(snap.videoClips, imagesRef.current, snap.sfxClips);
      if (!currentClips.length && !(snap.motionClips?.length)) {
        say('Add at least one image or motion graphic first.', true);
        return;
      }

      const startAtMs =
        typeof fromMsOverride === 'number'
          ? Math.max(0, Math.min(totalDurationMs, fromMsOverride))
          : playheadRef.current >= totalDurationMs - 80
            ? 0
            : playheadRef.current;

      setPlaying(true);
      const ac = getAudioContext();
      const nodes: AudioScheduledSourceNode[] = [];
      let killTicker: (() => void) | null = null;

      try {
        await ac.resume();
        const t0 = ac.currentTime + 0.08;
        const sfxMap = sfxRef.current || {};
        const ducking = styleRef.current.ducking || DEFAULT_DUCKING;
        const duckCurve = buildMusicDuckingCurve({
          totalDurationMs,
          voiceAsset: voiceRef.current,
          voiceClips: snap.voiceClips,
          cues: snap.cues,
          voiceMuted: snap.mutes.voice,
          ducking,
        });

        if (!snap.mutes.voice && voiceRef.current) {
          for (const vc of snap.voiceClips) {
            if (vc.endMs <= startAtMs) continue;
            const clipPlayStart = Math.max(startAtMs, vc.startMs);
            const when = t0 + (clipPlayStart - startAtMs) / 1000;
            const offsetSec = (vc.offsetMs + (clipPlayStart - vc.startMs)) / 1000;
            const maxRemSec = Math.max(0, voiceRef.current.buf.duration - offsetSec);
            const durSec = Math.min(maxRemSec, (vc.endMs - clipPlayStart) / 1000);
            if (durSec > 0.01) {
              const norm = getNormalizeGain(voiceRef.current.buf, vc.normalize);
              const env = buildClipEnvelopeArray({
                clipStartMs: vc.startMs,
                clipEndMs: clipPlayStart + durSec * 1000,
                playStartMs: clipPlayStart,
                baseVolume: vc.volume,
                fadeInMs: vc.fadeInMs,
                fadeOutMs: vc.fadeOutMs,
                normalizeGain: norm,
                volumeKeyframes: vc.volumeKeyframes,
              });
              nodes.push(
                scheduleClipBuffer({
                  ac,
                  dest: ac.destination,
                  buf: voiceRef.current.buf,
                  when,
                  offsetSec,
                  durationSec: durSec,
                  envelope: env,
                })
              );
            }
          }
        }

        if (!snap.mutes.music && musicRef.current) {
          for (const mc of snap.musicClips) {
            if (mc.endMs <= startAtMs) continue;
            const clipPlayStart = Math.max(startAtMs, mc.startMs);
            const when = t0 + (clipPlayStart - startAtMs) / 1000;
            const offsetSec = (mc.offsetMs + (clipPlayStart - mc.startMs)) / 1000;
            const maxRemSec = Math.max(0, musicRef.current.buf.duration - offsetSec);
            const durSec = Math.min(maxRemSec, (mc.endMs - clipPlayStart) / 1000);
            if (durSec > 0.01) {
              const norm = getNormalizeGain(musicRef.current.buf, mc.normalize);
              const env = buildClipEnvelopeArray({
                clipStartMs: mc.startMs,
                clipEndMs: clipPlayStart + durSec * 1000,
                playStartMs: clipPlayStart,
                baseVolume: mc.volume,
                fadeInMs: mc.fadeInMs,
                fadeOutMs: mc.fadeOutMs,
                normalizeGain: norm,
                volumeKeyframes: mc.volumeKeyframes,
                duckingCurve: duckCurve,
                duckEnabled: ducking.enabled,
              });
              nodes.push(
                scheduleClipBuffer({
                  ac,
                  dest: ac.destination,
                  buf: musicRef.current.buf,
                  when,
                  offsetSec,
                  durationSec: durSec,
                  envelope: env,
                })
              );
            }
          }
        }

        if (!snap.mutes.sfx) {
          for (const sc of snap.sfxClips) {
            const buf = sfxMap[sc.sfxName];
            if (!buf || sc.endMs <= startAtMs) continue;
            const rate = Math.max(0.25, Math.min(4, sc.playbackRate ?? 1));
            const clipPlayStart = Math.max(startAtMs, sc.startMs);
            const rawOffsetSec = ((clipPlayStart - sc.startMs) / 1000) * rate;
            const maxDurSec = sc.loop
              ? (sc.endMs - clipPlayStart) / 1000
              : Math.min((sc.endMs - clipPlayStart) / 1000, Math.max(0, (buf.duration - rawOffsetSec) / rate));
            if (maxDurSec > 0.01) {
              const when = t0 + (clipPlayStart - startAtMs) / 1000;
              const env = buildClipEnvelopeArray({
                clipStartMs: sc.startMs,
                clipEndMs: clipPlayStart + maxDurSec * 1000,
                playStartMs: clipPlayStart,
                baseVolume: sc.volume,
                fadeInMs: sc.fadeInMs,
                fadeOutMs: sc.fadeOutMs,
                volumeKeyframes: sc.volumeKeyframes,
              });
              nodes.push(
                scheduleClipBuffer({
                  ac,
                  dest: ac.destination,
                  buf,
                  when,
                  offsetSec: rawOffsetSec,
                  durationSec: maxDurSec,
                  envelope: env,
                  playbackRate: rate,
                  loop: Boolean(sc.loop),
                })
              );
            }
          }
        }

        drawAtMs(startAtMs);

        const stopJob = (finished: boolean) => {
          if (killTicker) killTicker();
          nodes.forEach((n) => {
            try {
              n.stop();
            } catch {
              // ignore
            }
          });
          playStopRef.current = null;
          setPlaying(false);
          if (finished) {
            setPlayheadMs(0);
            setProgress(0);
          }
          say(finished ? 'Preview finished.' : 'Paused.');
        };

        playStopRef.current = stopJob;
        killTicker = createWorkerTicker(() => {
          const elapsedSec = ac.currentTime - t0;
          const currentMs = startAtMs + Math.round(elapsedSec * 1000);
          if (currentMs >= totalDurationMs) {
            stopJob(true);
            return;
          }
          const safeMs = Math.max(0, currentMs);
          setPlayheadMs(safeMs);
          drawAtMs(safeMs);
          setProgress(totalDurationMs > 0 ? safeMs / totalDurationMs : 0);
          say(`Playing: ${(safeMs / 1000).toFixed(2)} / ${(totalDurationMs / 1000).toFixed(2)} s`);
        });
      } catch (err) {
        if (killTicker) killTicker();
        nodes.forEach((n) => {
          try {
            n.stop();
          } catch {
            // ignore
          }
        });
        playStopRef.current = null;
        setPlaying(false);
        say(err instanceof Error ? err.message : 'Preview failed.', true);
      }
    },
    [playing, exporting, totalDurationMs, drawAtMs, say]
  );

  const togglePlayPause = useCallback(() => {
    if (playing) {
      haltActiveTask();
    } else if (!exporting) {
      startPreview();
    }
  }, [
    playing,
    exporting,
    haltActiveTask,
    startPreview,
  ]);

  // Undo & Redo handlers
  const handleUndo = useCallback(() => {
    if (playing || exporting || undoStack.length === 0) return;
    const prevSnap = undoStack[undoStack.length - 1];
    const currentSnap = timelineRef.current;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-59), cloneSnapshot(currentSnap)]);
    timelineRef.current = prevSnap;
    setTimeline(prevSnap);
    setSelection(null);
    setExportResult(null);
    markDirty();
    say('Undid last timeline edit.');
  }, [playing, exporting, undoStack, markDirty, say]);

  const handleRedo = useCallback(() => {
    if (playing || exporting || redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    const currentSnap = timelineRef.current;
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-59), cloneSnapshot(currentSnap)]);
    timelineRef.current = nextSnap;
    setTimeline(nextSnap);
    setSelection(null);
    setExportResult(null);
    markDirty();
    say('Redid timeline edit.');
  }, [playing, exporting, redoStack, markDirty, say]);

  // Timeline edit actions
  const findTargetSelectionForSplit = useCallback((): TimelineSelection | null => {
    const sel = selectionRef.current;
    if (sel) return sel;
    const ms = playheadRef.current;
    const snap = timelineRef.current;
    const vid = snap.videoClips.find((c) => ms > c.startMs + 80 && ms < c.endMs - 80);
    if (vid) return { track: 'video', id: vid.id };
    const gfx = (snap.motionClips || []).find((c) => ms > c.startMs + 120 && ms < c.endMs - 120);
    if (gfx) return { track: 'graphics', id: gfx.id };
    const cue = snap.cues.find((c) => ms > c.startMs + 80 && ms < c.endMs - 80);
    if (cue) return { track: 'subtitles', id: cue.id };
    const vo = snap.voiceClips.find((c) => ms > c.startMs + 80 && ms < c.endMs - 80);
    if (vo) return { track: 'voice', id: vo.id };
    const bgm = snap.musicClips.find((c) => ms > c.startMs + 80 && ms < c.endMs - 80);
    if (bgm) return { track: 'music', id: bgm.id };
    return null;
  }, []);

  const handleSplit = useCallback(() => {
    const target = findTargetSelectionForSplit();
    if (!target) {
      say('Move the playhead inside a clip to split it.', true);
      return;
    }
    const res = splitClipAtPlayhead(timelineRef.current, target, playheadRef.current);
    if (!res) {
      say('Playhead is too close to the edge of that clip to split.', true);
      return;
    }
    commitTimeline(res.snapshot);
    setSelection({ track: target.track, id: res.newId });
    say('Clip split at playhead.');
  }, [findTargetSelectionForSplit, commitTimeline, say]);

  const handleDuplicate = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel) return;
    const res = duplicateClipInSnapshot(timelineRef.current, sel);
    if (!res) return;
    commitTimeline(res.snapshot);
    setSelection({ track: sel.track, id: res.newId });
    say('Duplicated selected clip.');
  }, [commitTimeline, say]);

  const handleDelete = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel) return;
    const next = deleteClipInSnapshot(timelineRef.current, sel);
    commitTimeline(next);
    setSelection(null);
    say('Deleted selected clip.');
  }, [commitTimeline, say]);

  const handleCopy = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel) return;
    const item = getClipFromSnapshot(timelineRef.current, sel);
    if (item) {
      setClipboard(item);
      say('Copied clip to clipboard.');
    }
  }, [say]);

  const handlePaste = useCallback(() => {
    const item = clipboardRef.current;
    if (!item) return;
    const res = pasteClipboardAt(timelineRef.current, item, playheadRef.current);
    commitTimeline(res.snapshot);
    setSelection(res.selection);
    say('Pasted clip at playhead.');
  }, [commitTimeline, say]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayPause();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCopy();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        handlePaste();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicate();
        return;
      }
      if (!mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSplit();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectionRef.current) {
          e.preventDefault();
          handleDelete();
        }
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const step = e.shiftKey ? 1000 : 100;
        setPlayheadMs((p) => Math.max(0, p - step));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 1000 : 100;
        setPlayheadMs((p) => Math.min(totalDurationMs, p + step));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    togglePlayPause,
    handleUndo,
    handleRedo,
    handleCopy,
    handlePaste,
    handleDuplicate,
    handleSplit,
    handleDelete,
    totalDurationMs,
  ]);

  // Style update preserving all manual edits!
  const handleUpdateStyle = useCallback(
    <K extends keyof ProjectStyle>(key: K, value: ProjectStyle[K]) => {
      const nextStyle = { ...styleRef.current, [key]: value };
      styleRef.current = nextStyle;
      setStyle(nextStyle);
      setExportResult(null);

      if (key === 'allIn' || key === 'allOut' || key === 'allSfx' || key === 'vol') {
        const updated = applyGlobalStylePreservingEdits(
          timelineRef.current,
          nextStyle,
          sfxNames,
          sfxRef.current || {}
        );
        commitTimeline(updated);
      } else if (key === 'mode') {
        if (!timelineRef.current.hasManualVideoTiming && imagesRef.current.length > 0) {
          const snap = timelineRef.current;
          const durMs = getMasterClockDurationMs({
            voiceAsset: voiceRef.current,
            voiceClips: snap.voiceClips,
            musicClips: snap.musicClips,
            sfxClips: snap.sfxClips,
            videoClips: [],
            cues: snap.cues,
            imagesCount: imagesRef.current.length,
          });
          const rebuilt = buildAutoVideoClips({
            images: imagesRef.current,
            cues: snap.cues,
            durMs,
            mode: nextStyle.mode,
            plan: null,
            allIn: nextStyle.allIn,
            allOut: nextStyle.allOut,
          });
          const nextSnap = syncAutoSfxForCuts(
            { ...snap, videoClips: rebuilt, hasManualVideoTiming: false },
            nextStyle.allSfx,
            sfxNames,
            sfxRef.current || {},
            nextStyle.vol
          );
          commitTimeline(nextSnap);
        } else {
          markDirty();
          say('Timing mode saved. Your manual timeline edits were kept.');
        }
      } else {
        markDirty();
      }
    },
    [sfxNames, commitTimeline, markDirty, say]
  );

  // Rebuild auto video & SFX after uploading media or resetting timing
  const rebuildVideoTrack = useCallback(
    (params: {
      nextImages: ImageAsset[];
      nextCues: Cue[];
      nextVoice: AudioAsset | null;
      nextMusic: AudioAsset | null;
      nextVoiceClips?: AudioClip[];
      nextMusicClips?: AudioClip[];
      plan: PlanEntry[] | null;
      resetManualTiming?: boolean;
      pushHistory?: boolean;
    }) => {
      const prev = timelineRef.current;
      const curStyle = styleRef.current;
      const vClips = params.nextVoiceClips ?? prev.voiceClips;
      const mClips = params.nextMusicClips ?? prev.musicClips;
      const durMs = getMasterClockDurationMs({
        voiceAsset: params.nextVoice,
        voiceClips: vClips,
        musicClips: mClips,
        sfxClips: prev.sfxClips,
        videoClips: [],
        cues: params.nextCues,
        imagesCount: params.nextImages.length,
      });
      const autoVideo = buildAutoVideoClips({
        images: params.nextImages,
        cues: params.nextCues,
        durMs,
        mode: curStyle.mode,
        plan: params.plan,
        allIn: curStyle.allIn,
        allOut: curStyle.allOut,
      });
      const nextSnap = syncAutoSfxForCuts(
        {
          ...prev,
          videoClips: autoVideo,
          voiceClips: vClips,
          musicClips: mClips,
          cues: params.nextCues,
          suppressedAutoSfxKeys: params.resetManualTiming ? [] : prev.suppressedAutoSfxKeys,
          hasManualVideoTiming: false,
        },
        curStyle.allSfx,
        sfxNames,
        sfxRef.current || {},
        curStyle.vol
      );
      commitTimeline(nextSnap, {
        pushHistory: params.pushHistory ?? false,
        markSessionDirty: true,
      });
    },
    [sfxNames, commitTimeline]
  );

  // Start MP4 Export
  // ---------- render on server ----------
  const [cloudCfg, setCloudCfg] = useState<CloudCfg>(() => loadCloudCfg());
  const [cloud, setCloud] = useState<CloudState>(() => {
    const j = loadSavedJob();
    return j ? { ...CLOUD_IDLE, phase: 'queued', jobId: j.id, message: 'Checking your render…' } : CLOUD_IDLE;
  });
  const [cloudTestMsg, setCloudTestMsg] = useState('');
  const cloudAbortRef = useRef<AbortController | null>(null);
  const cloudNotifiedRef = useRef('');

  const handleCloudCfg = (cfg: CloudCfg) => {
    setCloudCfg(cfg);
    saveCloudCfg(cfg);
  };
  const handleCloudTest = async () => {
    setCloudTestMsg('Testing…');
    try {
      setCloudTestMsg(await cloudHealth(cloudCfg));
    } catch (e) {
      setCloudTestMsg(e instanceof Error ? `Failed: ${e.message}` : 'Failed.');
    }
  };

  // keep checking a running job (also after you close and reopen the page)
  useEffect(() => {
    if (!cloud.jobId || !['queued', 'rendering', 'uploading'].includes(cloud.phase) || cloud.phase === 'uploading') return;
    if (!cloudCfg.url) return;
    let stop = false;
    const tick = async () => {
      try {
        const st = await getCloudJob(cloudCfg, cloud.jobId);
        if (stop) return;
        setCloud(st);
        if (st.phase === 'done' && cloudNotifiedRef.current !== st.jobId) {
          cloudNotifiedRef.current = st.jobId;
          try {
            if ('Notification' in window && Notification.permission === 'granted') {
              new Notification('Your video is ready', { body: 'Open Documentary Studio to download it.' });
            }
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* server temporarily unreachable: keep trying */
      }
    };
    void tick();
    const t = window.setInterval(tick, 3000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [cloud.jobId, cloud.phase, cloudCfg]);

  const handleCloudRender = async () => {
    if (playing || exporting || cloud.phase === 'uploading') return;
    if (!cloudCfg.url.trim()) {
      say('Enter your render server address first.', true);
      return;
    }
    const snap = timelineRef.current;
    const renderClips = resolveRenderClips(snap.videoClips, images, snap.sfxClips);
    if (!renderClips.length && !(snap.motionClips?.length)) {
      say('Add at least one image first.', true);
      return;
    }
    try {
      if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
    } catch {
      /* ignore */
    }
    const controller = new AbortController();
    cloudAbortRef.current = controller;
    setCloud({ ...CLOUD_IDLE, phase: 'uploading', message: 'Preparing…' });
    try {
      const budget = computeFrameBudget(totalDurationMs, style.fps);
      const usedSfx = new Set(snap.sfxClips.map((c) => c.sfxName));
      const sfxFiles: Record<string, Blob> = {};
      for (const n of usedSfx) {
        const custom = customSfxFilesRef.current[n];
        if (custom) sfxFiles[n] = custom;
        else if (sfxRef.current?.[n]) sfxFiles[n] = audioBufferToWavBlob(sfxRef.current[n]);
      }
      const id = await submitCloudJob(
        cloudCfg,
        {
          width: canvasW,
          height: canvasH,
          fps: style.fps,
          masterClockMs: budget.masterClockMs,
          frameCount: budget.frameCount,
          clips: renderClips,
          voice: voiceAsset ? { file: voiceAsset.file, name: voiceAsset.name } : null,
          music: musicAsset ? { file: musicAsset.file, name: musicAsset.name } : null,
          sfxFiles,
          rest: {
            motionClips: snap.motionClips || [],
            cues: snap.cues,
            voiceClips: snap.voiceClips,
            musicClips: snap.musicClips,
            sfxClips: snap.sfxClips,
            mutes: snap.mutes,
            ducking: style.ducking || DEFAULT_DUCKING,
            motion: style.motion,
            fill: style.fill,
            showSubs: style.showSubs,
            subtitleStyle: style.subtitleStyle || DEFAULT_SUBTITLE_STYLE,
          },
        },
        (ratio, msg) => setCloud({ ...CLOUD_IDLE, phase: 'uploading', progress: ratio, message: msg }),
        controller.signal
      );
      setCloud({ ...CLOUD_IDLE, phase: 'queued', jobId: id, message: 'Uploaded. The server is starting.' });
      say('Uploaded. You can close the app. Come back later to download.');
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === 'AbortError';
      saveJob(null);
      setCloud({ ...CLOUD_IDLE, phase: aborted ? 'cancelled' : 'failed', message: aborted ? 'Cancelled.' : e instanceof Error ? e.message : 'Upload failed.' });
    } finally {
      cloudAbortRef.current = null;
    }
  };
  const handleCloudCancel = async () => {
    cloudAbortRef.current?.abort();
    if (cloud.jobId) await cancelCloudJob(cloudCfg, cloud.jobId);
    saveJob(null);
    setCloud({ ...CLOUD_IDLE, phase: 'cancelled', message: 'Cancelled.' });
  };
  const handleCloudDownload = () => {
    if (!cloud.jobId) return;
    const a = document.createElement('a');
    a.href = cloudResultUrl(cloudCfg, cloud.jobId);
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  const handleCloudForget = () => {
    saveJob(null);
    setCloud(CLOUD_IDLE);
  };

  const startMp4Export = async () => {
    if (playing || exporting) return;
    const snap = timelineRef.current;
    const renderClips = resolveRenderClips(snap.videoClips, images, snap.sfxClips);
    if (!renderClips.length && !(snap.motionClips?.length)) {
      say('Add at least one image or motion graphic first.', true);
      return;
    }

    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExporting(true);
    setExportResult(null);
    setProgress(0);

    try {
      const res = await exportConstantFpsMp4({
        width: canvasW,
        height: canvasH,
        fps: style.fps,
        masterClockMs: totalDurationMs,
        clips: renderClips,
        motionClips: snap.motionClips || [],
        cues: snap.cues,
        voiceAsset,
        musicAsset,
        voiceClips: snap.voiceClips,
        musicClips: snap.musicClips,
        sfxClips: snap.sfxClips,
        sfxMap: sfxRef.current || {},
        mutes: snap.mutes,
        ducking: style.ducking || DEFAULT_DUCKING,
        motion: style.motion,
        fill: style.fill,
        showSubs: style.showSubs,
        subtitleStyle: style.subtitleStyle || DEFAULT_SUBTITLE_STYLE,
        signal: controller.signal,
        onProgress: (ratio, msg) => {
          setProgress(ratio);
          say(msg);
        },
      });
      setExportResult(res);
      setProgress(1);
      const offsetText = res.inspection
        ? ` · Measured A/V offset: ${res.inspection.avStartOffsetMs} ms`
        : '';
      const clipNote = res.audioClipping
        ? ' (Audio peak clipped — consider lowering mix volumes)'
        : '';
      say(
        `MP4 ready (${(res.blob.size / 1048576).toFixed(1)} MB, ${res.frameCount} frames @ ${res.fps} FPS${offsetText}).${clipNote} Press Save video.`
      );
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      say(
        isAbort
          ? 'Export cancelled.'
          : err instanceof Error
            ? err.message
            : 'MP4 export failed.',
        !isAbort
      );
    } finally {
      exportAbortRef.current = null;
      setExporting(false);
    }
  };

  const handleSaveVideo = () => {
    if (!exportResult) return;
    downloadBlob(exportResult.name, exportResult.blob);
    say(`Saved ${exportResult.name}`);
  };

  // File Uploads
  const handleSrtUpload = async (file: File) => {
    const parsed = parseSrt(await file.text());
    if (!parsed.length) {
      say('No timed lines found in that file. Check that it is an .srt file.', true);
      return;
    }
    haltActiveTask();
    const wasSample = sampleRef.current;
    const nextImages = wasSample ? [] : imagesRef.current.map((m) => ({ ...m, cue: null }));
    const nextVoice = wasSample ? null : voiceRef.current;
    const nextMusic = wasSample ? null : musicRef.current;
    const nextVClips = wasSample ? [] : timelineRef.current.voiceClips;
    const nextMClips = wasSample ? [] : timelineRef.current.musicClips;

    if (wasSample) {
      sampleRef.current = false;
      setSample(false);
      setVoiceAsset(null);
      setMusicAsset(null);
      setImages([]);
      setProjectName(baseOf(file.name) || 'Untitled Documentary');
    } else {
      setImages(nextImages);
    }
    imagesRef.current = nextImages;
    voiceRef.current = nextVoice;
    musicRef.current = nextMusic;
    setImportReport(null);

    if (!wasSample && timelineRef.current.hasManualVideoTiming) {
      commitTimeline({ ...timelineRef.current, cues: parsed });
    } else {
      rebuildVideoTrack({
        nextImages,
        nextCues: parsed,
        nextVoice,
        nextMusic,
        nextVoiceClips: nextVClips,
        nextMusicClips: nextMClips,
        plan: null,
        pushHistory: !wasSample,
      });
    }
    say(
      nextImages.length
        ? `${nextImages.length} images, ${parsed.length} subtitle lines.`
        : `Loaded ${parsed.length} subtitle lines.`
    );
  };

  const handleAudioUpload = async (file: File) => {
    say('Reading voiceover audio…');
    try {
      const asset = await createAudioAsset(file, file.name);
      haltActiveTask();
      const wasSample = sampleRef.current;
      const nextImages = wasSample ? [] : imagesRef.current;
      const nextCues = wasSample ? [] : timelineRef.current.cues;
      const nextMusic = wasSample ? null : musicRef.current;
      const nextMClips = wasSample ? [] : timelineRef.current.musicClips;
      const nextVClips: AudioClip[] = [
        {
          id: nextClipId('vo'),
          assetId: asset.id,
          name: asset.name,
          startMs: 0,
          endMs: asset.durationMs,
          offsetMs: 0,
          volume: 1,
        },
      ];

      if (wasSample) {
        sampleRef.current = false;
        setSample(false);
        setImages([]);
        setMusicAsset(null);
        setProjectName(baseOf(file.name) || 'Untitled Documentary');
      }
      setVoiceAsset(asset);
      voiceRef.current = asset;
      imagesRef.current = nextImages;
      musicRef.current = nextMusic;
      setImportReport(null);

      if (!wasSample && timelineRef.current.hasManualVideoTiming) {
        commitTimeline({ ...timelineRef.current, voiceClips: nextVClips });
      } else {
        rebuildVideoTrack({
          nextImages,
          nextCues,
          nextVoice: asset,
          nextMusic,
          nextVoiceClips: nextVClips,
          nextMusicClips: nextMClips,
          plan: null,
          pushHistory: !wasSample,
        });
      }
      say(`Loaded voiceover master clock: ${(asset.durationMs / 1000).toFixed(3)} s (${asset.durationMs} ms).`);
    } catch {
      say('Could not read that audio. Try MP3 or WAV.', true);
    }
  };

  const handleMusicUpload = async (file: File) => {
    say('Reading background music…');
    try {
      const asset = await createAudioAsset(file, file.name);
      haltActiveTask();
      if (sampleRef.current) {
        sampleRef.current = false;
        setSample(false);
        setImages([]);
        imagesRef.current = [];
        setVoiceAsset(null);
        voiceRef.current = null;
      }
      setMusicAsset(asset);
      musicRef.current = asset;
      const targetDur = voiceRef.current ? Math.min(asset.durationMs, voiceRef.current.durationMs) : asset.durationMs;
      const nextMClips: AudioClip[] = [
        {
          id: nextClipId('bgm'),
          assetId: asset.id,
          name: asset.name,
          startMs: 0,
          endMs: Math.max(100, targetDur),
          offsetMs: 0,
          volume: 0.25,
        },
      ];
      commitTimeline({
        ...timelineRef.current,
        musicClips: nextMClips,
      });
      say(`Loaded music track: ${asset.name} (${(asset.durationMs / 1000).toFixed(2)} s).`);
    } catch {
      say('Could not read that music file. Try MP3 or WAV.', true);
    }
  };

  const handleImagesUpload = async (fileList: FileList) => {
    const files = Array.from(fileList).sort((a, b) => naturalCompare(a.name, b.name));
    if (!files.length) return;
    setUploadProgress({
      active: true,
      percent: 5,
      message: `Uploading ${files.length} images...`,
      detail: 'Starting image loading...',
    });
    say(`Reading ${files.length} images…`);
    // Instant add: scenes appear at once with a blank preview; the real previews fill in in the background.
    const blank = await getBlankBitmap();
    const loaded: ImageAsset[] = files.map((f) => ({
      id: nextImageId(),
      bm: blank,
      name: f.name,
      file: f,
      thumb: '',
      prompt: null,
      cue: null,
      conf: null,
      reason: '',
      by: '',
    }));
    const bad = 0;
    cancelLoadRef.current = false;
    const fresh = loaded;
    // Adding more images keeps the ones already loaded (so you can add in several batches).
    const keep = sampleRef.current ? [] : imagesRef.current;
    const have = new Set(keep.map((m) => `${m.name}|${(m.file as Blob).size}`));
    const added = fresh.filter((m) => !have.has(`${m.name}|${(m.file as Blob).size}`));
    const skippedDup = fresh.length - added.length;
    const out: ImageAsset[] = [...keep, ...added].sort((x, y) => naturalCompare(x.name, y.name));
    setUploadProgress({
      active: true,
      percent: 94,
      message: 'Building video timeline and caching assets...',
      detail: `${out.length} images ready`,
    });
    if (!out.length) {
      setUploadProgress({ active: false, percent: 0, message: '', detail: '' });
      say('Could not read those images. Use JPG, PNG or WEBP.', true);
      return;
    }
    haltActiveTask();
    const wasSample = sampleRef.current;
    const nextCues = wasSample ? [] : timelineRef.current.cues;
    const nextVoice = wasSample ? null : voiceRef.current;
    const nextMusic = wasSample ? null : musicRef.current;
    const nextVClips = wasSample ? [] : timelineRef.current.voiceClips;
    const nextMClips = wasSample ? [] : timelineRef.current.musicClips;

    if (wasSample) {
      sampleRef.current = false;
      setSample(false);
      setVoiceAsset(null);
      setMusicAsset(null);
      voiceRef.current = null;
      musicRef.current = null;
    }
    setImages(out);
    imagesRef.current = out;
    setImportReport(null);

    rebuildVideoTrack({
      nextImages: out,
      nextCues,
      nextVoice,
      nextMusic,
      nextVoiceClips: nextVClips,
      nextMusicClips: nextMClips,
      plan: null,
      resetManualTiming: true,
      pushHistory: !wasSample,
    });

    setUploadProgress({
      active: true,
      percent: 100,
      message: 'All images uploaded & ready!',
      detail: `${out.length} images loaded`,
    });
    setTimeout(() => {
      setUploadProgress((p) => ({ ...p, active: false }));
    }, 300);

    say(`Now ${out.length} images (${added.length} added${skippedDup ? `, ${skippedDup} already loaded` : ''}).`);

    // Background: build the real small previews, a few at a time, and swap them in in batches.
    const todo = added.slice();
    let finished = 0;
    let pending = new Map<string, ImageAsset>();
    let badNames: string[] = [];
    const flush = () => {
      if (!pending.size) return;
      const batch = pending;
      pending = new Map();
      setImages((prev) => {
        const next = prev.map((a) => {
          const r = batch.get(a.id);
          return r ? { ...a, bm: r.bm, thumb: r.thumb } : a;
        });
        imagesRef.current = next;
        return next;
      });
    };
    setPreviewJob({ done: 0, total: todo.length });
    let cur = 0;
    const bgWorker = async () => {
      while (cur < todo.length) {
        const a = todo[cur++];
        try {
          const real = await loadImageAsset(a.file as Blob, a.name, a.id);
          pending.set(a.id, real);
        } catch {
          badNames.push(a.name);
        }
        finished++;
        if (finished % 100 === 0 || finished === todo.length) flush();
        if (finished % 25 === 0 || finished === todo.length) {
          setPreviewJob(finished === todo.length ? null : { done: finished, total: todo.length });
          await new Promise((r) => setTimeout(r, 0));
        }
      }
    };
    await Promise.all([bgWorker(), bgWorker(), bgWorker(), bgWorker()]);
    flush();
    setPreviewJob(null);
    if (badNames.length) {
      say(`${badNames.length} image(s) could not be read: ${badNames.slice(0, 3).join(', ')}${badNames.length > 3 ? '…' : ''}`, true);
    }
  };

  const handleAddBuiltInMusic = async (name: string) => {
    say(`Creating "${name}"…`);
    const buf = createBuiltInMusic(name);
    await handleMusicUpload(new File([audioBufferToWavBlob(buf)], `${name}.wav`, { type: 'audio/wav' }));
  };

  const handleSfxUpload = async (
    fileList: FileList,
    customCredit?: { author: string; license: string }
  ) => {
    let last = '';
    let bad = 0;
    const sfxMap = sfxRef.current || {};
    const author = customCredit?.author?.trim() || 'User Upload';
    const license = customCredit?.license?.trim() || 'Royalty-free / Custom Upload';
    for (const f of Array.from(fileList)) {
      try {
        const key = f.name.replace(/\.[^.]+$/, '');
        sfxMap[key] = await decodeAudioBlob(f);
        customSfxFilesRef.current[key] = f;
        sfxMetaRef.current[key] = {
          sourceKind: 'upload',
          license,
          author,
          attribution: `"${key}" by ${author} — ${license}`,
        };
        last = key;
      } catch {
        bad++;
      }
    }
    if (last) {
      const nextNames = Object.keys(sfxMap);
      setSfxNames(nextNames);
      setSfxMetadata({ ...sfxMetaRef.current });
      handleUpdateStyle('allSfx', last);
      say('Sound effect added and applied to cuts.');
    }
    if (bad) {
      say(`${bad} sound file(s) could not be read.`, true);
    }
  };

  const handleZipImport = async (input: File | FileList | File[]) => {
    const rawFiles: File[] =
      input instanceof File ? [input] : Array.from(input);
    if (!rawFiles.length) return;
    setUploadProgress({
      active: true,
      percent: 5,
      message: `Unpacking ${rawFiles.length > 1 ? `${rawFiles.length} ZIP files` : rawFiles[0].name}…`,
      detail: 'Opening archive...',
    });
    say(`Opening ${rawFiles.length > 1 ? `${rawFiles.length} ZIP files` : rawFiles[0].name}…`);
    try {
      const allFiles: UnzippedEntry[] = [];
      const failedNotes: string[] = [];
      for (let z = 0; z < rawFiles.length; z++) {
        const file = rawFiles[z];
        setUploadProgress({
          active: true,
          percent: Math.round(5 + ((z + 1) / rawFiles.length) * 20),
          message: `Unpacking ZIP archive ${z + 1} of ${rawFiles.length}…`,
          detail: file.name,
        });
        say(`Unpacking ZIP ${z + 1} of ${rawFiles.length}: ${file.name}…`);
        cancelLoadRef.current = false;
        const { files, failed } = await unzipFile(file, (d, total, nm) => {
          setUploadProgress({
            active: true,
            percent: Math.round(5 + (d / total) * 25),
            message: 'Unpacking ZIP',
            detail: nm,
            done: d,
            total,
          });
          return !cancelLoadRef.current;
        });
        allFiles.push(...files);
        failedNotes.push(...failed);
      }
      allFiles.sort((a, b) => naturalCompare(a.name, b.name));
      const pics: ImageAsset[] = [];
      const auds: AudioChoice[] = [];
      const srts: SrtChoice[] = [];
      const texts: TextChoice[] = [];
      const notes = failedNotes.slice();
      const seen = new Map<string, string>();
      const sizeSeen = new Map<number, { name: string; blob: Blob; hash: string }>();
      let done = 0;

      for (let i = 0; i < allFiles.length; i++) {
        const f = allFiles[i];
        if (cancelLoadRef.current) break;
        const pct = Math.round(30 + ((i + 1) / allFiles.length) * 60);
        setUploadProgress({
          active: true,
          percent: pct,
          message: 'Reading files from ZIP',
          detail: f.name,
          done: i + 1,
          total: allFiles.length,
        });
        await new Promise((r) => setTimeout(r, 0));
        say(`Reading file ${++done} of ${allFiles.length}…`);
        const x = extOf(f.name);
        if (MIME_BY_EXT[x]) {
          try {
            const blob = new Blob([f.blob], { type: MIME_BY_EXT[x] });
            const img = await loadImageAsset(blob, f.name);
            if (crypto.subtle) {
              // Only compare file contents when two files have the same size (much faster for hundreds of images).
              const hashOf = async (b: Blob) =>
                Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).join(',');
              const prior = sizeSeen.get(blob.size);
              if (prior) {
                if (!prior.hash) {
                  prior.hash = await hashOf(prior.blob);
                  seen.set(prior.hash, prior.name);
                }
                const hash = await hashOf(blob);
                if (seen.has(hash)) {
                  notes.push(`${f.name}: identical copy of ${seen.get(hash)} (kept)`);
                } else {
                  seen.set(hash, f.name);
                }
              } else {
                sizeSeen.set(blob.size, { name: f.name, blob, hash: '' });
              }
            }
            pics.push(img);
          } catch {
            notes.push(`${f.name}: damaged image, cannot be shown`);
          }
        } else if (/^(mp3|wav|m4a|aac|ogg|flac|opus)$/.test(x)) {
          try {
            auds.push({ name: f.name, file: f.blob, buf: await decodeAudioBlob(f.blob) });
          } catch {
            notes.push(`${f.name}: audio could not be read`);
          }
        } else if (x === 'srt') {
          const parsed = parseSrt(await f.blob.text());
          if (parsed.length) srts.push({ name: f.name, cues: parsed });
          else notes.push(`${f.name}: no timed lines`);
        } else if (x === 'txt' || x === 'md') {
          texts.push({ name: f.name, text: await f.blob.text() });
        } else {
          notes.push(
            `${f.name}: ${
              /^(mp4|mov|webm|mkv)$/.test(x)
                ? 'video clips are not supported yet'
                : 'file type not used'
            }`
          );
        }
      }

      setUploadProgress({
        active: true,
        percent: 94,
        message: 'Building video timeline and audio sync...',
        detail: `${pics.length} images, ${auds.length} audio files`,
      });

      if (!pics.length && !auds.length && !srts.length) {
        setUploadProgress({ active: false, percent: 0, message: '', detail: '' });
        throw new Error('No readable images, audio or SRT found in the provided ZIP(s).');
      }

      haltActiveTask();
      const named = auds.filter((a) => /voice|narrat|\bvo\b/i.test(a.name));
      const musicNamed = auds.filter((a) => /music|bgm/i.test(a.name));
      const other = auds.filter((a) => !/music|bgm|sfx|effect/i.test(a.name));
      const longest = (list: AudioChoice[]) =>
        list.slice().sort((a, b) => b.buf.duration - a.buf.duration)[0];
      const mainAudio = longest(named.length ? named : other);
      const mainMusic = musicNamed.find((a) => a !== mainAudio) || null;
      const mainSrt = srts.slice().sort((a, b) => b.cues.length - a.cues.length)[0];
      const mainPrompt = texts.find((t) => /prompt/i.test(t.name)) || texts[0];

      const selectedAudioIdx = mainAudio ? auds.indexOf(mainAudio) : -1;
      const selectedMusicIdx = mainMusic ? auds.indexOf(mainMusic) : -1;
      const selectedSrtIdx = mainSrt ? srts.indexOf(mainSrt) : -1;
      const selectedTextIdx = mainPrompt ? texts.indexOf(mainPrompt) : -1;

      const vAsset = mainAudio
        ? await createAudioAsset(mainAudio.file, mainAudio.name, undefined, mainAudio.buf)
        : null;
      const mAsset = mainMusic
        ? await createAudioAsset(mainMusic.file, mainMusic.name, undefined, mainMusic.buf)
        : null;
      const cues = mainSrt ? mainSrt.cues : [];

      const vClips: AudioClip[] = vAsset
        ? [
            {
              id: nextClipId('vo'),
              assetId: vAsset.id,
              name: vAsset.name,
              startMs: 0,
              endMs: vAsset.durationMs,
              offsetMs: 0,
              volume: 1,
            },
          ]
        : [];
      const mClips: AudioClip[] = mAsset
        ? [
            {
              id: nextClipId('bgm'),
              assetId: mAsset.id,
              name: mAsset.name,
              startMs: 0,
              endMs: vAsset ? Math.min(vAsset.durationMs, mAsset.durationMs) : mAsset.durationMs,
              offsetMs: 0,
              volume: 0.25,
            },
          ]
        : [];

      const newPid = makeProjectId();
      const projName = baseOf(rawFiles[0].name) || 'Imported ZIP Project';
      setProjectId(newPid);
      projectIdRef.current = newPid;
      setProjectName(projName);
      projectNameRef.current = projName;
      sampleRef.current = false;
      setSample(false);
      setUndoStack([]);
      setRedoStack([]);
      setSelection(null);
      setPlayheadMs(0);

      setImages(pics);
      imagesRef.current = pics;
      setVoiceAsset(vAsset);
      voiceRef.current = vAsset;
      setMusicAsset(mAsset);
      musicRef.current = mAsset;
      setPromptsText(mainPrompt ? mainPrompt.text : '');

      setImportReport({
        picsCount: pics.length,
        auds,
        srts,
        texts,
        notes,
        selectedAudioIdx,
        selectedMusicIdx,
        selectedSrtIdx,
        selectedTextIdx,
      });

      rebuildVideoTrack({
        nextImages: pics,
        nextCues: cues,
        nextVoice: vAsset,
        nextMusic: mAsset,
        nextVoiceClips: vClips,
        nextMusicClips: mClips,
        plan: null,
        resetManualTiming: true,
        pushHistory: false,
      });

      // Immediate DB persistence
      try {
        const payload: SavedProjectPayload = {
          id: newPid,
          name: projName,
          sample: false,
          promptsText: mainPrompt ? mainPrompt.text : '',
          style: styleRef.current,
          timeline: timelineRef.current,
          images: pics.map((p) => ({
            id: p.id,
            name: p.name,
            file: p.file,
            prompt: null,
            cue: null,
            conf: null,
            reason: '',
            by: '' as const,
          })),
          voice: vAsset ? { id: vAsset.id, name: vAsset.name, file: vAsset.file } : null,
          music: mAsset ? { id: mAsset.id, name: mAsset.name, file: mAsset.file } : null,
          customSfx: [],
        };
        await saveProjectToDb(payload);
        await setSessionMeta({
          activeProjectId: newPid,
          dirty: false,
          lastHeartbeatAt: Date.now(),
          lastPlayheadMs: 0,
        });
        setLastSavedAt(Date.now());
        refreshProjectLists(newPid);
      } catch (dbErr) {
        console.error('Instant save after ZIP error:', dbErr);
      }

      setUploadProgress({
        active: true,
        percent: 100,
        message: 'All ZIP files imported and ready!',
        detail: `${pics.length} images, ${auds.length} audio, ${srts.length} subtitles`,
      });
      setTimeout(() => {
        setUploadProgress((p) => ({ ...p, active: false }));
      }, 600);

      msay(DEFAULT_MATCH_HINT);
      say(`Imported ${pics.length} images from ${rawFiles.length} ZIP file(s). Project saved.`);
    } catch (err) {
      setUploadProgress({ active: false, percent: 0, message: '', detail: '' });
      say(err instanceof Error ? err.message : 'ZIP import failed.', true);
    }
  };

  const handleManualSaveProject = useCallback(async () => {
    try {
      const payload = buildPayloadFromRefs();
      payload.sample = false;
      setSample(false);
      sampleRef.current = false;
      await saveProjectToDb(payload);
      await saveBackupToDb({
        projectId: payload.id,
        label: `Manual save (${new Date().toLocaleTimeString()})`,
        reason: 'manual',
        payload,
      });
      await setSessionMeta({
        activeProjectId: payload.id,
        dirty: false,
        lastHeartbeatAt: Date.now(),
        lastPlayheadMs: playheadRef.current,
      });
      setLastSavedAt(Date.now());
      await refreshProjectLists(payload.id);
      say(`Project "${payload.name}" saved securely to device!`);
    } catch (err) {
      say('Failed to save project to device storage.', true);
    }
  }, [buildPayloadFromRefs, refreshProjectLists, say]);

  const handleRenameProject = useCallback((newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setProjectName(trimmed);
    projectNameRef.current = trimmed;
    markDirty();
    say(`Renamed project to "${trimmed}".`);
  }, [markDirty, say]);

  const handleRenameImage = useCallback((imgId: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setImages((prev) =>
      prev.map((img) => {
        if (img.id === imgId) {
          const oldExt = extOf(img.name);
          const hasExt = /\.[a-zA-Z0-9]+$/.test(trimmed);
          const finalName = hasExt ? trimmed : (oldExt ? `${trimmed}.${oldExt}` : trimmed);
          return { ...img, name: finalName };
        }
        return img;
      })
    );
    imagesRef.current = imagesRef.current.map((img) => {
      if (img.id === imgId) {
        const oldExt = extOf(img.name);
        const hasExt = /\.[a-zA-Z0-9]+$/.test(trimmed);
        const finalName = hasExt ? trimmed : (oldExt ? `${trimmed}.${oldExt}` : trimmed);
        return { ...img, name: finalName };
      }
      return img;
    });
    setTimeline((prev) => ({
      ...prev,
      videoClips: prev.videoClips.map((c) =>
        c.imgId === imgId ? { ...c, name: trimmed } : c
      ),
    }));
    markDirty();
    say(`Renamed image to "${trimmed}".`);
  }, [markDirty, say]);

  const handleBatchRenameImages = useCallback((prefix: string, padDigits = 2) => {
    const cleanPrefix = prefix.trim() || 'scene_';
    const updated = imagesRef.current.map((img, idx) => {
      const ext = extOf(img.name) || 'jpg';
      const numStr = String(idx + 1).padStart(padDigits, '0');
      const newName = `${cleanPrefix}${numStr}.${ext}`;
      return { ...img, name: newName };
    });
    setImages(updated);
    imagesRef.current = updated;

    const updatedSnap = {
      ...timelineRef.current,
      videoClips: timelineRef.current.videoClips.map((c, idx) => {
        const numStr = String(idx + 1).padStart(padDigits, '0');
        return { ...c, name: `${cleanPrefix}${numStr}` };
      }),
    };
    timelineRef.current = updatedSnap;
    setTimeline(updatedSnap);

    markDirty();
    say(`Batch renamed ${updated.length} scenes with prefix "${cleanPrefix}".`);
  }, [markDirty, say]);

  const handleRenameVoice = useCallback((newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || !voiceRef.current) return;
    const oldExt = extOf(voiceRef.current.name);
    const hasExt = /\.[a-zA-Z0-9]+$/.test(trimmed);
    const finalName = hasExt ? trimmed : (oldExt ? `${trimmed}.${oldExt}` : trimmed);
    const updated = { ...voiceRef.current, name: finalName };
    setVoiceAsset(updated);
    voiceRef.current = updated;
    setTimeline((prev) => ({
      ...prev,
      voiceClips: prev.voiceClips.map((vc) => ({ ...vc, name: finalName })),
    }));
    markDirty();
    say(`Renamed voiceover to "${finalName}".`);
  }, [markDirty, say]);

  const handleRenameMusic = useCallback((newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || !musicRef.current) return;
    const oldExt = extOf(musicRef.current.name);
    const hasExt = /\.[a-zA-Z0-9]+$/.test(trimmed);
    const finalName = hasExt ? trimmed : (oldExt ? `${trimmed}.${oldExt}` : trimmed);
    const updated = { ...musicRef.current, name: finalName };
    setMusicAsset(updated);
    musicRef.current = updated;
    setTimeline((prev) => ({
      ...prev,
      musicClips: prev.musicClips.map((mc) => ({ ...mc, name: finalName })),
    }));
    markDirty();
    say(`Renamed music to "${finalName}".`);
  }, [markDirty, say]);

  const handleDeleteImage = useCallback((imgId: string) => {
    const remaining = imagesRef.current.filter((img) => img.id !== imgId);
    setImages(remaining);
    imagesRef.current = remaining;
    setTimeline((prev) => ({
      ...prev,
      videoClips: prev.videoClips.filter((c) => c.imgId !== imgId),
    }));
    markDirty();
    say('Removed image asset.');
  }, [markDirty, say]);

  const handleDeleteVoice = useCallback(() => {
    setVoiceAsset(null);
    voiceRef.current = null;
    setTimeline((prev) => ({
      ...prev,
      voiceClips: [],
    }));
    markDirty();
    say('Removed voiceover track.');
  }, [markDirty, say]);

  const handleDeleteMusic = useCallback(() => {
    setMusicAsset(null);
    musicRef.current = null;
    setTimeline((prev) => ({
      ...prev,
      musicClips: [],
    }));
    markDirty();
    say('Removed music track.');
  }, [markDirty, say]);

  const handleDeleteSrt = useCallback(() => {
    setTimeline((prev) => ({
      ...prev,
      cues: [],
    }));
    markDirty();
    say('Cleared subtitles.');
  }, [markDirty, say]);

  const handleReplaceImage = async (imgId: string, file: File) => {
    try {
      const updated = await loadImageAsset(file, file.name, imgId);
      setImages((prev) => {
        const next = prev.map((m) =>
          m.id === imgId
            ? {
                ...m,
                bm: updated.bm,
                thumb: updated.thumb,
                file: updated.file,
                name: updated.name,
              }
            : m
        );
        imagesRef.current = next;
        return next;
      });
      markDirty();
      say('Image replaced. Its timing is unchanged.');
    } catch {
      say('Could not read that image.', true);
    }
  };

  const handleManualEditMatch = (imgId: string, field: 'prompt' | 'cue', value: number | null) => {
    setImages((prev) =>
      prev.map((m) =>
        m.id === imgId
          ? { ...m, [field]: value, by: 'you', conf: null, reason: 'Set manually' }
          : m
      )
    );
    markDirty();
  };

  const handleMatchByNumber = () => {
    const cues = timelineRef.current.cues;
    if (sample || !images.length || !cues.length) {
      msay('Add your images and SRT first.', true);
      return;
    }
    const prompts = parsePrompts(promptsText);
    const count = prompts.length || images.length;
    const next = images.map((m) => {
      const found = baseOf(m.name).match(/\d+/);
      const n = found ? +found[0] : null;
      const at = prompts.length
        ? prompts.findIndex((p) => p.n === n)
        : n !== null && n >= 1 && n <= count
          ? n - 1
          : -1;
      return {
        ...m,
        by: 'number' as const,
        conf: null,
        reason: 'Matched by file number',
        prompt: prompts.length && at >= 0 ? n : null,
        cue: at < 0 ? null : 1 + Math.min(cues.length - 1, Math.floor((at * cues.length) / count)),
      };
    });
    setImages(next);
    imagesRef.current = next;
    markDirty();
    const matched = getOrderedMatchedImages(next, cues).length;
    msay(
      `${matched} of ${next.length} matched by file number. SRT lines were spread in order, so check them.`
    );
  };

  // Step 5: Audio headroom auto-fix, SFX library / Freesound loading, AI selective SFX, & Subtitle Editor handlers
  const handleFixAudioClipping = useCallback(() => {
    if (!headroomReport.clipping || headroomReport.peakLinear <= 0.85) return;
    const scale = Math.max(0.25, Math.min(0.95, 0.88 / headroomReport.peakLinear));
    const roundVol = (v: number) => Math.max(0, Math.min(2, Math.round(v * scale * 100) / 100));
    const next = cloneSnapshot(timelineRef.current);
    next.voiceClips = next.voiceClips.map((c) => ({
      ...c,
      volume: roundVol(c.volume),
      volumeKeyframes: c.volumeKeyframes?.map((kf) => ({ ...kf, volume: roundVol(kf.volume) })),
    }));
    next.musicClips = next.musicClips.map((c) => ({
      ...c,
      volume: roundVol(c.volume),
      volumeKeyframes: c.volumeKeyframes?.map((kf) => ({ ...kf, volume: roundVol(kf.volume) })),
    }));
    next.sfxClips = next.sfxClips.map((c) => ({
      ...c,
      volume: roundVol(c.volume),
      volumeKeyframes: c.volumeKeyframes?.map((kf) => ({ ...kf, volume: roundVol(kf.volume) })),
    }));
    commitTimeline(next);
    say(`Scaled mix volumes to ${Math.round(scale * 100)}% to prevent audio clipping.`);
  }, [headroomReport, commitTimeline, say]);

  const handleAuditionSfx = useCallback(
    (name: string) => {
      const buf = sfxRef.current?.[name];
      if (!buf || playing || exporting) return;
      const ac = getAudioContext();
      ac.resume().then(() => playAudioBuffer(buf, ac.destination, 0, styleRef.current.vol));
    },
    [playing, exporting]
  );

  const handleInsertSfxAtPlayhead = useCallback(
    (sfxName: string, durationMs?: number) => {
      const buf = sfxRef.current?.[sfxName];
      const durMs =
        durationMs ?? (buf ? Math.max(80, Math.min(8000, Math.round(buf.duration * 1000))) : 350);
      const startMs = Math.max(0, Math.round(playheadRef.current));
      const newId = nextClipId('sfx');
      const next = cloneSnapshot(timelineRef.current);
      next.sfxClips.push({
        id: newId,
        sfxName,
        startMs,
        endMs: startMs + durMs,
        volume: Math.max(0.15, Math.min(1, styleRef.current.vol || 0.4)),
        fadeInMs: 20,
        fadeOutMs: 60,
        playbackRate: 1,
        loop: false,
        manual: true,
      });
      next.sfxClips.sort((a, b) => a.startMs - b.startMs);
      commitTimeline(next);
      setSelection({ track: 'sfx', id: newId });
      handleAuditionSfx(sfxName);
      say(`Inserted SFX "${sfxName}" at ${(startMs / 1000).toFixed(2)} s.`);
    },
    [commitTimeline, handleAuditionSfx, say]
  );

  const ensureFreesoundBuffer = useCallback(async (item: FreesoundResult): Promise<string> => {
    const cleanBase = item.name.replace(/[^\w\s.-]+/g, '').trim().slice(0, 28) || 'Freesound';
    const key = `${cleanBase} (#${item.id})`;
    const sfxMap = sfxRef.current || {};
    const meta: SfxMetadata = {
      sourceKind: 'freesound',
      freesoundId: item.id,
      license: item.licenseName,
      author: item.author,
      sourceUrl: item.pageUrl,
      attribution: item.attribution,
    };

    if (sfxMap[key]) {
      sfxMetaRef.current[key] = meta;
      setSfxMetadata({ ...sfxMetaRef.current });
      return key;
    }

    const cacheKey = `fs_${item.id}`;
    let blob: Blob | null = null;
    try {
      const cached = await getCachedSfxFromDb(cacheKey);
      if (cached?.blob) blob = cached.blob;
    } catch {
      // ignore cache miss
    }

    if (!blob) {
      const resp = await fetch(`/api/sfx/freesound-audio?id=${encodeURIComponent(String(item.id))}`);
      if (!resp.ok) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Failed to download Freesound clip #${item.id}`);
      }
      blob = await resp.blob();
      saveCachedSfxToDb({
        cacheKey,
        name: key,
        blob,
        meta,
        cachedAt: Date.now(),
      }).catch(() => {});
    }

    const buf = await decodeAudioBlob(blob);
    sfxMap[key] = buf;
    customSfxFilesRef.current[key] = blob;
    sfxMetaRef.current[key] = meta;
    setSfxNames(Object.keys(sfxMap));
    setSfxMetadata({ ...sfxMetaRef.current });
    return key;
  }, []);

  const handleLoadFreesoundItem = useCallback(
    async (item: FreesoundResult, insertAtPlayhead: boolean) => {
      try {
        say(`Loading Freesound clip "${item.name}"…`);
        const key = await ensureFreesoundBuffer(item);
        if (insertAtPlayhead) {
          handleInsertSfxAtPlayhead(key);
        } else {
          handleAuditionSfx(key);
          say(`Previewing "${key}" (${item.licenseName}).`);
        }
      } catch (err) {
        say(err instanceof Error ? err.message : 'Could not load Freesound clip.', true);
      }
    },
    [ensureFreesoundBuffer, handleInsertSfxAtPlayhead, handleAuditionSfx, say]
  );

  // Subtitle Editor & Styler handlers
  const handleAddSubtitleCue = useCallback(
    (cue: Cue) => {
      const next = cloneSnapshot(timelineRef.current);
      next.cues = [...next.cues, cue].sort((a, b) => a.startMs - b.startMs);
      commitTimeline(next);
    },
    [commitTimeline]
  );

  const handleDeleteSubtitleCue = useCallback(
    (id: string) => {
      const next = cloneSnapshot(timelineRef.current);
      next.cues = next.cues.filter((c) => c.id !== id);
      commitTimeline(next);
    },
    [commitTimeline]
  );

  const handleShiftAllSubtitleCues = useCallback(
    (deltaMs: number) => {
      if (!deltaMs) return;
      const next = cloneSnapshot(timelineRef.current);
      next.cues = next.cues.map((c) => {
        const startMs = Math.max(0, c.startMs + deltaMs);
        const dur = Math.max(80, c.endMs - c.startMs);
        return { ...c, startMs, endMs: startMs + dur };
      });
      commitTimeline(next);
      say(`Shifted ${next.cues.length} subtitle lines by ${deltaMs >= 0 ? '+' : ''}${deltaMs} ms.`);
    },
    [commitTimeline, say]
  );

  const handleExportSrt = useCallback(() => {
    const cues = timelineRef.current.cues;
    if (!cues.length) {
      say('No subtitle lines to export.', true);
      return;
    }
    const text = exportSrt(cues);
    const safeName = (projectNameRef.current || 'subtitles').replace(/[^\w\-]+/g, '-');
    downloadBlob(`${safeName}.srt`, new Blob([text], { type: 'text/plain;charset=utf-8' }));
    say(`Exported ${safeName}.srt (${cues.length} cues).`);
  }, [say]);

  const handleUpdateSubtitleStyle = useCallback(
    (patch: Partial<SubtitleStyle>) => {
      const current = styleRef.current.subtitleStyle || DEFAULT_SUBTITLE_STYLE;
      handleUpdateStyle('subtitleStyle', { ...current, ...patch });
    },
    [handleUpdateStyle]
  );

  const handleResetSubtitleStyle = useCallback(() => {
    handleUpdateStyle('subtitleStyle', { ...DEFAULT_SUBTITLE_STYLE });
    say('Reset subtitle style to default.');
  }, [handleUpdateStyle, say]);

  const handleApplyToTimeline = () => {
    const cues = timelineRef.current.cues;
    const list = getOrderedMatchedImages(images, cues);
    if (!list.length) return;
    const durMs = totalDurationMs;
    const usable = list.filter((m) => cues[(m.cue as number) - 1].startMs < durMs);
    const groups: Array<{ cue: number; items: ImageAsset[] }> = [];

    for (const m of usable) {
      const cueNum = m.cue as number;
      const last = groups[groups.length - 1];
      if (last && last.cue === cueNum) last.items.push(m);
      else groups.push({ cue: cueNum, items: [m] });
    }

    const nextPlan: PlanEntry[] = [];
    groups.forEach((gr, i) => {
      const fromMs = i ? cues[gr.cue - 1].startMs : 0;
      const toMs = groups[i + 1] ? cues[groups[i + 1].cue - 1].startMs : durMs;
      gr.items.forEach((img, k) => {
        nextPlan.push({
          tMs: Math.round(fromMs + ((toMs - fromMs) * k) / gr.items.length),
          imgId: img.id,
        });
      });
    });

    rebuildVideoTrack({
      nextImages: images,
      nextCues: cues,
      nextVoice: voiceAsset,
      nextMusic: musicAsset,
      plan: nextPlan,
      resetManualTiming: true,
      pushHistory: true,
    });
    const leftOut = images.length - usable.length;
    msay(
      `Timeline updated with ${usable.length} images.${
        leftOut ? ` ${leftOut} left out (unmatched, or after the audio ends).` : ''
      }`,
      leftOut > 0
    );
  };

  const handleDownloadRenamed = async () => {
    const cues = timelineRef.current.cues;
    msay('Packing renamed copies…');
    try {
      const names = computeRenamedFilenames(images, cues);
      const rows: Array<Array<string | number | null>> = [
        [
          'new_name',
          'original_name',
          'prompt',
          'srt_line',
          'srt_start',
          'narration',
          'matched_by',
          'ai_confidence',
          'ai_reason',
        ],
      ];
      images.forEach((m) => {
        const c = m.cue !== null ? cues[m.cue - 1] : undefined;
        rows.push([
          names.get(m.id) || m.name,
          m.name,
          m.prompt,
          c ? m.cue : '',
          c ? formatStampMs(c.startMs) : '',
          c ? c.text : '',
          m.by,
          m.conf,
          m.reason,
        ]);
      });
      const entries = images.map((m) => ({
        name: names.get(m.id) || m.name,
        blob: m.file,
      }));
      entries.push({
        name: 'match-report.csv',
        blob: new Blob(['\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n')], {
          type: 'text/csv;charset=utf-8',
        }),
      });
      const zipBlob = await makeZip(entries);
      downloadBlob('renamed-images.zip', zipBlob);
      msay('Saved renamed copies with match-report.csv. Your original files are unchanged.');
    } catch (err) {
      msay(err instanceof Error ? err.message : 'Could not pack ZIP.', true);
    }
  };

  // Clip table & Properties panel edits
  const handleUpdateVideoClip = useCallback(
    (id: string, patch: Partial<VideoClip>) => {
      const next = cloneSnapshot(timelineRef.current);
      if (patch.startMs !== undefined || patch.endMs !== undefined || patch.manualTiming) {
        next.hasManualVideoTiming = true;
      }
      next.videoClips = next.videoClips
        .map((c) => (c.id === id ? { ...c, ...patch } : c))
        .sort((a, b) => a.startMs - b.startMs);
      commitTimeline(next);
    },
    [commitTimeline]
  );

  const handleUpdateAudioClip = useCallback(
    (track: 'voice' | 'music', id: string, patch: Partial<AudioClip>) => {
      const next = cloneSnapshot(timelineRef.current);
      if (track === 'voice') {
        next.voiceClips = next.voiceClips
          .map((c) => (c.id === id ? { ...c, ...patch } : c))
          .sort((a, b) => a.startMs - b.startMs);
      } else {
        next.musicClips = next.musicClips
          .map((c) => (c.id === id ? { ...c, ...patch } : c))
          .sort((a, b) => a.startMs - b.startMs);
      }
      commitTimeline(next);
    },
    [commitTimeline]
  );

  const handleUpdateSfxClip = useCallback(
    (id: string, patch: Partial<SfxClip>) => {
      const next = cloneSnapshot(timelineRef.current);
      next.sfxClips = next.sfxClips
        .map((c) => (c.id === id ? { ...c, ...patch } : c))
        .sort((a, b) => a.startMs - b.startMs);
      commitTimeline(next);
    },
    [commitTimeline]
  );

  const handleUpdateSubtitleCue = useCallback(
    (id: string, patch: Partial<Cue>) => {
      const next = cloneSnapshot(timelineRef.current);
      next.cues = next.cues
        .map((c) => (c.id === id ? { ...c, ...patch } : c))
        .sort((a, b) => a.startMs - b.startMs);
      commitTimeline(next);
    },
    [commitTimeline]
  );

  // Step 6: Stickman & Motion Graphics handlers
  const handleUpdateMotionClip = useCallback(
    (id: string, patch: Partial<MotionGraphicClip>) => {
      const next = cloneSnapshot(timelineRef.current);
      next.motionClips = (next.motionClips || [])
        .map((c) => (c.id === id ? { ...c, ...patch } : c))
        .sort((a, b) => a.startMs - b.startMs);
      commitTimeline(next);
    },
    [commitTimeline]
  );

  const handleInsertMotionClip = useCallback(
    (clip: MotionGraphicClip) => {
      const next = cloneSnapshot(timelineRef.current);
      next.motionClips = [...(next.motionClips || []), clip].sort((a, b) => a.startMs - b.startMs);
      commitTimeline(next);
      setSelection({ track: 'graphics', id: clip.id });
      const curMs = playheadRef.current;
      if (curMs < clip.startMs || curMs > clip.endMs) {
        setPlayheadMs(clip.startMs);
      }
      say(`Inserted "${clip.title}" onto Track 6.`);
    },
    [commitTimeline, say]
  );

  const handleTableChangeStartMs = useCallback(
    (clipId: string, nextMs: number) => {
      const snap = timelineRef.current;
      const idx = snap.videoClips.findIndex((c) => c.id === clipId);
      if (idx <= 0) return;
      const prevClip = snap.videoClips[idx - 1];
      const curClip = snap.videoClips[idx];
      const nextClip = snap.videoClips[idx + 1];
      const hiMs = (nextClip ? nextClip.startMs : totalDurationMs) - 100;
      const clampedMs = Math.max(prevClip.startMs + 100, Math.min(hiMs, Math.round(nextMs)));
      const next = cloneSnapshot(snap);
      next.hasManualVideoTiming = true;
      next.videoClips[idx - 1] = { ...prevClip, endMs: clampedMs, manualTiming: true };
      next.videoClips[idx] = { ...curClip, startMs: clampedMs, manualTiming: true };
      commitTimeline(next);
      setPlayheadMs(clampedMs);
    },
    [totalDurationMs, commitTimeline]
  );

  const handleTableChangeClipProp = useCallback(
    (clipId: string, key: 'in' | 'out' | 'sfx', value: string) => {
      const snap = timelineRef.current;
      const vc = snap.videoClips.find((c) => c.id === clipId);
      if (!vc) return;
      if (key === 'in' || key === 'out') {
        handleUpdateVideoClip(clipId, {
          [key]: value,
          ...(key === 'in' ? { manualIn: true } : { manualOut: true }),
        });
        return;
      }

      // Updating SFX at this video cut
      const next = cloneSnapshot(snap);
      const existing = next.sfxClips.find((s) => Math.abs(s.startMs - vc.startMs) <= 40);
      if (!value) {
        if (existing) {
          if (existing.autoKey && !next.suppressedAutoSfxKeys.includes(existing.autoKey)) {
            next.suppressedAutoSfxKeys.push(existing.autoKey);
          }
          next.sfxClips = next.sfxClips.filter((s) => s.id !== existing.id);
        }
      } else {
        const buf = sfxRef.current?.[value];
        const durMs = buf ? Math.max(80, Math.round(buf.duration * 1000)) : 250;
        if (existing) {
          next.sfxClips = next.sfxClips.map((s) =>
            s.id === existing.id
              ? {
                  ...s,
                  sfxName: value,
                  endMs: vc.startMs + durMs,
                  manual: true,
                  autoKey: undefined,
                }
              : s
          );
        } else {
          next.sfxClips.push({
            id: nextClipId('sfx'),
            sfxName: value,
            startMs: vc.startMs,
            endMs: vc.startMs + durMs,
            volume: styleRef.current.vol,
            manual: true,
          });
        }
        next.sfxClips.sort((a, b) => a.startMs - b.startMs);
        if (buf && !playing && !exporting) {
          const ac = getAudioContext();
          ac.resume().then(() => playAudioBuffer(buf, ac.destination, 0, styleRef.current.vol));
        }
      }
      commitTimeline(next);
    },
    [handleUpdateVideoClip, playing, exporting, commitTimeline]
  );

  // Add SFX or Music clip at playhead
  const handleAddSfxAtPlayhead = useCallback(() => {
    const sfxName =
      styleRef.current.allSfx && styleRef.current.allSfx !== 'mix'
        ? styleRef.current.allSfx
        : sfxNames[0] || 'Soft click';
    const buf = sfxRef.current?.[sfxName];
    const durMs = buf ? Math.max(80, Math.round(buf.duration * 1000)) : 250;
    const startMs = Math.max(0, Math.round(playheadRef.current));
    const newId = nextClipId('sfx');
    const next = cloneSnapshot(timelineRef.current);
    next.sfxClips.push({
      id: newId,
      sfxName,
      startMs,
      endMs: startMs + durMs,
      volume: styleRef.current.vol,
      manual: true,
    });
    next.sfxClips.sort((a, b) => a.startMs - b.startMs);
    commitTimeline(next);
    setSelection({ track: 'sfx', id: newId });
    if (buf && !playing && !exporting) {
      const ac = getAudioContext();
      ac.resume().then(() => playAudioBuffer(buf, ac.destination, 0, styleRef.current.vol));
    }
    say(`Added ${sfxName} at ${(startMs / 1000).toFixed(2)} s.`);
  }, [sfxNames, commitTimeline, playing, exporting, say]);

  const handleAddMusicAtPlayhead = useCallback(() => {
    const mAsset = musicRef.current;
    if (!mAsset) return;
    const startMs = Math.max(0, Math.round(playheadRef.current));
    const newId = nextClipId('bgm');
    const next = cloneSnapshot(timelineRef.current);
    next.musicClips.push({
      id: newId,
      assetId: mAsset.id,
      name: mAsset.name,
      startMs,
      endMs: startMs + mAsset.durationMs,
      offsetMs: 0,
      volume: 0.25,
      manualTiming: true,
    });
    next.musicClips.sort((a, b) => a.startMs - b.startMs);
    commitTimeline(next);
    setSelection({ track: 'music', id: newId });
    say(`Added music clip at ${(startMs / 1000).toFixed(2)} s.`);
  }, [commitTimeline, say]);

  // Project Load / Restore / Backup / Export / Import
  const loadPayloadIntoStudio = useCallback(
    async (payload: SavedProjectPayload, statusMessage: string) => {
      haltActiveTask();
      say('Loading project media…');
      const hydrated = await hydrateProjectPayload(payload);

      const builtIn = createBuiltInSfx();
      const nextMeta: Record<string, SfxMetadata> = { ...BUILT_IN_SFX_METADATA };
      customSfxFilesRef.current = {};
      for (const [k, v] of Object.entries(hydrated.customSfx)) {
        builtIn[k] = v.buf;
        customSfxFilesRef.current[k] = v.file;
        nextMeta[k] = v.meta || {
          sourceKind: 'upload',
          license: 'Royalty-free / Custom Upload',
          author: 'Project Media',
          attribution: `"${k}" (Saved project SFX)`,
        };
      }
      sfxRef.current = builtIn;
      sfxMetaRef.current = nextMeta;
      setSfxNames(Object.keys(builtIn));
      setSfxMetadata(nextMeta);

      const mergedStyle: ProjectStyle = {
        ...DEFAULT_STYLE,
        ...payload.style,
        ducking: { ...DEFAULT_DUCKING, ...(payload.style?.ducking || {}) },
        subtitleStyle: { ...DEFAULT_SUBTITLE_STYLE, ...(payload.style?.subtitleStyle || {}) },
      };

      setProjectId(payload.id);
      projectIdRef.current = payload.id;
      setProjectName(payload.name);
      projectNameRef.current = payload.name;
      setSample(false);
      sampleRef.current = false;
      setPromptsText(payload.promptsText || '');
      promptsRef.current = payload.promptsText || '';
      setStyle(mergedStyle);
      styleRef.current = mergedStyle;

      setImages(hydrated.images);
      imagesRef.current = hydrated.images;
      setVoiceAsset(hydrated.voiceAsset);
      voiceRef.current = hydrated.voiceAsset;
      setMusicAsset(hydrated.musicAsset);
      musicRef.current = hydrated.musicAsset;

      const normalizedTimeline: TimelineSnapshot = {
        ...payload.timeline,
        motionClips: payload.timeline.motionClips || [],
        mutes: {
          ...payload.timeline.mutes,
          graphics: Boolean(payload.timeline.mutes?.graphics),
        },
      };
      timelineRef.current = normalizedTimeline;
      setTimeline(normalizedTimeline);
      setUndoStack([]);
      setRedoStack([]);
      setSelection(null);
      setPlayheadMs(0);
      setImportReport(null);
      setExportResult(null);
      setRecoveryBanner(null);

      await setSessionMeta({
        activeProjectId: payload.id,
        dirty: false,
        lastHeartbeatAt: Date.now(),
      }).catch(() => {});

      await refreshProjectLists(payload.id);
      say(statusMessage);
    },
    [haltActiveTask, refreshProjectLists, say]
  );

  const handleOpenProjectModal = async () => {
    await refreshProjectLists(projectId);
    setProjectModalOpen(true);
  };

  const handleCreateManualBackup = async (label: string) => {
    if (sample) {
      say('Load your own media before creating a project backup.', true);
      return;
    }
    try {
      const payload = buildPayloadFromRefs();
      await saveProjectToDb(payload);
      await saveBackupToDb({
        projectId: payload.id,
        label,
        reason: 'manual',
        payload,
      });
      await setSessionMeta({
        activeProjectId: payload.id,
        dirty: false,
        lastHeartbeatAt: Date.now(),
      });
      setLastSavedAt(Date.now());
      await refreshProjectLists(payload.id);
      say(`Backup "${label}" saved.`);
    } catch (err) {
      say(err instanceof Error ? err.message : 'Backup failed.', true);
    }
  };

  const handleExportProjectArchive = async () => {
    if (sample) {
      say('Load your own media first to export a project file.', true);
      return;
    }
    try {
      say('Packing project archive (.zip)…');
      const payload = buildPayloadFromRefs();
      const blob = await exportProjectArchive(payload);
      const safeName = (payload.name || 'documentary-project').replace(/[^\w\-]+/g, '-');
      downloadBlob(`${safeName}.avmproj.zip`, blob);
      say(`Exported ${safeName}.avmproj.zip (original media kept untouched).`);
    } catch (err) {
      say(err instanceof Error ? err.message : 'Project export failed.', true);
    }
  };

  const handleImportProjectArchive = async (file: File) => {
    try {
      const payload = await importProjectArchive(file);
      await saveProjectToDb(payload);
      await loadPayloadIntoStudio(payload, `Imported project "${payload.name}".`);
      setProjectModalOpen(false);
    } catch (err) {
      say(err instanceof Error ? err.message : 'Could not open that project archive.', true);
    }
  };

  const busy = playing || exporting;
  const controlsDisabled =
    busy;
  const hasVisualContent = resolvedClips.length > 0 || (timeline.motionClips?.length || 0) > 0;

  const availableShapes = useMemo(() => {
    return BASE_SHAPES.filter((s) => {
      if (s.tier === 'qhd') return Boolean(exportCaps?.qhd1440Supported);
      if (s.tier === 'uhd') return Boolean(exportCaps?.uhd4kSupported);
      return true;
    });
  }, [exportCaps]);

  const reportNode = importReport ? (
          <ImportReportPanel
            report={importReport}
            onSelectAudio={async (idx) => {
              const choice = idx >= 0 ? importReport.auds[idx] : undefined;
              const vAsset = choice
                ? await createAudioAsset(choice.file, choice.name, undefined, choice.buf)
                : null;
              const vClips: AudioClip[] = vAsset
                ? [
                    {
                      id: nextClipId('vo'),
                      assetId: vAsset.id,
                      name: vAsset.name,
                      startMs: 0,
                      endMs: vAsset.durationMs,
                      offsetMs: 0,
                      volume: 1,
                    },
                  ]
                : [];
              setImportReport((r) => (r ? { ...r, selectedAudioIdx: idx } : r));
              setVoiceAsset(vAsset);
              voiceRef.current = vAsset;
              rebuildVideoTrack({
                nextImages: images,
                nextCues: timeline.cues,
                nextVoice: vAsset,
                nextMusic: musicAsset,
                nextVoiceClips: vClips,
                plan: null,
                pushHistory: true,
              });
            }}
            onSelectMusic={async (idx) => {
              const choice = idx >= 0 ? importReport.auds[idx] : undefined;
              const mAsset = choice
                ? await createAudioAsset(choice.file, choice.name, undefined, choice.buf)
                : null;
              const mClips: AudioClip[] = mAsset
                ? [
                    {
                      id: nextClipId('bgm'),
                      assetId: mAsset.id,
                      name: mAsset.name,
                      startMs: 0,
                      endMs: voiceAsset
                        ? Math.min(voiceAsset.durationMs, mAsset.durationMs)
                        : mAsset.durationMs,
                      offsetMs: 0,
                      volume: 0.25,
                    },
                  ]
                : [];
              setImportReport((r) => (r ? { ...r, selectedMusicIdx: idx } : r));
              setMusicAsset(mAsset);
              musicRef.current = mAsset;
              commitTimeline({ ...timelineRef.current, musicClips: mClips });
            }}
            onSelectSrt={(idx) => {
              const nextCues = idx >= 0 ? importReport.srts[idx]?.cues || [] : [];
              setImportReport((r) => (r ? { ...r, selectedSrtIdx: idx } : r));
              const resetImgs = images.map((m) => ({ ...m, cue: null }));
              setImages(resetImgs);
              imagesRef.current = resetImgs;
              rebuildVideoTrack({
                nextImages: resetImgs,
                nextCues,
                nextVoice: voiceAsset,
                nextMusic: musicAsset,
                plan: null,
                pushHistory: true,
              });
            }}
            onSelectText={(idx) => {
              setImportReport((r) => (r ? { ...r, selectedTextIdx: idx } : r));
              setPromptsText(idx >= 0 ? importReport.texts[idx]?.text || '' : '');
              setImages((prev) =>
                prev.map((m) => ({
                  ...m,
                  prompt: null,
                  cue: null,
                  conf: null,
                  reason: '',
                  by: '',
                }))
              );
              markDirty();
            }}
          />
  ) : null;

  const matchNode = (
        <SmartMatchPanel
          sample={sample}
          images={images}
          cues={timeline.cues}
          promptsText={promptsText}
          statusMessage={matchMsg.text}
          statusIsError={matchMsg.bad}
          busy={busy}
          onPromptsChange={(txt) => {
            setPromptsText(txt);
            markDirty();
          }}
          onUploadPromptsFile={async (file) => {
            const text = await file.text();
            setPromptsText(text);
            setImages((prev) =>
              prev.map((m) => ({
                ...m,
                prompt: null,
                cue: null,
                conf: null,
                reason: '',
                by: '',
              }))
            );
            markDirty();
            msay(`${parsePrompts(text).length} prompts read.`);
          }}
          onMatchByNumber={handleMatchByNumber}
          onApplyToTimeline={handleApplyToTimeline}
          onDownloadRenamed={handleDownloadRenamed}
          onReplaceImage={handleReplaceImage}
          onManualEditMatch={handleManualEditMatch}
        />
  );

  return (
    <div className="min-h-screen bg-[#0d0f13] text-[#edf0f5]">
      <div className={mobileViewMode ? '' : 'mx-auto max-w-[1480px] space-y-3 px-4 py-3.5'}>
        {/* Top bar */}
        <header className={`${mobileViewMode ? 'hidden' : 'flex'} flex-wrap items-center justify-between gap-4 border-b border-[#2a313c] pb-3`}>
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="font-display text-lg font-bold tracking-tight text-[#edf0f5] whitespace-nowrap shrink-0">
              AI Documentary Video Studio
            </h1>
            <span className="text-xs font-medium text-[#ffb224]">{projectName}</span>
            <span className="hidden text-xs text-[#8d98a8] sm:inline font-mono-tabular">
              {images.length} images · {timeline.cues.length} cues ·{' '}
              {(totalDurationMs / 1000).toFixed(3)} s
              {lastSavedAt ? ` · Saved ${new Date(lastSavedAt).toLocaleTimeString()}` : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileViewMode((m) => !m)}
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-teal-500/50 bg-teal-500/20 px-3 py-2 text-xs font-bold text-teal-300 hover:bg-teal-500/30 whitespace-nowrap shrink-0"
            >
              <span>{mobileViewMode ? '🖥️ Desktop Suite' : '📱 Android Mobile App'}</span>
            </button>

            <button
              type="button"
              disabled={controlsDisabled}
              onClick={handleOpenProjectModal}
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-2 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <FolderKanban className="h-3.5 w-3.5 text-[#ffb224]" />
              Projects &amp; backups
              {savedProjects.length > 0 ? ` (${savedProjects.length})` : ''}
            </button>

            <button
              type="button"
              disabled={controlsDisabled || !hasVisualContent}
              onClick={() => togglePlayPause()}
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3.5 py-2 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              Play preview
            </button>

            <button
              type="button"
              disabled={controlsDisabled || !hasVisualContent}
              onClick={startMp4Export}
              className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#ffb224] bg-[#ffb224] px-4 py-2 text-xs font-bold text-[#1a1200] hover:bg-[#ffc14a] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Film className="h-3.5 w-3.5" />
              Create video (MP4)
            </button>

            {exportResult && (
              <button
                type="button"
                onClick={handleSaveVideo}
                className="inline-flex items-center gap-1.5 rounded-[7px] border border-emerald-500/60 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Save video (MP4)
              </button>
            )}
          </div>
        </header>

        {/* Crash recovery banner if previous session ended with unsaved changes */}
        {recoveryBanner && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[9px] border border-[#ffb224]/60 bg-[#2d2410] px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-[#edf0f5]">
              <RotateCcw className="h-4 w-4 text-[#ffb224] shrink-0" />
              <span>
                Unsaved recovery checkpoint found for <strong>{recoveryBanner.projectName}</strong> (
                {new Date(recoveryBanner.backup.createdAt).toLocaleString()}).
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  loadPayloadIntoStudio(
                    recoveryBanner.backup.payload,
                    `Recovered "${recoveryBanner.projectName}".`
                  )
                }
                className="rounded-[6px] border border-[#ffb224] bg-[#ffb224] px-3 py-1 font-bold text-[#1a1200]"
              >
                Recover session
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecoveryBanner(null);
                  setSessionMeta({
                    activeProjectId: projectId,
                    dirty: false,
                    lastHeartbeatAt: Date.now(),
                  }).catch(() => {});
                }}
                className="rounded-[6px] border border-[#2a313c] bg-[#161a21] px-2.5 py-1 text-[#8d98a8] hover:text-[#edf0f5]"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace: Mobile Android App View or Desktop Suite */}
        {mobileViewMode ? (
          <MobileStudioView
            projectName={projectName}
            images={images}
            voiceAsset={voiceAsset}
            musicAsset={musicAsset}
            timeline={timeline}
            style={style}
            playheadMs={playheadMs}
            totalDurationMs={totalDurationMs}
            selection={selection}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            savedProjects={savedProjects}
            canvasRef={canvasRef}
            canvasW={canvasW}
            canvasH={canvasH}
            playing={playing}
            status={status}
            progress={progress}
            exporting={exporting}
            busy={exporting}
            exportResult={exportResult}
            shapes={availableShapes}
            matchNode={matchNode}
            reportNode={reportNode}
            onTogglePlay={togglePlayPause}
            onSeek={(ms) => {
              setPlayheadMs(ms);
              drawAtMs(ms);
            }}
            onSelect={setSelection}
            onOpenProjectManager={handleOpenProjectModal}
            onOpenSavedProject={async (pid) => {
              const rec = await getProjectFromDb(pid);
              if (rec) {
                await loadPayloadIntoStudio(rec, `Opened project "${rec.name}".`);
              }
            }}
            onDeleteSavedProject={async (pid) => {
              await deleteProjectFromDb(pid);
              await refreshProjectLists(projectId);
            }}
            onManualSaveProject={handleManualSaveProject}
            onRenameProject={handleRenameProject}
            onDeleteImage={handleDeleteImage}
            onDeleteVoice={handleDeleteVoice}
            onDeleteMusic={handleDeleteMusic}
            onDeleteSrt={handleDeleteSrt}
            onUploadSrt={handleSrtUpload}
            onUploadVoice={handleAudioUpload}
            onUploadMusic={handleMusicUpload}
            onUploadImages={handleImagesUpload}
            onUploadZip={handleZipImport}
            onUploadSfx={handleSfxUpload}
            upload={uploadProgress}
            previewJob={previewJob}
            onCancelUpload={() => { cancelLoadRef.current = true; }}
            onAddBuiltInMusic={handleAddBuiltInMusic}
            onReplaceImage={handleReplaceImage}
            onOpenSubtitleEditor={() => setSubtitleModalOpen(true)}
            onOpenSfxLibrary={() => setSfxModalOpen(true)}
            onOpenMotion={() => setMotionModalOpen(true)}
            onStartExport={startMp4Export}
            cloud={cloud}
            cloudCfg={cloudCfg}
            cloudTestMsg={cloudTestMsg}
            onCloudCfg={handleCloudCfg}
            onCloudTest={handleCloudTest}
            onCloudRender={handleCloudRender}
            onCloudCancel={handleCloudCancel}
            onCloudDownload={handleCloudDownload}
            onCloudForget={handleCloudForget}
            onCancel={haltActiveTask}
            onSaveVideo={handleSaveVideo}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onSplit={handleSplit}
            onDuplicate={handleDuplicate}
            onDelete={handleDelete}
            onCopy={handleCopy}
            onPaste={handlePaste}
            onToggleMute={(track) => {
              const next = cloneSnapshot(timelineRef.current);
              next.mutes = { ...next.mutes, [track]: !next.mutes[track] };
              commitTimeline(next);
            }}
            onUpdateStyle={handleUpdateStyle}
            onUpdateVideoClip={handleUpdateVideoClip}
            onUpdateAudioClip={handleUpdateAudioClip}
            onUpdateSfxClip={handleUpdateSfxClip}
            onDesktop={() => setMobileViewMode(false)}
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[260px_minmax(0,1fr)_275px]">
          {/* Left: Media panel */}
          <section className="rounded-[10px] border border-[#2a313c] bg-[#161a21] p-3.5">
            <h2 className="mb-3 text-xs font-semibold tracking-wider text-[#8d98a8] uppercase">
              Media
            </h2>
            <div className="space-y-2.5">
              <label className="block rounded-[8px] border border-dashed border-[#2a313c] bg-[#1f252e] p-2.5 text-xs font-medium text-[#edf0f5]">
                Whole project (.zip)
                <input
                  type="file"
                  accept=".zip"
                  disabled={controlsDisabled}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleZipImport(f);
                    e.target.value = '';
                  }}
                  className="mt-1.5 block w-full text-[11px] text-[#8d98a8] file:mr-2 file:cursor-pointer file:rounded-[6px] file:border file:border-[#2a313c] file:bg-[#161a21] file:px-2.5 file:py-1 file:text-xs file:text-[#edf0f5]"
                />
              </label>

              <label className="block rounded-[8px] border border-dashed border-[#2a313c] bg-[#1f252e] p-2.5 text-xs font-medium text-[#edf0f5]">
                Subtitles (.srt)
                <input
                  type="file"
                  accept=".srt,text/plain"
                  disabled={controlsDisabled}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleSrtUpload(f);
                    e.target.value = '';
                  }}
                  className="mt-1.5 block w-full text-[11px] text-[#8d98a8] file:mr-2 file:cursor-pointer file:rounded-[6px] file:border file:border-[#2a313c] file:bg-[#161a21] file:px-2.5 file:py-1 file:text-xs file:text-[#edf0f5]"
                />
              </label>

              <label className="block rounded-[8px] border border-dashed border-[#2a313c] bg-[#1f252e] p-2.5 text-xs font-medium text-[#edf0f5]">
                Voiceover (master clock)
                <input
                  type="file"
                  accept="audio/*"
                  disabled={controlsDisabled}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleAudioUpload(f);
                    e.target.value = '';
                  }}
                  className="mt-1.5 block w-full text-[11px] text-[#8d98a8] file:mr-2 file:cursor-pointer file:rounded-[6px] file:border file:border-[#2a313c] file:bg-[#161a21] file:px-2.5 file:py-1 file:text-xs file:text-[#edf0f5]"
                />
              </label>

              <label className="block rounded-[8px] border border-dashed border-[#2a313c] bg-[#1f252e] p-2.5 text-xs font-medium text-[#edf0f5]">
                Background music (optional)
                <input
                  type="file"
                  accept="audio/*"
                  disabled={controlsDisabled}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleMusicUpload(f);
                    e.target.value = '';
                  }}
                  className="mt-1.5 block w-full text-[11px] text-[#8d98a8] file:mr-2 file:cursor-pointer file:rounded-[6px] file:border file:border-[#2a313c] file:bg-[#161a21] file:px-2.5 file:py-1 file:text-xs file:text-[#edf0f5]"
                />
              </label>

              <label className="block rounded-[8px] border border-dashed border-[#2a313c] bg-[#1f252e] p-2.5 text-xs font-medium text-[#edf0f5]">
                Images (named 1, 2, 3…)
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={controlsDisabled}
                  onChange={(e) => {
                    if (e.target.files?.length) handleImagesUpload(e.target.files);
                    e.target.value = '';
                  }}
                  className="mt-1.5 block w-full text-[11px] text-[#8d98a8] file:mr-2 file:cursor-pointer file:rounded-[6px] file:border file:border-[#2a313c] file:bg-[#161a21] file:px-2.5 file:py-1 file:text-xs file:text-[#edf0f5]"
                />
              </label>

              <label className="block rounded-[8px] border border-dashed border-[#2a313c] bg-[#1f252e] p-2.5 text-xs font-medium text-[#edf0f5]">
                Your own sounds (optional)
                <input
                  type="file"
                  accept="audio/*"
                  multiple
                  disabled={controlsDisabled}
                  onChange={(e) => {
                    if (e.target.files?.length) handleSfxUpload(e.target.files);
                    e.target.value = '';
                  }}
                  className="mt-1.5 block w-full text-[11px] text-[#8d98a8] file:mr-2 file:cursor-pointer file:rounded-[6px] file:border file:border-[#2a313c] file:bg-[#161a21] file:px-2.5 file:py-1 file:text-xs file:text-[#edf0f5]"
                />
              </label>

              <div className="border-t border-[#2a313c] pt-2 text-[11px] text-[#8d98a8] font-mono-tabular">
                <div>Voiceover: {voiceAsset ? `${voiceAsset.name}` : 'None'}</div>
                <div>Music: {musicAsset ? `${musicAsset.name}` : 'None'}</div>
              </div>
            </div>
          </section>

          {/* Center: Monitor */}
          <section className="order-first rounded-[10px] border border-[#2a313c] bg-[#161a21] p-3.5 lg:order-none">
            <div className="flex items-center justify-center rounded-[8px] bg-black">
              <canvas
                ref={canvasRef}
                width={canvasW}
                height={canvasH}
                className="block max-h-[54vh] max-w-full rounded-[6px]"
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={controlsDisabled || !hasVisualContent}
                onClick={() => startPreview()}
                className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" />
                Play from {(playheadMs / 1000).toFixed(1)}s
              </button>
              <button
                type="button"
                disabled={!busy}
                onClick={haltActiveTask}
                className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2a313c] bg-[#1f252e] px-3 py-1.5 text-xs font-medium text-[#edf0f5] hover:border-[#8d98a8] disabled:opacity-40"
              >
                <Square className="h-3.5 w-3.5" />
                {exporting ? 'Cancel export' : 'Pause'}
              </button>
              <div className="min-w-[140px] flex-1">
                <progress value={progress} max={1} className="h-1.5 w-full accent-[#ffb224]" />
              </div>
            </div>

            <p
              className={`mt-2 text-xs font-mono-tabular ${
                status.bad ? 'text-[#ff8a6b]' : 'text-[#8d98a8]'
              }`}
            >
              {status.text}
            </p>

            <div className="mt-2 border-t border-[#2a313c] pt-2 text-[11px] text-[#8d98a8] font-mono-tabular">
              Master clock: {frameBudget.masterClockMs} ms · Export budget: {frameBudget.frameCount}{' '}
              frames @ {style.fps} FPS ({frameBudget.expectedVideoMs} ms, frame rounding{' '}
              {frameBudget.frameRoundingDiffMs >= 0 ? '+' : ''}
              {frameBudget.frameRoundingDiffMs} ms)
            </div>
          </section>

          {/* Right: Properties & Style panel */}
          <PropertiesPanel
            selection={selection}
            snapshot={timeline}
            images={images}
            sfxNames={sfxNames}
            sfxMetadata={sfxMetadata}
            headroomReport={headroomReport}
            style={style}
            playheadMs={playheadMs}
            exportCaps={exportCaps}
            availableShapes={availableShapes}
            disabled={controlsDisabled}
            onUpdateStyle={handleUpdateStyle}
            onUpdateVideoClip={handleUpdateVideoClip}
            onReplaceClipImage={handleReplaceImage}
            onUpdateAudioClip={handleUpdateAudioClip}
            onUpdateSfxClip={handleUpdateSfxClip}
            onUpdateSubtitleCue={handleUpdateSubtitleCue}
            onUpdateMotionClip={handleUpdateMotionClip}
            onResetTimingToSrt={() => {
              rebuildVideoTrack({
                nextImages: images,
                nextCues: timeline.cues,
                nextVoice: voiceAsset,
                nextMusic: musicAsset,
                plan: null,
                resetManualTiming: true,
                pushHistory: true,
              });
              say('Video timing reset to match SRT.');
            }}
            onFixAudioClipping={handleFixAudioClipping}
            onOpenSfxLibrary={() => setSfxModalOpen(true)}
            onOpenSubtitleEditor={() => setSubtitleModalOpen(true)}
            onOpenMotionModal={() => setMotionModalOpen(true)}
          />
        </div>

        {/* Bottom: Multitrack Timeline & Clip Table */}
        <section className="rounded-[10px] border border-[#2a313c] bg-[#161a21] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <h2 className="text-xs font-semibold tracking-wider text-[#8d98a8] uppercase">
                Timeline
              </h2>
              <div className="inline-flex rounded-[6px] bg-[#0d0f13] p-0.5">
                <button
                  type="button"
                  onClick={() => setTimelineView('multitrack')}
                  className={`inline-flex items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] font-medium ${
                    timelineView === 'multitrack'
                      ? 'bg-[#1f252e] text-[#edf0f5]'
                      : 'text-[#8d98a8] hover:text-[#edf0f5]'
                  }`}
                >
                  <Layers className="h-3 w-3" />
                  Multitrack
                </button>
                <button
                  type="button"
                  onClick={() => setTimelineView('table')}
                  className={`inline-flex items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] font-medium ${
                    timelineView === 'table'
                      ? 'bg-[#1f252e] text-[#edf0f5]'
                      : 'text-[#8d98a8] hover:text-[#edf0f5]'
                  }`}
                >
                  <Table2 className="h-3 w-3" />
                  Clip table
                </button>
              </div>
            </div>
            <span className="text-xs text-[#8d98a8] font-mono-tabular">
              {timeline.videoClips.length} video · {timeline.voiceClips.length} voice ·{' '}
              {timeline.musicClips.length} music · {timeline.sfxClips.length} SFX ·{' '}
              {timeline.cues.length} subs · {(timeline.motionClips || []).length} gfx
            </span>
          </div>

          {timelineView === 'multitrack' ? (
            <MultitrackTimeline
              snapshot={timeline}
              images={images}
              voiceAsset={voiceAsset}
              musicAsset={musicAsset}
              totalDurationMs={totalDurationMs}
              playheadMs={playheadMs}
              selection={selection}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              hasClipboard={clipboard !== null}
              busy={controlsDisabled}
              onScrubPlayhead={(ms) => {
                setPlayheadMs(ms);
                if (!playing && !exporting) drawAtMs(ms);
              }}
              onSelect={setSelection}
              onCommitMove={(sel, newStartMs) => {
                commitTimeline((prev) => moveClipInSnapshot(prev, sel, newStartMs));
              }}
              onCommitTrim={(sel, newStartMs, newEndMs) => {
                commitTimeline((prev) => trimClipInSnapshot(prev, sel, newStartMs, newEndMs));
              }}
              onSplit={handleSplit}
              onDuplicate={handleDuplicate}
              onDelete={handleDelete}
              onCopy={handleCopy}
              onPaste={handlePaste}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onToggleMute={(track) => {
                commitTimeline((prev) => ({
                  ...prev,
                  mutes: { ...prev.mutes, [track]: !prev.mutes[track] },
                }));
              }}
              onAddSfxAtPlayhead={handleAddSfxAtPlayhead}
              onAddMusicAtPlayhead={handleAddMusicAtPlayhead}
              onAddGraphicAtPlayhead={() => setMotionModalOpen(true)}
            />
          ) : (
            <TimelineTable
              clips={resolvedClips}
              cues={timeline.cues}
              totalDurationMs={totalDurationMs}
              sfxNames={sfxNames}
              busy={controlsDisabled}
              onChangeStartMs={handleTableChangeStartMs}
              onChangeClipProp={handleTableChangeClipProp}
              onReplaceClipImage={handleReplaceImage}
            />
          )}
        </section>

        {/* Exported MP4 Measurement & Sync Inspection Report */}
        {exportResult && (
          <section className="rounded-[10px] border border-[#2a313c] bg-[#161a21] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold tracking-wider text-[#8d98a8] uppercase">
                Exported MP4 sync measurement
              </h2>
              <span className="text-xs text-[#8d98a8] font-mono-tabular">
                Encoder: {exportResult.encoderUsed === 'webcodecs' ? 'Browser WebCodecs' : 'Server FFmpeg'} ·{' '}
                {(exportResult.blob.size / 1048576).toFixed(2)} MB
              </span>
            </div>

            {exportResult.inspection ? (
              <div className="grid gap-3 md:grid-cols-4 font-mono-tabular text-xs">
                <div className="border-t border-[#2a313c] pt-2">
                  <div className="font-sans text-[11px] text-[#8d98a8]">Video track</div>
                  <div className="mt-1 text-[#edf0f5]">
                    {exportResult.inspection.video.codec.toUpperCase()} ·{' '}
                    {exportResult.inspection.video.width}×{exportResult.inspection.video.height} @{' '}
                    {exportResult.inspection.video.fps} FPS
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#8d98a8]">
                    {exportResult.inspection.video.frameCount} frames · start{' '}
                    {exportResult.inspection.video.startTimeMs} ms · dur{' '}
                    {exportResult.inspection.video.durationMs} ms
                  </div>
                </div>

                <div className="border-t border-[#2a313c] pt-2">
                  <div className="font-sans text-[11px] text-[#8d98a8]">Audio track</div>
                  {exportResult.inspection.audio ? (
                    <>
                      <div className="mt-1 text-[#edf0f5]">
                        {exportResult.inspection.audio.codec.toUpperCase()} ·{' '}
                        {exportResult.inspection.audio.sampleRate} Hz ·{' '}
                        {exportResult.inspection.audio.channels}ch
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#8d98a8]">
                        start {exportResult.inspection.audio.startTimeMs} ms · dur{' '}
                        {exportResult.inspection.audio.durationMs} ms
                        {exportResult.audioPeakDb !== undefined
                          ? ` · Peak ${exportResult.audioPeakDb.toFixed(1)} dBFS`
                          : ''}
                      </div>
                      {exportResult.audioClipping && (
                        <div className="mt-0.5 text-[11px] text-[#ff8a6b]">
                          Audio mix clipped above 0 dBFS — reduce mix levels to avoid distortion.
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="mt-1 text-[#ff8a6b]">No audio stream detected</div>
                  )}
                </div>

                <div className="border-t border-[#2a313c] pt-2">
                  <div className="font-sans text-[11px] text-[#8d98a8]">
                    Measured A/V sync offset
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[#edf0f5]">
                    {exportResult.inspection.syncStatus === 'exact' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-[#ff8a6b] shrink-0" />
                    )}
                    <span>Start offset: {exportResult.inspection.avStartOffsetMs} ms</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#8d98a8]">
                    Duration diff: {exportResult.inspection.avDurationDiffMs >= 0 ? '+' : ''}
                    {exportResult.inspection.avDurationDiffMs} ms
                  </div>
                </div>

                <div className="border-t border-[#2a313c] pt-2">
                  <div className="font-sans text-[11px] text-[#8d98a8]">Master clock vs export</div>
                  <div className="mt-1 text-[#edf0f5]">Master: {exportResult.masterClockMs} ms</div>
                  <div className="mt-0.5 text-[11px] text-[#8d98a8]">
                    Frame rounding: {exportResult.frameRoundingDiffMs >= 0 ? '+' : ''}
                    {exportResult.frameRoundingDiffMs} ms (zero drift)
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#ff8a6b]">
                Could not run ffprobe inspection: {exportResult.inspectionError || 'Unknown error'}
              </p>
            )}
          </section>
        )}

        {reportNode}

        {matchNode}
          </>
        )}
      </div>

      {/* Saved Projects, Backups & Export/Import Modal */}
      <ProjectManagerModal
        open={projectModalOpen}
        currentProjectId={projectId}
        currentProjectName={projectName}
        projects={savedProjects}
        backups={backups}
        onClose={() => setProjectModalOpen(false)}
        onRenameProject={(name) => {
          setProjectName(name);
          projectNameRef.current = name;
          markDirty();
        }}
        onSaveSnapshot={handleCreateManualBackup}
        onOpenProject={async (pid) => {
          const rec = await getProjectFromDb(pid);
          if (rec) {
            await loadPayloadIntoStudio(rec, `Opened project "${rec.name}".`);
            setProjectModalOpen(false);
          }
        }}
        onDeleteProject={async (pid) => {
          await deleteProjectFromDb(pid);
          await refreshProjectLists(projectId);
        }}
        onRestoreBackup={async (bak) => {
          await loadPayloadIntoStudio(bak.payload, `Restored backup "${bak.label}".`);
          setProjectModalOpen(false);
        }}
        onExportProjectFile={handleExportProjectArchive}
        onImportProjectFile={handleImportProjectArchive}
      />

      <SubtitleEditorModal
        open={subtitleModalOpen}
        cues={timeline.cues}
        subtitleStyle={style.subtitleStyle || DEFAULT_SUBTITLE_STYLE}
        playheadMs={playheadMs}
        disabled={controlsDisabled}
        onClose={() => setSubtitleModalOpen(false)}
        onUpdateCue={handleUpdateSubtitleCue}
        onAddCue={handleAddSubtitleCue}
        onDeleteCue={handleDeleteSubtitleCue}
        onShiftAllCues={handleShiftAllSubtitleCues}
        onImportSrt={handleSrtUpload}
        onExportSrt={handleExportSrt}
        onUpdateSubtitleStyle={handleUpdateSubtitleStyle}
        onResetSubtitleStyle={handleResetSubtitleStyle}
        onJumpToMs={(ms) => {
          setPlayheadMs(ms);
          if (!playing && !exporting) drawAtMs(ms);
        }}
      />

      <SfxLibraryModal
        open={sfxModalOpen}
        freesoundConfigured={freesoundConfigured}
        sfxNames={sfxNames}
        sfxMetadata={sfxMetadata}
        sfxClips={timeline.sfxClips}
        playheadMs={playheadMs}
        disabled={controlsDisabled}
        onClose={() => setSfxModalOpen(false)}
        onAuditionBuiltInOrLocal={handleAuditionSfx}
        onInsertSfxAtPlayhead={handleInsertSfxAtPlayhead}
        onLoadFreesoundItem={handleLoadFreesoundItem}
        onUploadCustomSfx={handleSfxUpload}
      />

      <MotionGraphicsModal
        open={motionModalOpen}
        playheadMs={playheadMs}
        cues={timeline.cues}
        motionClipsCount={(timeline.motionClips || []).length}
        disabled={controlsDisabled}
        onClose={() => setMotionModalOpen(false)}
        onInsertClip={handleInsertMotionClip}
      />
    </div>
  );
}
