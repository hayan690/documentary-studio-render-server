import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import JSZip from 'jszip';
import {
  ActiveSheetType,
  AudioAsset,
  AudioClip,
  BackupEntity,
  CloudJobSummary,
  CloudState,
  Cue,
  ImageAsset,
  LocalExportState,
  MotionGraphicClip,
  PersistedProjectPayload,
  ProjectStyle,
  SfxClip,
  TimelineSelection,
  TimelineSnapshot,
  TrackType,
  VideoClip,
} from './types/studio';
import {
  applyGlobalStylePreservingEdits,
  createDefaultStyle,
  createEmptyTimeline,
  createSampleProjectPayload,
  deleteSelection,
  duplicateSelection,
  getMasterClockDurationMs,
  nextClipId,
  splitAtPlayhead,
} from './engine/timelineActions';
import {
  autoMatchImages,
  exportSrt,
  naturalCompare,
  parseDimensions,
  parsePrompts,
  parseSrt,
} from './engine/srtParser';
import {
  analyzeAudioHeadroom,
  BuiltInMusicOption,
  computePeaks,
  decodeAudioBlob,
  DEFAULT_BUILT_IN_SFX_NAMES,
  LiveWebAudioPlayer,
  PcmBuffer,
  synthesizeBuiltInMusic,
  synthesizeBuiltInSfx,
} from './engine/audioSynth';
import { projectRepo } from './data/projectRepository';
import { mediaBlobStore } from './data/mediaBlobStore';
import { cloudRenderClient } from './data/cloudRenderClient';
import { HomeScreen } from './components/HomeScreen';
import { EditorScreen } from './components/EditorScreen';
import { StudioSheetContainer } from './components/sheets/StudioSheetContainer';
import { MediaSheet } from './components/sheets/MediaSheet';
import { MatchAndRenameSheet } from './components/sheets/MatchAndRenameSheet';
import { TransitionSheet } from './components/sheets/TransitionSheet';
import { CameraSheet } from './components/sheets/CameraSheet';
import { TimingSheet } from './components/sheets/TimingSheet';
import { AudioSheet } from './components/sheets/AudioSheet';
import { SubtitlesSheet } from './components/sheets/SubtitlesSheet';
import { SoundLibrarySheet } from './components/sheets/SoundLibrarySheet';
import { MotionGraphicsSheet } from './components/sheets/MotionGraphicsSheet';
import { StyleSheet } from './components/sheets/StyleSheet';
import { ExportSheet } from './components/sheets/ExportSheet';
import { ProjectsSheet } from './components/sheets/ProjectsSheet';
import { SettingsSheet } from './components/sheets/SettingsSheet';

const MAX_UNDO_STEPS = 60;

function triggerBlobDownload(blobOrUrl: Blob | string, filename: string) {
  const url = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (typeof blobOrUrl !== 'string') {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

export function App() {
  const [screen, setScreen] = useState<'HOME' | 'EDITOR'>('HOME');
  const [project, setProject] = useState<PersistedProjectPayload | null>(null);
  const [savedProjects, setSavedProjects] = useState<PersistedProjectPayload[]>(() =>
    projectRepo.getProjects()
  );
  const [crashRecovery, setCrashRecovery] = useState<BackupEntity | null>(() =>
    projectRepo.getCrashRecoveryCheckpoint()
  );

  // Importing indicator
  const [importingBusy, setImportingBusy] = useState(false);
  const [importingMessage, setImportingMessage] = useState('');

  // Playback & Editor UI state
  const [playheadMs, setPlayheadMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selection, setSelection] = useState<TimelineSelection | null>(null);
  const [pxPerSec, setPxPerSec] = useState(40);
  const [tableViewMode, setTableViewMode] = useState(false);
  const [activeSheet, setActiveSheet] = useState<ActiveSheetType | null>(null);

  // Undo / Redo Stacks
  const [undoStack, setUndoStack] = useState<TimelineSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<TimelineSnapshot[]>([]);

  // Audio PCM Refs
  const playerRef = useRef<LiveWebAudioPlayer>(new LiveWebAudioPlayer());
  const voicePcmRef = useRef<PcmBuffer | null>(null);
  const musicPcmRef = useRef<PcmBuffer | null>(null);
  const sfxMapRef = useRef<Record<string, PcmBuffer>>({});
  const sfxDurationsRef = useRef<Record<string, number>>({});
  const localExportCancelledRef = useRef(false);

  // Cloud State
  const [cloud, setCloud] = useState<CloudState>(() => ({
    serverUrl: cloudRenderClient.getSavedServerUrl(),
    authToken: cloudRenderClient.getSavedToken(),
    activeJobId: '',
    jobStatus: '',
    progress: 0,
    message: '',
    etaSeconds: null,
    downloadReady: false,
    localDownloadedPath: null,
    error: '',
    history: [],
    checkingHealth: false,
    healthOk: null,
    healthMessage: '',
  }));

  // Local Export State
  const [localExport, setLocalExport] = useState<LocalExportState>({
    running: false,
    progress: 0,
    message: '',
    outputPath: null,
    blobUrl: null,
    error: '',
  });

  // Lazily prepare SFX PCM map shortly after mount (non-blocking)
  const ensureSfxPcm = useCallback((name: string): PcmBuffer => {
    if (!sfxMapRef.current[name]) {
      const pcm = synthesizeBuiltInSfx(name);
      sfxMapRef.current[name] = pcm;
      sfxDurationsRef.current[name] = Math.round((pcm.left.length * 1000) / pcm.sampleRate);
    }
    return sfxMapRef.current[name];
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      for (const name of DEFAULT_BUILT_IN_SFX_NAMES) {
        ensureSfxPcm(name);
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [ensureSfxPcm]);

  // Fetch initial cloud render history silently so Settings & Home badges stay fresh
  const refreshCloudJobs = useCallback(
    async (customUrl?: string, customToken?: string): Promise<CloudJobSummary[]> => {
      const url = customUrl ?? cloud.serverUrl;
      const token = customToken ?? cloud.authToken;
      const jobs = await cloudRenderClient.listJobs(url, token);
      setCloud((prev) => {
        const activeMatch = prev.activeJobId
          ? jobs.find((j) => j.id === prev.activeJobId)
          : undefined;
        return {
          ...prev,
          history: jobs,
          ...(activeMatch
            ? {
                jobStatus: activeMatch.status,
                progress: activeMatch.progress,
                message: activeMatch.message || prev.message,
                etaSeconds: activeMatch.etaSeconds ?? prev.etaSeconds,
                downloadReady: activeMatch.status === 'done',
              }
            : {}),
        };
      });
      return jobs;
    },
    [cloud.serverUrl, cloud.authToken]
  );

  useEffect(() => {
    refreshCloudJobs().catch(() => {
      // Ignore silent startup check failure if offline
    });
  }, [refreshCloudJobs]);

  // Poll active cloud render job in background regardless of active sheet
  useEffect(() => {
    const isPollingActive =
      cloud.activeJobId &&
      (cloud.jobStatus === 'queued' ||
        cloud.jobStatus === 'rendering' ||
        cloud.jobStatus === 'uploading');

    if (!isPollingActive) return;

    const timer = window.setInterval(async () => {
      try {
        const job = await cloudRenderClient.pollJob(
          cloud.serverUrl,
          cloud.authToken,
          cloud.activeJobId
        );
        setCloud((prev) => {
          const updatedHistory = prev.history.some((h) => h.id === job.id)
            ? prev.history.map((h) => (h.id === job.id ? job : h))
            : [job, ...prev.history];
          return {
            ...prev,
            jobStatus: job.status,
            progress: job.progress,
            message: job.message || (job.status === 'done' ? 'Render complete!' : 'Rendering...'),
            etaSeconds: job.etaSeconds ?? null,
            downloadReady: job.status === 'done',
            error: job.status === 'failed' ? job.message || 'Render failed on server' : '',
            history: updatedHistory,
          };
        });
        if (job.status === 'done' || job.status === 'failed' || job.status === 'cancelled') {
          refreshCloudJobs().catch(() => {});
        }
      } catch {
        // Keep retrying smoothly on transient network hiccup
      }
    }, 1800);

    return () => window.clearInterval(timer);
  }, [cloud.activeJobId, cloud.jobStatus, cloud.serverUrl, cloud.authToken, refreshCloudJobs]);

  // Hydrate audio & image blobs when opening a project
  const openProjectIntoEditor = useCallback(async (raw: PersistedProjectPayload) => {
    playerRef.current.stop();
    setIsPlaying(false);
    setPlayheadMs(0);
    setSelection(null);
    setUndoStack([]);
    setRedoStack([]);
    voicePcmRef.current = null;
    musicPcmRef.current = null;

    // Fast hydration from IndexedDB if needed
    const hydratedImages = await mediaBlobStore.hydrateImageUrls(raw.images);
    const hydrated: PersistedProjectPayload = {
      ...raw,
      images: hydratedImages,
    };

    setProject(hydrated);
    setScreen('EDITOR');
    projectRepo.setActiveProjectId(hydrated.id);

    // Hydrate audio asynchronously so editor opens immediately with 0ms lag
    if (hydrated.voice) {
      mediaBlobStore.getBlob(hydrated.voice.id).then(async (blob) => {
        if (blob) {
          try {
            voicePcmRef.current = await decodeAudioBlob(blob);
          } catch {
            // Ignored
          }
        }
      });
    }
    if (hydrated.music) {
      if (hydrated.music.builtInMusicId) {
        musicPcmRef.current = synthesizeBuiltInMusic(hydrated.music.builtInMusicId, 16);
      } else {
        mediaBlobStore.getBlob(hydrated.music.id).then(async (blob) => {
          if (blob) {
            try {
              musicPcmRef.current = await decodeAudioBlob(blob);
            } catch {
              // Ignored
            }
          }
        });
      }
    }
  }, []);

  // Auto-save debounced project persistence + crash checkpoint
  useEffect(() => {
    if (!project) return;
    const timer = window.setTimeout(() => {
      projectRepo.saveProject(project);
      projectRepo.saveCrashRecoveryCheckpoint(project);
      setSavedProjects(projectRepo.getProjects());
    }, 650);
    return () => window.clearTimeout(timer);
  }, [project]);

  const totalDurationMs = useMemo(() => {
    if (!project) return 9000;
    return getMasterClockDurationMs(project.voice, project.music, project.timeline);
  }, [project]);

  // Playback animation loop
  useEffect(() => {
    if (!isPlaying || !project) return;
    let rafId = 0;
    const startWall = performance.now();
    const startPlayhead = playheadMs;

    const tick = () => {
      const elapsed = performance.now() - startWall;
      const nextMs = startPlayhead + elapsed;
      if (nextMs >= totalDurationMs) {
        setPlayheadMs(totalDurationMs);
        setIsPlaying(false);
        playerRef.current.stop();
        return;
      }
      setPlayheadMs(Math.round(nextMs));
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, totalDurationMs]);

  const stopPlayback = useCallback(() => {
    setIsPlaying(false);
    playerRef.current.stop();
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (!project) return;
    if (isPlaying) {
      stopPlayback();
    } else {
      const startFrom = playheadMs >= totalDurationMs - 40 ? 0 : playheadMs;
      if (startFrom !== playheadMs) setPlayheadMs(startFrom);
      // Ensure any used SFX exist
      for (const sc of project.timeline.sfxClips) {
        ensureSfxPcm(sc.sfxName);
      }
      playerRef.current.startMultitrackFrom(
        startFrom,
        totalDurationMs,
        voicePcmRef.current,
        musicPcmRef.current,
        project.timeline.voiceClips,
        project.timeline.musicClips,
        project.timeline.sfxClips,
        sfxMapRef.current,
        project.timeline.mutes,
        project.style.ducking
      );
      setIsPlaying(true);
    }
  }, [project, isPlaying, playheadMs, totalDurationMs, stopPlayback, ensureSfxPcm]);

  const handleSeekMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, Math.min(totalDurationMs, Math.round(ms)));
      setPlayheadMs(clamped);
      if (isPlaying && project) {
        playerRef.current.startMultitrackFrom(
          clamped,
          totalDurationMs,
          voicePcmRef.current,
          musicPcmRef.current,
          project.timeline.voiceClips,
          project.timeline.musicClips,
          project.timeline.sfxClips,
          sfxMapRef.current,
          project.timeline.mutes,
          project.style.ducking
        );
      }
    },
    [totalDurationMs, isPlaying, project]
  );

  // Timeline updater with undo/redo
  const commitTimelineUpdate = useCallback(
    (updater: (prev: TimelineSnapshot) => TimelineSnapshot, pushHistory = true) => {
      setProject((prev) => {
        if (!prev) return prev;
        if (pushHistory) {
          setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), prev.timeline]);
          setRedoStack([]);
        }
        return {
          ...prev,
          timeline: updater(prev.timeline),
          updatedAt: Date.now(),
        };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    if (!project || undoStack.length === 0) return;
    const prevSnap = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, project.timeline]);
    setProject((p) => (p ? { ...p, timeline: prevSnap, updatedAt: Date.now() } : p));
  }, [project, undoStack]);

  const handleRedo = useCallback(() => {
    if (!project || redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, project.timeline]);
    setProject((p) => (p ? { ...p, timeline: nextSnap, updatedAt: Date.now() } : p));
  }, [project, redoStack]);

  // Keyboard shortcuts
  useEffect(() => {
    if (screen !== 'EDITOR' || activeSheet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSeekMs(playheadMs - 500);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSeekMs(playheadMs + 500);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, activeSheet, handleTogglePlay, handleUndo, handleRedo, handleSeekMs, playheadMs]);

  // Instant 1,000-image upload handler (zero base64, instant objectUrls, background chunked IDB)
  const processImageFilesToAssets = (files: FileList): ImageAsset[] => {
    const validFiles = Array.from(files)
      .filter(
        (f) =>
          f.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name)
      )
      .slice(0, 1000);

    validFiles.sort((a, b) => naturalCompare(a.name, b.name));

    const batch: Array<{ key: string; blob: Blob }> = [];
    const assets: ImageAsset[] = validFiles.map((file) => {
      const id = nextClipId('img');
      const objectUrl = mediaBlobStore.registerBlobInstant(id, file, false);
      batch.push({ key: id, blob: file });
      return {
        id,
        name: file.name,
        objectUrl,
        width: 1920,
        height: 1080,
      };
    });

    if (batch.length > 0) {
      mediaBlobStore.registerBlobsBatch(batch);
    }
    return assets;
  };

  // Home Screen Handlers
  const handleCreateBlankProject = (name: string, size: string) => {
    const payload: PersistedProjectPayload = {
      id: `proj_${Date.now()}`,
      name,
      promptsText: '',
      style: createDefaultStyle(size),
      timeline: createEmptyTimeline(),
      images: [],
      voice: null,
      music: null,
      updatedAt: Date.now(),
    };
    projectRepo.saveProject(payload);
    setSavedProjects(projectRepo.getProjects());
    openProjectIntoEditor(payload);
  };

  const handleOpenSampleProject = () => {
    const sample = createSampleProjectPayload();
    openProjectIntoEditor(sample);
  };

  const handleCreateProjectFromImages = (files: FileList) => {
    const newAssets = processImageFilesToAssets(files);
    if (newAssets.length === 0) return;
    const style = createDefaultStyle('1920x1080');
    const matched = autoMatchImages(newAssets, [], []);
    const totalMs = Math.max(9000, matched.length * 3000);
    const snap = applyGlobalStylePreservingEdits(
      createEmptyTimeline(),
      matched,
      totalMs,
      style,
      sfxDurationsRef.current
    );
    const payload: PersistedProjectPayload = {
      id: `proj_${Date.now()}`,
      name: `Batch Project (${matched.length} Images)`,
      promptsText: '',
      style,
      timeline: snap,
      images: matched,
      voice: null,
      music: null,
      updatedAt: Date.now(),
    };
    projectRepo.saveProject(payload);
    setSavedProjects(projectRepo.getProjects());
    openProjectIntoEditor(payload);
  };

  const handleImportZipToNewOrCurrent = async (file: File, intoCurrentProject: boolean) => {
    setImportingBusy(true);
    setImportingMessage(`Extracting ${file.name}...`);
    try {
      // Detect whether it's an exported project archive (has project.json) vs media bundle
      const zip = await JSZip.loadAsync(file);
      if (zip.file('project.json')) {
        const restored = await projectRepo.importProjectArchive(file);
        projectRepo.saveProject(restored);
        setSavedProjects(projectRepo.getProjects());
        await openProjectIntoEditor(restored);
        return;
      }

      const targetId = intoCurrentProject && project ? project.id : `proj_${Date.now()}`;
      const imported = await projectRepo.importMediaBundleZip(targetId, file);

      const prompts = parsePrompts(imported.promptsText);
      const matched = autoMatchImages(imported.images, prompts, imported.cues);
      const voice =
        imported.selectedVoiceIdx >= 0 ? imported.audioFiles[imported.selectedVoiceIdx] : null;
      const music =
        imported.selectedMusicIdx >= 0 ? imported.audioFiles[imported.selectedMusicIdx] : null;

      const style = intoCurrentProject && project ? project.style : createDefaultStyle('1920x1080');
      const baseSnap: TimelineSnapshot = {
        ...(intoCurrentProject && project ? project.timeline : createEmptyTimeline()),
        cues: imported.cues.length > 0 ? imported.cues : intoCurrentProject && project ? project.timeline.cues : [],
        voiceClips: voice
          ? [
              {
                id: nextClipId('voc'),
                name: voice.name,
                startMs: 0,
                endMs: voice.durationMs,
                offsetMs: 0,
                volume: 1.0,
                fadeInMs: 0,
                fadeOutMs: 0,
                normalize: false,
              },
            ]
          : intoCurrentProject && project
            ? project.timeline.voiceClips
            : [],
        musicClips: music
          ? [
              {
                id: nextClipId('mus'),
                name: music.name,
                startMs: 0,
                endMs: Math.max(music.durationMs, voice?.durationMs || 9000),
                offsetMs: 0,
                volume: 0.45,
                fadeInMs: 800,
                fadeOutMs: 1200,
                normalize: false,
              },
            ]
          : intoCurrentProject && project
            ? project.timeline.musicClips
            : [],
      };

      const durMs = getMasterClockDurationMs(voice, music, baseSnap);
      const allImages =
        intoCurrentProject && project ? [...project.images, ...matched] : matched;
      const nextSnap = applyGlobalStylePreservingEdits(
        baseSnap,
        allImages,
        durMs,
        style,
        sfxDurationsRef.current
      );

      const nextPayload: PersistedProjectPayload = {
        id: targetId,
        name:
          intoCurrentProject && project
            ? project.name
            : file.name.replace(/\.zip$/i, '') || 'Imported Documentary',
        promptsText: imported.promptsText || (intoCurrentProject && project ? project.promptsText : ''),
        style,
        timeline: nextSnap,
        images: allImages,
        voice: voice || (intoCurrentProject && project ? project.voice : null),
        music: music || (intoCurrentProject && project ? project.music : null),
        updatedAt: Date.now(),
      };

      projectRepo.saveProject(nextPayload);
      setSavedProjects(projectRepo.getProjects());
      await openProjectIntoEditor(nextPayload);
    } catch (err) {
      console.error(err);
    } finally {
      setImportingBusy(false);
      setImportingMessage('');
    }
  };

  // Editor Media Actions (100% Instant!)
  const handleAddImages = useCallback(
    (files: FileList) => {
      if (!project) return;
      const addedAssets = processImageFilesToAssets(files);
      if (addedAssets.length === 0) return;

      setProject((prev) => {
        if (!prev) return prev;
        setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), prev.timeline]);
        setRedoStack([]);

        const prompts = parsePrompts(prev.promptsText || '');
        const combined = [...prev.images, ...addedAssets];
        const matched = prompts.length > 0 ? autoMatchImages(combined, prompts, prev.timeline.cues) : combined;
        const dur = getMasterClockDurationMs(prev.voice, prev.music, prev.timeline);
        const targetDur = Math.max(dur, matched.length * 2500);
        const nextSnap = applyGlobalStylePreservingEdits(
          prev.timeline,
          matched,
          targetDur,
          prev.style,
          sfxDurationsRef.current
        );
        return {
          ...prev,
          images: matched,
          timeline: nextSnap,
          updatedAt: Date.now(),
        };
      });
    },
    [project]
  );

  const handleAddVoice = async (file: File) => {
    if (!project) return;
    const id = nextClipId('voc_asset');
    mediaBlobStore.registerBlobInstant(id, file, true);
    let pcm: PcmBuffer | null = null;
    try {
      pcm = await decodeAudioBlob(file);
    } catch {
      pcm = null;
    }
    voicePcmRef.current = pcm;
    const durMs = pcm ? Math.round((pcm.left.length * 1000) / pcm.sampleRate) : 10_000;
    const asset: AudioAsset = {
      id,
      name: file.name,
      durationMs: durMs,
      sampleRate: pcm?.sampleRate || 44100,
      peaks: pcm ? computePeaks(pcm, 160) : new Array(160).fill(0.35),
    };

    setProject((prev) => {
      if (!prev) return prev;
      setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), prev.timeline]);
      const voiceClip: AudioClip = {
        id: nextClipId('voc'),
        name: file.name,
        startMs: 0,
        endMs: durMs,
        offsetMs: 0,
        volume: 1.0,
        fadeInMs: 0,
        fadeOutMs: 0,
        normalize: false,
      };
      const baseSnap: TimelineSnapshot = {
        ...prev.timeline,
        voiceClips: [voiceClip],
      };
      const nextSnap = applyGlobalStylePreservingEdits(
        baseSnap,
        prev.images,
        durMs,
        prev.style,
        sfxDurationsRef.current
      );
      return { ...prev, voice: asset, timeline: nextSnap, updatedAt: Date.now() };
    });
  };

  const handleAddMusic = async (file: File) => {
    if (!project) return;
    const id = nextClipId('mus_asset');
    mediaBlobStore.registerBlobInstant(id, file, true);
    let pcm: PcmBuffer | null = null;
    try {
      pcm = await decodeAudioBlob(file);
    } catch {
      pcm = null;
    }
    musicPcmRef.current = pcm;
    const durMs = pcm ? Math.round((pcm.left.length * 1000) / pcm.sampleRate) : 30_000;
    const asset: AudioAsset = {
      id,
      name: file.name,
      durationMs: durMs,
      sampleRate: pcm?.sampleRate || 44100,
      peaks: pcm ? computePeaks(pcm, 160) : new Array(160).fill(0.35),
    };
    const masterMs = Math.max(totalDurationMs, durMs);

    setProject((prev) => {
      if (!prev) return prev;
      setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), prev.timeline]);
      const clip: AudioClip = {
        id: nextClipId('mus'),
        name: file.name,
        startMs: 0,
        endMs: masterMs,
        offsetMs: 0,
        volume: 0.45,
        fadeInMs: 800,
        fadeOutMs: 1200,
        normalize: false,
      };
      return {
        ...prev,
        music: asset,
        timeline: { ...prev.timeline, musicClips: [clip] },
        updatedAt: Date.now(),
      };
    });
  };

  const handleSelectBuiltInMusic = (opt: BuiltInMusicOption) => {
    if (!project) return;
    const asset = projectRepo.createBuiltInMusicAsset(opt.id, opt.label);
    musicPcmRef.current = synthesizeBuiltInMusic(opt.id, 16);
    const durMs = Math.max(totalDurationMs, 16000);
    setProject((prev) => {
      if (!prev) return prev;
      setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), prev.timeline]);
      const clip: AudioClip = {
        id: nextClipId('mus'),
        name: opt.label,
        startMs: 0,
        endMs: durMs,
        offsetMs: 0,
        volume: 0.45,
        fadeInMs: 800,
        fadeOutMs: 1200,
        normalize: false,
      };
      return {
        ...prev,
        music: asset,
        timeline: { ...prev.timeline, musicClips: [clip] },
        updatedAt: Date.now(),
      };
    });
  };

  const handleAddSrt = async (file: File) => {
    if (!project) return;
    const text = await file.text();
    const cues = parseSrt(text);
    commitTimelineUpdate((snap) => ({ ...snap, cues }));
  };

  const handleUpdateStyle = (updater: (s: ProjectStyle) => ProjectStyle) => {
    if (!project) return;
    setProject((prev) => {
      if (!prev) return prev;
      const nextStyle = updater(prev.style);
      const dur = getMasterClockDurationMs(prev.voice, prev.music, prev.timeline);
      const nextSnap = applyGlobalStylePreservingEdits(
        prev.timeline,
        prev.images,
        dur,
        nextStyle,
        sfxDurationsRef.current
      );
      return {
        ...prev,
        style: nextStyle,
        timeline: nextSnap,
        updatedAt: Date.now(),
      };
    });
  };

  // Cloud & Export Actions
  const handleTestHealth = async (url: string, token: string) => {
    setCloud((prev) => ({ ...prev, checkingHealth: true, healthMessage: 'Checking server...' }));
    const res = await cloudRenderClient.checkHealth(url, token);
    setCloud((prev) => ({
      ...prev,
      checkingHealth: false,
      healthOk: res.ok,
      healthMessage: res.message,
    }));
    if (res.ok) {
      refreshCloudJobs(url, token).catch(() => {});
    }
  };

  const handleStartCloudRender = async () => {
    if (!project) return;
    const [w, h] = parseDimensions(project.style.size);
    setCloud((prev) => ({
      ...prev,
      jobStatus: 'uploading',
      progress: 2,
      message: 'Preparing cloud render...',
      error: '',
      downloadReady: false,
    }));

    try {
      const jobId = await cloudRenderClient.submitCloudRenderJob(
        cloud.serverUrl,
        cloud.authToken,
        project.name,
        w,
        h,
        project.style.fps,
        totalDurationMs,
        project.style,
        project.timeline,
        project.images,
        project.voice,
        project.music,
        (pct, message) => {
          setCloud((prev) => ({ ...prev, progress: pct, message }));
        }
      );

      setCloud((prev) => ({
        ...prev,
        activeJobId: jobId,
        jobStatus: 'queued',
        progress: 2,
        message: 'Queued on server workers...',
      }));
      refreshCloudJobs().catch(() => {});
    } catch (err) {
      setCloud((prev) => ({
        ...prev,
        jobStatus: 'failed',
        error: (err as Error).message || 'Cloud render upload failed',
      }));
    }
  };

  const handleDownloadCloudMp4 = async (jobId: string, title: string) => {
    const blob = await cloudRenderClient.downloadResultMp4(cloud.serverUrl, cloud.authToken, jobId);
    const safeName = (title || 'documentary').replace(/[^a-z0-9-_]+/gi, '_');
    triggerBlobDownload(blob, `${safeName}.mp4`);
  };

  const handleRetryCloudJob = async (jobId: string) => {
    await cloudRenderClient.retryJob(cloud.serverUrl, cloud.authToken, jobId);
    setCloud((prev) => ({
      ...prev,
      activeJobId: jobId,
      jobStatus: 'queued',
      progress: 5,
      message: 'Re-queued on server...',
      error: '',
    }));
    refreshCloudJobs().catch(() => {});
  };

  const handleDeleteCloudJob = async (jobId: string) => {
    await cloudRenderClient.deleteJob(cloud.serverUrl, cloud.authToken, jobId);
    setCloud((prev) => ({
      ...prev,
      history: prev.history.filter((j) => j.id !== jobId),
      ...(prev.activeJobId === jobId ? { activeJobId: '', jobStatus: '', progress: 0 } : {}),
    }));
  };

  const handleStartLocalExport = async () => {
    if (!project) return;
    localExportCancelledRef.current = false;
    const [w, h] = parseDimensions(project.style.size);
    setLocalExport({
      running: true,
      progress: 1,
      message: 'Initializing browser encoder...',
      blobUrl: null,
      error: '',
    });

    try {
      for (const sc of project.timeline.sfxClips) {
        ensureSfxPcm(sc.sfxName);
      }
      const blob = await cloudRenderClient.renderLocalVideo(
        w,
        h,
        project.style.fps,
        totalDurationMs,
        project.style,
        project.timeline,
        project.images,
        (img) => mediaBlobStore.getCachedImageElement(img),
        voicePcmRef.current,
        musicPcmRef.current,
        sfxMapRef.current,
        (pct, message) => {
          setLocalExport((prev) => ({ ...prev, progress: pct, message }));
        },
        () => localExportCancelledRef.current
      );
      const url = URL.createObjectURL(blob);
      setLocalExport({
        running: false,
        progress: 100,
        message: 'Browser video export complete!',
        blobUrl: url,
        error: '',
      });
    } catch (err) {
      setLocalExport((prev) => ({
        ...prev,
        running: false,
        error: (err as Error).message || 'Local export failed',
      }));
    }
  };

  // Headroom Report
  const headroomReport = useMemo(() => {
    if (!project) {
      return analyzeAudioHeadroom(
        null,
        null,
        [],
        [],
        [],
        {},
        { voice: false, music: false, sfx: false, subtitles: false, graphics: false },
        createDefaultStyle().ducking
      );
    }
    return analyzeAudioHeadroom(
      voicePcmRef.current,
      musicPcmRef.current,
      project.timeline.voiceClips,
      project.timeline.musicClips,
      project.timeline.sfxClips,
      sfxMapRef.current,
      project.timeline.mutes,
      project.style.ducking
    );
  }, [project]);

  // Selected Clip Helpers for Contextual Sheets
  const selectedVideoClip: VideoClip | null =
    project && selection?.track === 'VIDEO'
      ? project.timeline.videoClips.find((c) => c.id === selection.id) || null
      : null;

  const selectedTimingRange = useMemo(() => {
    if (!project || !selection) return null;
    const t = project.timeline;
    switch (selection.track) {
      case 'VIDEO': {
        const c = t.videoClips.find((x) => x.id === selection.id);
        return c ? { startMs: c.startMs, endMs: c.endMs } : null;
      }
      case 'SUBTITLES': {
        const c = t.cues.find((x) => x.id === selection.id);
        return c ? { startMs: c.startMs, endMs: c.endMs } : null;
      }
      case 'VOICE': {
        const c = t.voiceClips.find((x) => x.id === selection.id);
        return c ? { startMs: c.startMs, endMs: c.endMs } : null;
      }
      case 'MUSIC': {
        const c = t.musicClips.find((x) => x.id === selection.id);
        return c ? { startMs: c.startMs, endMs: c.endMs } : null;
      }
      case 'SFX': {
        const c = t.sfxClips.find((x) => x.id === selection.id);
        return c ? { startMs: c.startMs, endMs: c.endMs } : null;
      }
      case 'GRAPHICS': {
        const c = t.motionClips.find((x) => x.id === selection.id);
        return c ? { startMs: c.startMs, endMs: c.endMs } : null;
      }
    }
  }, [project, selection]);

  const nudgeSelectedTiming = (which: 'start' | 'end', deltaMs: number) => {
    if (!selection) return;
    commitTimelineUpdate((snap) => {
      const updateRange = <T extends { id: string; startMs: number; endMs: number }>(
        arr: T[],
        minDur = 150
      ): T[] =>
        arr
          .map((item) => {
            if (item.id !== selection.id) return item;
            if (which === 'start') {
              const ns = Math.max(0, Math.min(item.endMs - minDur, item.startMs + deltaMs));
              return { ...item, startMs: ns, manualTiming: true };
            } else {
              const ne = Math.max(item.startMs + minDur, item.endMs + deltaMs);
              return { ...item, endMs: ne, manualTiming: true };
            }
          })
          .sort((a, b) => a.startMs - b.startMs);

      switch (selection.track) {
        case 'VIDEO':
          return {
            ...snap,
            videoClips: updateRange(snap.videoClips),
            hasManualVideoTiming: true,
          };
        case 'SUBTITLES':
          return { ...snap, cues: updateRange(snap.cues, 200) };
        case 'VOICE':
          return { ...snap, voiceClips: updateRange(snap.voiceClips) };
        case 'MUSIC':
          return { ...snap, musicClips: updateRange(snap.musicClips) };
        case 'SFX':
          return {
            ...snap,
            sfxClips: updateRange(snap.sfxClips, 80).map((s) =>
              s.id === selection.id ? { ...s, manual: true, autoKey: null } : s
            ),
          };
        case 'GRAPHICS':
          return { ...snap, motionClips: updateRange(snap.motionClips, 300) };
      }
    });
  };

  return (
    <>
      {screen === 'HOME' || !project ? (
        <HomeScreen
          savedProjects={savedProjects}
          crashRecovery={crashRecovery}
          cloud={cloud}
          importingBusy={importingBusy}
          importingMessage={importingMessage}
          onCreateBlankProject={handleCreateBlankProject}
          onOpenSampleProject={handleOpenSampleProject}
          onOpenProject={openProjectIntoEditor}
          onDeleteProject={(id) => {
            projectRepo.deleteProject(id);
            setSavedProjects(projectRepo.getProjects());
          }}
          onImportZipBundle={(f) => handleImportZipToNewOrCurrent(f, false)}
          onCreateProjectFromImages={handleCreateProjectFromImages}
          onRestoreCrashRecovery={() => {
            if (crashRecovery) {
              openProjectIntoEditor(crashRecovery.payload);
              projectRepo.dismissCrashRecoveryCheckpoint();
              setCrashRecovery(null);
            }
          }}
          onDismissCrashRecovery={() => {
            projectRepo.dismissCrashRecoveryCheckpoint();
            setCrashRecovery(null);
          }}
          onOpenSettings={() => setActiveSheet('SETTINGS')}
        />
      ) : (
        <EditorScreen
          project={project}
          playheadMs={playheadMs}
          isPlaying={isPlaying}
          totalDurationMs={totalDurationMs}
          selection={selection}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          pxPerSec={pxPerSec}
          tableViewMode={tableViewMode}
          cloud={cloud}
          onBackHome={() => {
            stopPlayback();
            setScreen('HOME');
          }}
          onTogglePlay={handleTogglePlay}
          onSeekMs={handleSeekMs}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSelectClip={(track, id) =>
            setSelection(track && id ? { track, id } : null)
          }
          onToggleMute={(track) => {
            commitTimelineUpdate((snap) => {
              const key = track.toLowerCase() as keyof typeof snap.mutes;
              if (!(key in snap.mutes)) return snap;
              return {
                ...snap,
                mutes: { ...snap.mutes, [key]: !snap.mutes[key] },
              };
            }, false);
          }}
          onChangePxPerSec={setPxPerSec}
          onToggleTableView={() => setTableViewMode((v) => !v)}
          onOpenSheet={(sheet) => setActiveSheet(sheet)}
          onSplitSelection={() => {
            if (!selection) return;
            const [nextSnap, nextSel] = splitAtPlayhead(project.timeline, selection, playheadMs);
            commitTimelineUpdate(() => nextSnap);
            setSelection(nextSel);
          }}
          onDuplicateSelection={() => {
            if (!selection) return;
            const [nextSnap, nextSel] = duplicateSelection(project.timeline, selection);
            commitTimelineUpdate(() => nextSnap);
            setSelection(nextSel);
          }}
          onDeleteSelection={() => {
            if (!selection) return;
            const nextSnap = deleteSelection(project.timeline, selection);
            commitTimelineUpdate(() => nextSnap);
            setSelection(null);
          }}
        />
      )}

      {/* Active Studio Sheets */}
      {project && activeSheet === 'MEDIA' && (
        <StudioSheetContainer
          title="Project Media & Assets"
          subtitle="Instant batch upload (up to 1,000 images), audio tracks, and SRT captions"
          onClose={() => setActiveSheet(null)}
        >
          <MediaSheet
            images={project.images}
            voiceAsset={project.voice}
            musicAsset={project.music}
            cues={project.timeline.cues}
            onImportZip={(f) => handleImportZipToNewOrCurrent(f, true)}
            onAddImages={handleAddImages}
            onAddVoice={handleAddVoice}
            onAddMusic={handleAddMusic}
            onAddSrt={handleAddSrt}
            onSelectBuiltInMusic={handleSelectBuiltInMusic}
            onRemoveVoice={() => {
              voicePcmRef.current = null;
              setProject((p) =>
                p ? { ...p, voice: null, timeline: { ...p.timeline, voiceClips: [] } } : p
              );
            }}
            onRemoveMusic={() => {
              musicPcmRef.current = null;
              setProject((p) =>
                p ? { ...p, music: null, timeline: { ...p.timeline, musicClips: [] } } : p
              );
            }}
            onRemoveSubs={() => commitTimelineUpdate((snap) => ({ ...snap, cues: [] }))}
          />
        </StudioSheetContainer>
      )}

      {project && activeSheet === 'MATCH' && (
        <StudioSheetContainer
          title="Smart Prompt & Subtitle Match"
          subtitle="Sync image filenames with numbered prompts and SRT subtitle cues"
          onClose={() => setActiveSheet(null)}
        >
          <MatchAndRenameSheet
            images={project.images}
            promptsText={project.promptsText || ''}
            onUpdatePrompts={(text) =>
              setProject((p) => (p ? { ...p, promptsText: text, updatedAt: Date.now() } : p))
            }
            onUpdateMatch={(id, prompt, cue) => {
              setProject((p) =>
                p
                  ? {
                      ...p,
                      images: p.images.map((img) =>
                        img.id === id
                          ? { ...img, prompt, cue, conf: 1.0, by: 'manual', reason: 'Manual match' }
                          : img
                      ),
                    }
                  : p
              );
            }}
            onApplyToTimeline={() => {
              setProject((p) => {
                if (!p) return p;
                const prompts = parsePrompts(p.promptsText || '');
                const matched = autoMatchImages(p.images, prompts, p.timeline.cues);
                const dur = getMasterClockDurationMs(p.voice, p.music, p.timeline);
                const nextSnap = applyGlobalStylePreservingEdits(
                  { ...p.timeline, hasManualVideoTiming: false },
                  matched,
                  dur,
                  { ...p.style, mode: p.timeline.cues.length > 0 ? 'line' : p.style.mode },
                  sfxDurationsRef.current
                );
                return { ...p, images: matched, timeline: nextSnap };
              });
              setActiveSheet(null);
            }}
            onExportRenamedZip={async () => {
              const blob = await projectRepo.exportRenamedImagesZip(
                project.images,
                project.timeline.cues
              );
              triggerBlobDownload(blob, `${project.name.replace(/\s+/g, '_')}_renamed.zip`);
            }}
          />
        </StudioSheetContainer>
      )}

      {project && activeSheet === 'TRANSITION' && selectedVideoClip && (
        <StudioSheetContainer
          title="Clip Transitions"
          subtitle="Choose enter and leave transitions for the selected slide"
          onClose={() => setActiveSheet(null)}
        >
          <TransitionSheet
            clip={selectedVideoClip}
            onUpdate={(updated) =>
              commitTimelineUpdate((snap) => ({
                ...snap,
                videoClips: snap.videoClips.map((c) => (c.id === updated.id ? updated : c)),
              }))
            }
          />
        </StudioSheetContainer>
      )}

      {project && activeSheet === 'CAMERA' && selectedVideoClip && (
        <StudioSheetContainer
          title="Camera Motion & Color Grade"
          subtitle="Ken Burns keyframes, handheld shake, zoom, and brightness/contrast"
          onClose={() => setActiveSheet(null)}
        >
          <CameraSheet
            clip={selectedVideoClip}
            defaultMotion={project.style.motion}
            onUpdate={(updated) =>
              commitTimelineUpdate((snap) => ({
                ...snap,
                videoClips: snap.videoClips.map((c) => (c.id === updated.id ? updated : c)),
              }))
            }
          />
        </StudioSheetContainer>
      )}

      {project && activeSheet === 'TIMING' && selectedTimingRange && (
        <StudioSheetContainer
          title="Precision Clip Timing"
          subtitle="Nudge clip start or end by milliseconds"
          onClose={() => setActiveSheet(null)}
        >
          <TimingSheet
            startMs={selectedTimingRange.startMs}
            endMs={selectedTimingRange.endMs}
            onNudgeStart={(d) => nudgeSelectedTiming('start', d)}
            onNudgeEnd={(d) => nudgeSelectedTiming('end', d)}
          />
        </StudioSheetContainer>
      )}

      {project && activeSheet === 'AUDIO' && (
        <StudioSheetContainer
          title="Audio Mixer & Auto-Ducking"
          subtitle="Voice normalization, background music ducking, and mix headroom"
          onClose={() => setActiveSheet(null)}
        >
          <AudioSheet
            selection={selection}
            voiceClips={project.timeline.voiceClips}
            musicClips={project.timeline.musicClips}
            sfxClips={project.timeline.sfxClips}
            mutes={project.timeline.mutes}
            ducking={project.style.ducking}
            headroomReport={headroomReport}
            onUpdateAudioClip={(track, id, updater) =>
              commitTimelineUpdate((snap) => ({
                ...snap,
                voiceClips:
                  track === 'VOICE'
                    ? snap.voiceClips.map((c) => (c.id === id ? updater(c) : c))
                    : snap.voiceClips,
                musicClips:
                  track === 'MUSIC'
                    ? snap.musicClips.map((c) => (c.id === id ? updater(c) : c))
                    : snap.musicClips,
              }))
            }
            onUpdateSfxClip={(id, updater) =>
              commitTimelineUpdate((snap) => ({
                ...snap,
                sfxClips: snap.sfxClips.map((c) => (c.id === id ? updater(c) : c)),
              }))
            }
            onUpdateDucking={(updater) =>
              handleUpdateStyle((s) => ({ ...s, ducking: updater(s.ducking) }))
            }
            onToggleMute={(track) =>
              commitTimelineUpdate((snap) => {
                const key = track.toLowerCase() as keyof typeof snap.mutes;
                return key in snap.mutes
                  ? { ...snap, mutes: { ...snap.mutes, [key]: !snap.mutes[key] } }
                  : snap;
              }, false)
            }
            onFixClipping={() => {
              commitTimelineUpdate((snap) => ({
                ...snap,
                voiceClips: snap.voiceClips.map((c) => ({
                  ...c,
                  volume: +(c.volume * headroomReport.recommendedVoiceScale).toFixed(2),
                })),
                musicClips: snap.musicClips.map((c) => ({
                  ...c,
                  volume: +(c.volume * headroomReport.recommendedMusicScale).toFixed(2),
                })),
                sfxClips: snap.sfxClips.map((c) => ({
                  ...c,
                  volume: +(c.volume * headroomReport.recommendedSfxScale).toFixed(2),
                })),
              }));
            }}
            onOpenSoundLibrary={() => setActiveSheet('SOUNDS')}
          />
        </StudioSheetContainer>
      )}

      {project && activeSheet === 'TEXT' && (
        <StudioSheetContainer
          title="Subtitles & Karaoke Style"
          subtitle="Edit timed captions, import/export SRT, and customize typography"
          onClose={() => setActiveSheet(null)}
        >
          <SubtitlesSheet
            cues={project.timeline.cues}
            playheadMs={playheadMs}
            style={project.style.subtitleStyle}
            onAddCueAtPlayhead={(text) => {
              const newCue: Cue = {
                id: nextClipId('cue'),
                startMs: playheadMs,
                endMs: playheadMs + 3000,
                text,
              };
              commitTimelineUpdate((snap) => ({
                ...snap,
                cues: [...snap.cues, newCue].sort((a, b) => a.startMs - b.startMs),
              }));
            }}
            onUpdateCue={(id, updater) =>
              commitTimelineUpdate((snap) => ({
                ...snap,
                cues: snap.cues.map((c) => (c.id === id ? updater(c) : c)),
              }))
            }
            onShiftAllCues={(deltaMs) =>
              commitTimelineUpdate((snap) => ({
                ...snap,
                cues: snap.cues.map((c) => ({
                  ...c,
                  startMs: Math.max(0, c.startMs + deltaMs),
                  endMs: Math.max(200, c.endMs + deltaMs),
                })),
              }))
            }
            onImportSrt={handleAddSrt}
            onExportSrt={() => {
              const srtText = exportSrt(project.timeline.cues);
              triggerBlobDownload(
                new Blob([srtText], { type: 'text/plain;charset=utf-8' }),
                `${project.name.replace(/\s+/g, '_')}.srt`
              );
            }}
            onUpdateSubtitleStyle={(updater) =>
              handleUpdateStyle((s) => ({ ...s, subtitleStyle: updater(s.subtitleStyle) }))
            }
          />
        </StudioSheetContainer>
      )}

      {project && activeSheet === 'SOUNDS' && (
        <StudioSheetContainer
          title="Documentary Sound Effects"
          subtitle="Audition 25 built-in SFX or upload custom audio stings"
          onClose={() => setActiveSheet(null)}
        >
          <SoundLibrarySheet
            sfxMetadata={project.sfxMetadata || {}}
            onAudition={(name) => {
              const pcm = ensureSfxPcm(name);
              playerRef.current.playOnce(pcm, 0.9);
            }}
            onInsertAtPlayhead={(name) => {
              const pcm = ensureSfxPcm(name);
              const durMs = Math.max(200, Math.round((pcm.left.length * 1000) / pcm.sampleRate));
              const clip: SfxClip = {
                id: nextClipId('sfx'),
                sfxName: name,
                startMs: playheadMs,
                endMs: playheadMs + durMs,
                volume: 0.7,
                fadeInMs: 0,
                fadeOutMs: 60,
                playbackRate: 1,
                loop: false,
                manual: true,
              };
              commitTimelineUpdate((snap) => ({
                ...snap,
                sfxClips: [...snap.sfxClips, clip].sort((a, b) => a.startMs - b.startMs),
              }));
            }}
            onUploadCustomSfx={async (file) => {
              const pcm = await decodeAudioBlob(file);
              const cleanName = file.name.replace(/\.[^.]+$/, '');
              sfxMapRef.current[cleanName] = pcm;
              sfxDurationsRef.current[cleanName] = Math.round(
                (pcm.left.length * 1000) / pcm.sampleRate
              );
              const durMs = Math.max(200, sfxDurationsRef.current[cleanName]);
              const clip: SfxClip = {
                id: nextClipId('sfx'),
                sfxName: cleanName,
                startMs: playheadMs,
                endMs: playheadMs + durMs,
                volume: 0.75,
                fadeInMs: 0,
                fadeOutMs: 60,
                playbackRate: 1,
                loop: false,
                manual: true,
              };
              commitTimelineUpdate((snap) => ({
                ...snap,
                sfxClips: [...snap.sfxClips, clip].sort((a, b) => a.startMs - b.startMs),
              }));
            }}
          />
        </StudioSheetContainer>
      )}

      {project && activeSheet === 'GRAPHICS' && (
        <StudioSheetContainer
          title="Animated Motion Graphics"
          subtitle="Insert stickman scenes, animated charts, counters, lower thirds & chapter cards"
          onClose={() => setActiveSheet(null)}
        >
          <MotionGraphicsSheet
            selection={selection}
            motionClips={project.timeline.motionClips}
            playheadMs={playheadMs}
            onInsertClip={(clip: MotionGraphicClip) => {
              commitTimelineUpdate((snap) => ({
                ...snap,
                motionClips: [...snap.motionClips, clip].sort((a, b) => a.startMs - b.startMs),
              }));
              setSelection({ track: 'GRAPHICS', id: clip.id });
            }}
            onUpdateClip={(id, updater) =>
              commitTimelineUpdate((snap) => ({
                ...snap,
                motionClips: snap.motionClips.map((c) => (c.id === id ? updater(c) : c)),
              }))
            }
          />
        </StudioSheetContainer>
      )}

      {project && activeSheet === 'STYLE' && (
        <StudioSheetContainer
          title="Project Format & Global Style"
          subtitle="Resolution, frame rate, default transitions, Ken Burns motion, and sync mode"
          onClose={() => setActiveSheet(null)}
        >
          <StyleSheet
            style={project.style}
            hasManualVideoTiming={project.timeline.hasManualVideoTiming}
            onUpdateStyle={handleUpdateStyle}
            onResetTimingToSrt={() => {
              commitTimelineUpdate((snap) =>
                applyGlobalStylePreservingEdits(
                  { ...snap, hasManualVideoTiming: false },
                  project.images,
                  totalDurationMs,
                  project.style,
                  sfxDurationsRef.current
                )
              );
            }}
          />
        </StudioSheetContainer>
      )}

      {project && activeSheet === 'EXPORT' && (
        <StudioSheetContainer
          title="Export Documentary"
          subtitle="Render high-speed MP4 on Railway cloud workers or export locally in browser"
          onClose={() => setActiveSheet(null)}
        >
          <ExportSheet
            style={project.style}
            totalDurationMs={totalDurationMs}
            cloud={cloud}
            localExport={localExport}
            projectName={project.name}
            onStartCloudRender={handleStartCloudRender}
            onRetryCloudJob={handleRetryCloudJob}
            onDownloadCloudMp4={handleDownloadCloudMp4}
            onStartLocalExport={handleStartLocalExport}
            onCancelLocalExport={() => {
              localExportCancelledRef.current = true;
            }}
            onDownloadBlob={(url, filename) => triggerBlobDownload(url, filename)}
          />
        </StudioSheetContainer>
      )}

      {project && (
        <ProjectsSheet
          isOpen={activeSheet === 'PROJECTS'}
          onClose={() => setActiveSheet(null)}
          currentProject={project}
          onRenameProject={(name) => {
            setProject((p) => (p ? { ...p, name, updatedAt: Date.now() } : p));
          }}
          onSaveProject={() => {
            projectRepo.saveProject(project);
            setSavedProjects(projectRepo.getProjects());
          }}
          onLoadProject={openProjectIntoEditor}
          onNewBlankProject={() => handleCreateBlankProject('New Documentary', '1920x1080')}
          onExportProjectZip={async () => {
            const blob = await projectRepo.exportProjectArchive(project);
            triggerBlobDownload(
              blob,
              `${project.name.replace(/[^a-z0-9-_]+/gi, '_')}.avmproj.zip`
            );
          }}
          onImportProjectZip={(f) => handleImportZipToNewOrCurrent(f, false)}
        />
      )}

      <SettingsSheet
        isOpen={activeSheet === 'SETTINGS'}
        onClose={() => setActiveSheet(null)}
        cloud={cloud}
        onUpdateServerConfig={(url, token) =>
          setCloud((prev) => ({ ...prev, serverUrl: url, authToken: token }))
        }
        onTestHealth={handleTestHealth}
        onRefreshJobs={refreshCloudJobs}
        onDownloadCloudMp4={handleDownloadCloudMp4}
        onRetryCloudJob={handleRetryCloudJob}
        onDeleteCloudJob={handleDeleteCloudJob}
      />
    </>
  );
}

export default App;
