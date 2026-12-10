import type {
  AudioAsset,
  ImageAsset,
  ProjectStyle,
  SfxMetadata,
  TimelineSnapshot,
} from '../types/studio';
import { createAudioAsset, decodeAudioBlob } from './audio';
import { loadImageAsset } from './renderer';
import { makeZip, unzipFile } from './zip';

const DB_NAME = 'ai-doc-studio-db';
const DB_VERSION = 2;

export interface SerializedImageMeta {
  id: string;
  name: string;
  file: Blob;
  prompt: number | null;
  cue: number | null;
  conf: number | null;
  reason: string;
  by: ImageAsset['by'];
}

export interface SerializedAudioMeta {
  id: string;
  name: string;
  file: Blob;
}

export interface SerializedSfxMeta {
  name: string;
  file: Blob;
  meta?: SfxMetadata;
}

export interface CachedSfxRecord {
  cacheKey: string;
  name: string;
  blob: Blob;
  meta: SfxMetadata;
  cachedAt: number;
}

export interface SavedProjectPayload {
  id: string;
  name: string;
  sample: boolean;
  promptsText: string;
  style: ProjectStyle;
  timeline: TimelineSnapshot;
  images: SerializedImageMeta[];
  voice: SerializedAudioMeta | null;
  music: SerializedAudioMeta | null;
  customSfx: SerializedSfxMeta[];
}

export interface SavedProjectRecord extends SavedProjectPayload {
  createdAt: number;
  updatedAt: number;
}

export interface BackupRecord {
  id: string;
  projectId: string;
  createdAt: number;
  label: string;
  reason: 'auto' | 'manual' | 'crash-recovery';
  payload: SavedProjectPayload;
}

export interface SessionMeta {
  key: 'session';
  activeProjectId: string;
  dirty: boolean;
  lastHeartbeatAt: number;
  lastPlayheadMs?: number;
  lastMobileTab?: string;
  mobileViewMode?: boolean;
}

function openStudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('backups')) {
        const store = db.createObjectStore('backups', { keyPath: 'id' });
        store.createIndex('projectId', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('sfxCache')) {
        db.createObjectStore('sfxCache', { keyPath: 'cacheKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open IndexedDB.'));
  });
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB operation failed.'));
  });
}

export async function saveProjectToDb(
  payload: SavedProjectPayload,
  createdAtOverride?: number
): Promise<SavedProjectRecord> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction('projects', 'readwrite');
    const store = tx.objectStore('projects');
    const existing = (await txPromise(store.get(payload.id))) as SavedProjectRecord | undefined;
    const now = Date.now();
    const record: SavedProjectRecord = {
      ...payload,
      createdAt: existing?.createdAt || createdAtOverride || now,
      updatedAt: now,
    };
    await txPromise(store.put(record));
    return record;
  } finally {
    db.close();
  }
}

export async function listProjectsFromDb(): Promise<SavedProjectRecord[]> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction('projects', 'readonly');
    const all = (await txPromise(tx.objectStore('projects').getAll())) as SavedProjectRecord[];
    return (all || []).sort((a, b) => b.updatedAt - a.updatedAt);
  } finally {
    db.close();
  }
}

export async function getProjectFromDb(projectId: string): Promise<SavedProjectRecord | null> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction('projects', 'readonly');
    const rec = (await txPromise(tx.objectStore('projects').get(projectId))) as
      | SavedProjectRecord
      | undefined;
    return rec || null;
  } finally {
    db.close();
  }
}

export async function deleteProjectFromDb(projectId: string): Promise<void> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction(['projects', 'backups'], 'readwrite');
    tx.objectStore('projects').delete(projectId);
    const idx = tx.objectStore('backups').index('projectId');
    const keys = (await txPromise(idx.getAllKeys(projectId))) as IDBValidKey[];
    for (const k of keys || []) {
      tx.objectStore('backups').delete(k);
    }
  } finally {
    db.close();
  }
}

export async function saveBackupToDb(params: {
  projectId: string;
  label: string;
  reason: 'auto' | 'manual' | 'crash-recovery';
  payload: SavedProjectPayload;
  maxAutoKeep?: number;
}): Promise<BackupRecord> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction('backups', 'readwrite');
    const store = tx.objectStore('backups');
    const record: BackupRecord = {
      id:
        params.reason === 'crash-recovery'
          ? `recovery_${params.projectId}`
          : `bak_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      projectId: params.projectId,
      createdAt: Date.now(),
      label: params.label,
      reason: params.reason,
      payload: params.payload,
    };
    await txPromise(store.put(record));

    if (params.reason === 'auto') {
      const all = (await txPromise(
        store.index('projectId').getAll(params.projectId)
      )) as BackupRecord[];
      const autoBaks = (all || [])
        .filter((b) => b.reason === 'auto')
        .sort((a, b) => b.createdAt - a.createdAt);
      const keep = params.maxAutoKeep ?? 15;
      for (const old of autoBaks.slice(keep)) {
        store.delete(old.id);
      }
    }
    return record;
  } finally {
    db.close();
  }
}

export async function listBackupsForProject(projectId: string): Promise<BackupRecord[]> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction('backups', 'readonly');
    const list = (await txPromise(
      tx.objectStore('backups').index('projectId').getAll(projectId)
    )) as BackupRecord[];
    return (list || []).sort((a, b) => b.createdAt - a.createdAt);
  } finally {
    db.close();
  }
}

export async function getSessionMeta(): Promise<SessionMeta | null> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction('meta', 'readonly');
    const rec = (await txPromise(tx.objectStore('meta').get('session'))) as
      | SessionMeta
      | undefined;
    return rec || null;
  } finally {
    db.close();
  }
}

export async function setSessionMeta(meta: Omit<SessionMeta, 'key'>): Promise<void> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction('meta', 'readwrite');
    await txPromise(tx.objectStore('meta').put({ key: 'session', ...meta }));
  } finally {
    db.close();
  }
}

export async function getCachedSfxFromDb(cacheKey: string): Promise<CachedSfxRecord | null> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction('sfxCache', 'readonly');
    const rec = (await txPromise(tx.objectStore('sfxCache').get(cacheKey))) as
      | CachedSfxRecord
      | undefined;
    return rec || null;
  } finally {
    db.close();
  }
}

export async function saveCachedSfxToDb(record: CachedSfxRecord): Promise<void> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction('sfxCache', 'readwrite');
    await txPromise(tx.objectStore('sfxCache').put(record));
  } finally {
    db.close();
  }
}

export async function hydrateProjectPayload(payload: SavedProjectPayload): Promise<{
  images: ImageAsset[];
  voiceAsset: AudioAsset | null;
  musicAsset: AudioAsset | null;
  customSfx: Record<string, { file: Blob; buf: AudioBuffer; meta?: SfxMetadata }>;
}> {
  const images: ImageAsset[] = [];
  for (const item of payload.images) {
    const loaded = await loadImageAsset(item.file, item.name, item.id);
    loaded.prompt = item.prompt;
    loaded.cue = item.cue;
    loaded.conf = item.conf;
    loaded.reason = item.reason;
    loaded.by = item.by;
    images.push(loaded);
  }

  const voiceAsset = payload.voice
    ? await createAudioAsset(payload.voice.file, payload.voice.name, payload.voice.id)
    : null;
  const musicAsset = payload.music
    ? await createAudioAsset(payload.music.file, payload.music.name, payload.music.id)
    : null;

  const customSfx: Record<string, { file: Blob; buf: AudioBuffer; meta?: SfxMetadata }> = {};
  for (const s of payload.customSfx || []) {
    try {
      const buf = await decodeAudioBlob(s.file);
      customSfx[s.name] = { file: s.file, buf, meta: s.meta };
    } catch {
      // skip unreadable custom sfx
    }
  }

  return { images, voiceAsset, musicAsset, customSfx };
}

interface ArchiveManifest {
  format: 'avm-project-v1';
  id: string;
  name: string;
  promptsText: string;
  style: ProjectStyle;
  timeline: TimelineSnapshot;
  images: Array<{
    id: string;
    name: string;
    archivePath: string;
    prompt: number | null;
    cue: number | null;
    conf: number | null;
    reason: string;
    by: ImageAsset['by'];
  }>;
  voice: { id: string; name: string; archivePath: string } | null;
  music: { id: string; name: string; archivePath: string } | null;
  customSfx: Array<{ name: string; archivePath: string; meta?: SfxMetadata }>;
}

export async function exportProjectArchive(payload: SavedProjectPayload): Promise<Blob> {
  const entries: Array<{ name: string; blob: Blob }> = [];
  const manifest: ArchiveManifest = {
    format: 'avm-project-v1',
    id: payload.id,
    name: payload.name,
    promptsText: payload.promptsText,
    style: payload.style,
    timeline: payload.timeline,
    images: [],
    voice: null,
    music: null,
    customSfx: [],
  };

  payload.images.forEach((img, idx) => {
    const safeName = img.name.replace(/[^\w.\-]/g, '_');
    const archivePath = `media/images/${String(idx + 1).padStart(4, '0')}_${safeName}`;
    manifest.images.push({
      id: img.id,
      name: img.name,
      archivePath,
      prompt: img.prompt,
      cue: img.cue,
      conf: img.conf,
      reason: img.reason,
      by: img.by,
    });
    entries.push({ name: archivePath, blob: img.file });
  });

  if (payload.voice) {
    const archivePath = `media/voice/${payload.voice.name.replace(/[^\w.\-]/g, '_')}`;
    manifest.voice = { id: payload.voice.id, name: payload.voice.name, archivePath };
    entries.push({ name: archivePath, blob: payload.voice.file });
  }

  if (payload.music) {
    const archivePath = `media/music/${payload.music.name.replace(/[^\w.\-]/g, '_')}`;
    manifest.music = { id: payload.music.id, name: payload.music.name, archivePath };
    entries.push({ name: archivePath, blob: payload.music.file });
  }

  payload.customSfx.forEach((s, idx) => {
    const archivePath = `media/sfx/${idx}_${s.name.replace(/[^\w.\-]/g, '_')}`;
    manifest.customSfx.push({ name: s.name, archivePath, meta: s.meta });
    entries.push({ name: archivePath, blob: s.file });
  });

  entries.unshift({
    name: 'project.json',
    blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }),
  });

  return makeZip(entries);
}

export async function importProjectArchive(file: File): Promise<SavedProjectPayload> {
  const { files } = await unzipFile(file);
  const byPath = new Map(files.map((f) => [f.name, f.blob]));
  const manifestBlob = byPath.get('project.json');
  if (!manifestBlob) {
    throw new Error('This file is not a valid project archive (project.json missing).');
  }
  const manifest = JSON.parse(await manifestBlob.text()) as ArchiveManifest;
  if (manifest.format !== 'avm-project-v1') {
    throw new Error('Unsupported project archive format.');
  }

  const images: SerializedImageMeta[] = [];
  for (const item of manifest.images || []) {
    const blob = byPath.get(item.archivePath);
    if (!blob) continue;
    images.push({
      id: item.id,
      name: item.name,
      file: blob,
      prompt: item.prompt,
      cue: item.cue,
      conf: item.conf,
      reason: item.reason,
      by: item.by,
    });
  }

  const voiceBlob = manifest.voice ? byPath.get(manifest.voice.archivePath) : undefined;
  const musicBlob = manifest.music ? byPath.get(manifest.music.archivePath) : undefined;

  const customSfx: SerializedSfxMeta[] = [];
  for (const s of manifest.customSfx || []) {
    const blob = byPath.get(s.archivePath);
    if (blob) customSfx.push({ name: s.name, file: blob, meta: s.meta });
  }

  return {
    id: manifest.id || `proj_${Date.now()}`,
    name: manifest.name || 'Imported Project',
    sample: false,
    promptsText: manifest.promptsText || '',
    style: manifest.style,
    timeline: manifest.timeline,
    images,
    voice: manifest.voice && voiceBlob ? { id: manifest.voice.id, name: manifest.voice.name, file: voiceBlob } : null,
    music: manifest.music && musicBlob ? { id: manifest.music.id, name: manifest.music.name, file: musicBlob } : null,
    customSfx,
  };
}
