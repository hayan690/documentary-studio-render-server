import JSZip from 'jszip';
import {
  BackupEntity,
  Cue,
  ImageAsset,
  ImportReportData,
  PersistedProjectPayload,
  AudioAsset,
} from '../types/studio';
import { naturalCompare, parseSrt, computeRenamedFilename, escapeCsvCell } from '../engine/srtParser';
import { computePeaks, decodeAudioBlob, synthesizeBuiltInMusic } from '../engine/audioSynth';
import { nextClipId } from '../engine/timelineActions';
import { mediaBlobStore } from './mediaBlobStore';

const STORAGE_KEY_PROJECTS = 'docstudio_projects_v1';
const STORAGE_KEY_BACKUPS = 'docstudio_backups_v1';
const STORAGE_KEY_ACTIVE_ID = 'docstudio_active_project_id';
const STORAGE_KEY_RECOVERY = 'docstudio_crash_recovery_checkpoint';

export interface ImportedZipMedia {
  images: ImageAsset[];
  cues: Cue[];
  promptsText: string;
  audioFiles: AudioAsset[];
  selectedVoiceIdx: number;
  selectedMusicIdx: number;
  notes: string[];
  report: ImportReportData;
}

export class ProjectRepository {
  getProjects(): PersistedProjectPayload[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_PROJECTS);
      if (!raw) return [];
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  saveProjectsList(projects: PersistedProjectPayload[]): void {
    try {
      localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(projects));
    } catch {
      // Ignored
    }
  }

  getProject(id: string): PersistedProjectPayload | null {
    const list = this.getProjects();
    return list.find((p) => p.id === id) || null;
  }

  private sanitizeForLocalStorage(project: PersistedProjectPayload): PersistedProjectPayload {
    return {
      ...project,
      images: project.images.map((img) => ({
        ...img,
        dataUrl: undefined,
        objectUrl: undefined,
        file: undefined,
      })),
      voice: project.voice
        ? {
            ...project.voice,
            dataUrl: undefined,
            file: undefined,
            audioBuffer: undefined,
            peaks: project.voice.peaks?.slice(0, 160) || [],
          }
        : null,
      music: project.music
        ? {
            ...project.music,
            dataUrl: undefined,
            file: undefined,
            audioBuffer: undefined,
            peaks: project.music.peaks?.slice(0, 160) || [],
          }
        : null,
    };
  }

  saveProject(project: PersistedProjectPayload): void {
    const list = this.getProjects();
    const idx = list.findIndex((p) => p.id === project.id);
    const updated = this.sanitizeForLocalStorage({ ...project, updatedAt: Date.now() });

    if (idx >= 0) {
      list[idx] = updated;
    } else {
      list.unshift(updated);
    }
    this.saveProjectsList(list);
    this.setActiveProjectId(project.id);
  }

  deleteProject(id: string): void {
    const list = this.getProjects().filter((p) => p.id !== id);
    this.saveProjectsList(list);
    this.deleteBackupsForProject(id);
    if (this.getActiveProjectId() === id) {
      localStorage.removeItem(STORAGE_KEY_ACTIVE_ID);
    }
  }

  getActiveProjectId(): string | null {
    return localStorage.getItem(STORAGE_KEY_ACTIVE_ID);
  }

  setActiveProjectId(id: string): void {
    localStorage.setItem(STORAGE_KEY_ACTIVE_ID, id);
  }

  // Crash Recovery Checkpoint
  saveCrashRecoveryCheckpoint(payload: PersistedProjectPayload): void {
    try {
      const sanitized = this.sanitizeForLocalStorage(payload);
      const entity: BackupEntity = {
        id: `recovery_${payload.id}`,
        projectId: payload.id,
        label: `Unsaved checkpoint (${payload.name})`,
        reason: 'crash-recovery',
        payload: sanitized,
        clipCount: payload.timeline.videoClips.length,
        createdAt: Date.now(),
      };
      sessionStorage.setItem(STORAGE_KEY_RECOVERY, JSON.stringify(entity));
    } catch {
      // Ignore storage quota
    }
  }

  getCrashRecoveryCheckpoint(): BackupEntity | null {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY_RECOVERY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  dismissCrashRecoveryCheckpoint(): void {
    sessionStorage.removeItem(STORAGE_KEY_RECOVERY);
  }

  // Backups
  getBackups(projectId: string): BackupEntity[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BACKUPS);
      if (!raw) return [];
      const all: BackupEntity[] = JSON.parse(raw);
      return all.filter((b) => b.projectId === projectId).sort((a, b) => b.createdAt - a.createdAt);
    } catch {
      return [];
    }
  }

  saveBackup(
    projectId: string,
    label: string,
    reason: 'auto' | 'manual' | 'crash-recovery',
    payload: PersistedProjectPayload
  ): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BACKUPS);
      const all: BackupEntity[] = raw ? JSON.parse(raw) : [];
      const id = `bak_${Date.now()}_${Math.floor(Math.random() * 900 + 100)}`;
      const backup: BackupEntity = {
        id,
        projectId,
        label,
        reason,
        payload: this.sanitizeForLocalStorage(payload),
        clipCount: payload.timeline.videoClips.length,
        createdAt: Date.now(),
      };
      all.unshift(backup);
      // Keep up to 15 backups per project
      const filtered = all
        .filter((b) => b.projectId === projectId)
        .slice(0, 15)
        .concat(all.filter((b) => b.projectId !== projectId));
      localStorage.setItem(STORAGE_KEY_BACKUPS, JSON.stringify(filtered));
    } catch {
      // Storage quota
    }
  }

  deleteBackupsForProject(projectId: string): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BACKUPS);
      if (!raw) return;
      const all: BackupEntity[] = JSON.parse(raw);
      const remaining = all.filter((b) => b.projectId !== projectId);
      localStorage.setItem(STORAGE_KEY_BACKUPS, JSON.stringify(remaining));
    } catch {
      // Ignored
    }
  }

  // Import ZIP media bundle (fast objectUrl + IndexedDB for 1,000+ images)
  async importMediaBundleZip(_projectId: string, file: File): Promise<ImportedZipMedia> {
    const zip = await JSZip.loadAsync(file);
    const rawImages: { name: string; blob: Blob }[] = [];
    const srts: { name: string; text: string }[] = [];
    const texts: { name: string; text: string }[] = [];
    const rawAudios: { name: string; blob: Blob }[] = [];
    const notes: string[] = [];

    const entries = Object.keys(zip.files);
    for (const name of entries) {
      const entry = zip.files[name];
      if (entry.dir || name.startsWith('__MACOSX') || name.split('/').pop()?.startsWith('.')) {
        continue;
      }
      const baseName = name.split('/').pop() || name;
      const ext = baseName.includes('.') ? baseName.slice(baseName.lastIndexOf('.') + 1).toLowerCase() : '';

      switch (ext) {
        case 'png':
        case 'jpg':
        case 'jpeg':
        case 'webp':
        case 'bmp': {
          const blob = await entry.async('blob');
          rawImages.push({ name: baseName, blob });
          break;
        }
        case 'mp3':
        case 'wav':
        case 'm4a':
        case 'aac':
        case 'ogg':
        case 'flac': {
          const blob = await entry.async('blob');
          rawAudios.push({ name: baseName, blob });
          break;
        }
        case 'srt':
        case 'vtt': {
          const txt = await entry.async('text');
          srts.push({ name: baseName, text: txt });
          break;
        }
        case 'txt':
        case 'md': {
          const txt = await entry.async('text');
          texts.push({ name: baseName, text: txt });
          break;
        }
        default:
          notes.push(`${baseName}: skipped unsupported .${ext} file`);
          break;
      }
    }

    rawImages.sort((a, b) => naturalCompare(a.name, b.name));
    const batchBlobs: Array<{ key: string; blob: Blob }> = [];
    const images: ImageAsset[] = rawImages.map((item) => {
      const id = nextClipId('img');
      const objectUrl = mediaBlobStore.registerBlobInstant(id, item.blob, false);
      batchBlobs.push({ key: id, blob: item.blob });
      return {
        id,
        name: item.name,
        objectUrl,
        width: 1920,
        height: 1080,
      };
    });
    if (batchBlobs.length > 0) {
      mediaBlobStore.registerBlobsBatch(batchBlobs);
    }

    const audioAssets: AudioAsset[] = await Promise.all(
      rawAudios.map(async (item) => {
        const id = nextClipId('aud');
        mediaBlobStore.registerBlobInstant(id, item.blob, true);
        try {
          const pcm = await decodeAudioBlob(item.blob);
          const peaks = computePeaks(pcm, 160);
          const durMs = Math.round((pcm.left.length * 1000) / pcm.sampleRate);
          return {
            id,
            name: item.name,
            durationMs: durMs,
            sampleRate: pcm.sampleRate,
            peaks,
          };
        } catch {
          return {
            id,
            name: item.name,
            durationMs: 5000,
            sampleRate: 44100,
            peaks: new Array(160).fill(0.3),
          };
        }
      })
    );

    // Heuristic voice vs music detection
    let voiceIdx = audioAssets.findIndex(
      (a) =>
        a.name.toLowerCase().includes('voice') ||
        a.name.toLowerCase().includes('narr') ||
        a.name.toLowerCase().includes('vo')
    );
    let musicIdx = audioAssets.findIndex(
      (a) =>
        a.name.toLowerCase().includes('music') ||
        a.name.toLowerCase().includes('bgm') ||
        a.name.toLowerCase().includes('bg') ||
        a.name.toLowerCase().includes('track')
    );

    if (voiceIdx < 0 && audioAssets.length > 0) {
      voiceIdx = musicIdx === 0 && audioAssets.length > 1 ? 1 : musicIdx !== 0 ? 0 : -1;
    }
    if (musicIdx < 0 && audioAssets.length > 1) {
      musicIdx = audioAssets.findIndex((_, idx) => idx !== voiceIdx);
    }

    const cues = srts.length > 0 ? parseSrt(srts[0].text) : [];
    const prompts = texts.length > 0 ? texts[0].text : '';

    const report: ImportReportData = {
      picsCount: images.length,
      audNames: audioAssets.map((a) => a.name),
      srtNames: srts.map((s) => s.name),
      textNames: texts.map((t) => t.name),
      selectedAudioIdx: voiceIdx,
      selectedMusicIdx: musicIdx,
      selectedSrtIdx: srts.length > 0 ? 0 : -1,
      selectedTextIdx: texts.length > 0 ? 0 : -1,
      notes,
    };

    return {
      images,
      cues,
      promptsText: prompts,
      audioFiles: audioAssets,
      selectedVoiceIdx: voiceIdx,
      selectedMusicIdx: musicIdx,
      notes,
      report,
    };
  }

  // Create built-in music asset
  createBuiltInMusicAsset(musicId: string, label: string): AudioAsset {
    const pcm = synthesizeBuiltInMusic(musicId, 16);
    const peaks = computePeaks(pcm, 160);
    return {
      id: nextClipId('mus_builtin'),
      name: `${label} (Built-in)`,
      durationMs: 16000,
      sampleRate: pcm.sampleRate,
      builtInMusicId: musicId,
      peaks,
    };
  }

  // Export full project archive (.avmproj.zip)
  async exportProjectArchive(payload: PersistedProjectPayload): Promise<Blob> {
    const zip = new JSZip();
    const manifest = this.sanitizeForLocalStorage(payload);
    zip.file('project.json', JSON.stringify(manifest, null, 2));

    // Images
    for (let i = 0; i < payload.images.length; i++) {
      const img = payload.images[i];
      const blob = await mediaBlobStore.getBlob(img.id);
      if (blob) {
        zip.file(`media/images/${String(i + 1).padStart(4, '0')}_${img.name}`, blob);
      } else if (img.dataUrl) {
        const base64Data = img.dataUrl.split(',')[1];
        if (base64Data) {
          zip.file(`media/images/${String(i + 1).padStart(4, '0')}_${img.name}`, base64Data, {
            base64: true,
          });
        }
      }
    }

    // Voice & music
    if (payload.voice) {
      const vBlob = await mediaBlobStore.getBlob(payload.voice.id);
      if (vBlob) {
        zip.file(`media/voice/${payload.voice.name}`, vBlob);
      } else if (payload.voice.dataUrl) {
        const b64 = payload.voice.dataUrl.split(',')[1];
        if (b64) zip.file(`media/voice/${payload.voice.name}`, b64, { base64: true });
      }
    }
    if (payload.music) {
      const mBlob = await mediaBlobStore.getBlob(payload.music.id);
      if (mBlob) {
        zip.file(`media/music/${payload.music.name}`, mBlob);
      } else if (payload.music.dataUrl) {
        const b64 = payload.music.dataUrl.split(',')[1];
        if (b64) zip.file(`media/music/${payload.music.name}`, b64, { base64: true });
      }
    }

    return await zip.generateAsync({ type: 'blob' });
  }

  // Import full project archive (.avmproj.zip)
  async importProjectArchive(file: File): Promise<PersistedProjectPayload> {
    const zip = await JSZip.loadAsync(file);
    const projFile = zip.file('project.json');
    if (!projFile) {
      throw new Error('Not a valid project archive (missing project.json).');
    }
    const manifestText = await projFile.async('text');
    const decoded: PersistedProjectPayload = JSON.parse(manifestText);
    const newId = `proj_${Date.now()}`;

    const batchBlobs: Array<{ key: string; blob: Blob }> = [];
    const hydratedImages: ImageAsset[] = await Promise.all(
      decoded.images.map(async (img, idx) => {
        const path = `media/images/${String(idx + 1).padStart(4, '0')}_${img.name}`;
        const f = zip.file(path);
        if (f) {
          const blob = await f.async('blob');
          const objectUrl = mediaBlobStore.registerBlobInstant(img.id, blob, false);
          batchBlobs.push({ key: img.id, blob });
          return { ...img, objectUrl };
        }
        return img;
      })
    );
    if (batchBlobs.length > 0) {
      mediaBlobStore.registerBlobsBatch(batchBlobs);
    }

    let hydratedVoice = decoded.voice;
    if (decoded.voice) {
      const vf = zip.file(`media/voice/${decoded.voice.name}`);
      if (vf) {
        const blob = await vf.async('blob');
        mediaBlobStore.registerBlobInstant(decoded.voice.id, blob, true);
        hydratedVoice = { ...decoded.voice };
      }
    }

    let hydratedMusic = decoded.music;
    if (decoded.music) {
      const mf = zip.file(`media/music/${decoded.music.name}`);
      if (mf) {
        const blob = await mf.async('blob');
        mediaBlobStore.registerBlobInstant(decoded.music.id, blob, true);
        hydratedMusic = { ...decoded.music };
      }
    }

    return {
      ...decoded,
      id: newId,
      sample: false,
      images: hydratedImages,
      voice: hydratedVoice,
      music: hydratedMusic,
    };
  }

  // Export renamed images ZIP with match-report.csv
  async exportRenamedImagesZip(images: ImageAsset[], cues: Cue[]): Promise<Blob> {
    const zip = new JSZip();
    let csv = 'order,original_name,renamed_name,prompt_number,cue_number,confidence,reason\n';

    for (let idx = 0; idx < images.length; idx++) {
      const img = images[idx];
      const renamed = computeRenamedFilename(img, idx, cues);
      csv += [
        idx + 1,
        escapeCsvCell(img.name),
        escapeCsvCell(renamed),
        img.prompt ?? '',
        img.cue ?? '',
        img.conf !== null && img.conf !== undefined ? img.conf.toFixed(2) : '',
        escapeCsvCell(img.reason || ''),
      ].join(',') + '\n';

      const blob = await mediaBlobStore.getBlob(img.id);
      if (blob) {
        zip.file(renamed, blob);
      } else if (img.dataUrl) {
        const b64 = img.dataUrl.split(',')[1];
        if (b64) zip.file(renamed, b64, { base64: true });
      }
    }

    zip.file('match-report.csv', csv);
    return await zip.generateAsync({ type: 'blob' });
  }
}

export const projectRepo = new ProjectRepository();

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

