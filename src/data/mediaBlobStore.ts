import { ImageAsset, VideoClip } from '../types/studio';

const DB_NAME = 'docstudio_media_blobs_v1';
const STORE_NAME = 'blobs';
const MAX_CACHED_IMAGE_ELEMENTS = 24;

class MediaBlobStore {
  private memoryBlobs = new Map<string, Blob>();
  private objectUrls = new Map<string, string>();
  private lruImageElements = new Map<string, HTMLImageElement>();
  private loadingIds = new Set<string>();
  private dbPromise: Promise<IDBDatabase> | null = null;

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (err) {
        reject(err);
      }
    });
    return this.dbPromise;
  }

  registerBlobInstant(key: string, blob: Blob, persistToIdb = true): string {
    const existingUrl = this.objectUrls.get(key);
    if (existingUrl) {
      return existingUrl;
    }
    this.memoryBlobs.set(key, blob);
    const url = URL.createObjectURL(blob);
    this.objectUrls.set(key, url);

    if (persistToIdb) {
      this.putInIdbAsync(key, blob);
    }
    return url;
  }

  registerBlobsBatch(entries: Array<{ key: string; blob: Blob }>): void {
    for (const { key, blob } of entries) {
      if (!this.objectUrls.has(key)) {
        this.memoryBlobs.set(key, blob);
        this.objectUrls.set(key, URL.createObjectURL(blob));
      }
    }
    // Persist asynchronously in small chunks so main thread stays 100% responsive
    let idx = 0;
    const chunkSize = 25;
    const pump = () => {
      const slice = entries.slice(idx, idx + chunkSize);
      if (slice.length === 0) return;
      idx += chunkSize;
      this.putBatchInIdb(slice).finally(() => {
        if (idx < entries.length) {
          setTimeout(pump, 16);
        }
      });
    };
    setTimeout(pump, 20);
  }

  private async putInIdbAsync(key: string, blob: Blob): Promise<void> {
    try {
      const db = await this.openDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(blob, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Ignore IDB errors in restricted contexts
    }
  }

  private async putBatchInIdb(entries: Array<{ key: string; blob: Blob }>): Promise<void> {
    try {
      const db = await this.openDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const { key, blob } of entries) {
          store.put(blob, key);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Ignore
    }
  }

  async getBlob(key: string): Promise<Blob | null> {
    const mem = this.memoryBlobs.get(key);
    if (mem) return mem;

    try {
      const db = await this.openDb();
      return await new Promise<Blob | null>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => {
          const blob = req.result instanceof Blob ? req.result : null;
          if (blob) {
            this.memoryBlobs.set(key, blob);
            if (!this.objectUrls.has(key)) {
              this.objectUrls.set(key, URL.createObjectURL(blob));
            }
          }
          resolve(blob);
        };
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  getObjectUrlSync(key: string): string | null {
    return this.objectUrls.get(key) || null;
  }

  async hydrateImageUrls(images: ImageAsset[]): Promise<ImageAsset[]> {
    const missing = images.filter(
      (img) => !img.objectUrl && !img.dataUrl && img.sampleIndex === undefined
    );
    if (missing.length === 0) return images;

    await Promise.all(missing.map((img) => this.getBlob(img.id)));
    return images.map((img) => {
      if (img.objectUrl || img.dataUrl) return img;
      const url = this.objectUrls.get(img.id);
      return url ? { ...img, objectUrl: url } : img;
    });
  }

  /**
   * LRU cached HTMLImageElement loader for canvas rendering.
   * Caps RAM usage to MAX_CACHED_IMAGE_ELEMENTS even when 1,000+ images are loaded.
   */
  getCachedImageElement(
    img: ImageAsset,
    onLoaded?: () => void
  ): HTMLImageElement | null {
    const src = this.objectUrls.get(img.id) || img.objectUrl || img.dataUrl;
    if (!src) {
      // Try async hydration from IndexedDB if not in RAM yet
      if (img.sampleIndex === undefined && !this.loadingIds.has(img.id)) {
        this.loadingIds.add(img.id);
        this.getBlob(img.id)
          .then((blob) => {
            this.loadingIds.delete(img.id);
            if (blob && onLoaded) onLoaded();
          })
          .catch(() => {
            this.loadingIds.delete(img.id);
          });
      }
      return null;
    }

    const existing = this.lruImageElements.get(img.id);
    if (existing) {
      // Refresh LRU position
      this.lruImageElements.delete(img.id);
      this.lruImageElements.set(img.id, existing);
      return existing.complete && existing.naturalWidth > 0 ? existing : null;
    }

    if (this.loadingIds.has(img.id)) return null;
    this.loadingIds.add(img.id);

    const el = new Image();
    el.decoding = 'async';
    el.onload = () => {
      this.loadingIds.delete(img.id);
      this.evictIfNeeded();
      this.lruImageElements.set(img.id, el);
      onLoaded?.();
    };
    el.onerror = () => {
      this.loadingIds.delete(img.id);
    };
    el.src = src;
    return null;
  }

  preloadAhead(
    clips: VideoClip[],
    imagesById: Map<string, ImageAsset>,
    activeIdx: number,
    lookahead = 3
  ): void {
    if (activeIdx < 0) return;
    const end = Math.min(clips.length, activeIdx + 1 + lookahead);
    for (let i = activeIdx + 1; i < end; i++) {
      const img = imagesById.get(clips[i].imgId);
      if (img) {
        this.getCachedImageElement(img);
      }
    }
  }

  private evictIfNeeded(): void {
    while (this.lruImageElements.size >= MAX_CACHED_IMAGE_ELEMENTS) {
      const oldestKey = this.lruImageElements.keys().next().value;
      if (!oldestKey) break;
      this.lruImageElements.delete(oldestKey);
    }
  }
}

export const mediaBlobStore = new MediaBlobStore();
