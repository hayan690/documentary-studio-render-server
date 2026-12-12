import {
  CloudJobSummary,
  ProjectStyle,
  TimelineSnapshot,
  ImageAsset,
  AudioAsset,
} from '../types/studio';
import { computeFrameCount } from '../engine/srtParser';
import { drawCanvasFrame, drawSampleSlideCard } from '../engine/frameRenderer';
import { getAudioContext, mixMasterPcm, PcmBuffer, synthesizeBuiltInMusic } from '../engine/audioSynth';
import { mediaBlobStore } from './mediaBlobStore';

export class CloudRenderClient {
  private serverUrlKey = 'docstudio_cloud_server_url';
  private authTokenKey = 'docstudio_cloud_auth_token';

  getSavedServerUrl(): string {
    return (
      localStorage.getItem(this.serverUrlKey) ||
      'https://documentary-studio-render-server-production.up.railway.app'
    );
  }

  saveServerUrl(url: string): void {
    localStorage.setItem(this.serverUrlKey, url.trim().replace(/\/+$/, ''));
  }

  getSavedToken(): string {
    return localStorage.getItem(this.authTokenKey) || '';
  }

  saveToken(token: string): void {
    localStorage.setItem(this.authTokenKey, token.trim());
  }

  updateConfig(url: string, token: string): void {
    this.saveServerUrl(url);
    this.saveToken(token);
  }

  private cleanUrl(url?: string): string {
    const trimmed = (url || '').trim().replace(/\/+$/, '');
    return trimmed || 'https://documentary-studio-render-server-production.up.railway.app';
  }

  private getHeaders(token: string, json = true): Record<string, string> {
    const headers: Record<string, string> = {};
    if (json) {
      headers['Content-Type'] = 'application/json';
    }
    if (token && token.trim().length > 0) {
      headers['X-Token'] = token.trim();
      headers['Authorization'] = `Bearer ${token.trim()}`;
    }
    return headers;
  }

  async ensureSession(baseUrl?: string, token?: string): Promise<void> {
    const clean = this.cleanUrl(baseUrl || this.getSavedServerUrl());
    const effectiveToken = token !== undefined ? token : this.getSavedToken();
    try {
      const resp = await fetch(`${clean}/api/session`, {
        method: 'GET',
        headers: this.getHeaders(effectiveToken),
        credentials: 'include',
      });
      if (resp.status === 404) {
        await fetch(`${clean}/api/session`, {
          method: 'POST',
          headers: this.getHeaders(effectiveToken),
          body: '{}',
          credentials: 'include',
        });
      }
    } catch {
      // Proceed even if session endpoint is optional
    }
  }

  async checkHealth(baseUrl?: string, token?: string): Promise<{ ok: boolean; message: string }> {
    const clean = this.cleanUrl(baseUrl || this.getSavedServerUrl());
    const effectiveToken = token !== undefined ? token : this.getSavedToken();
    try {
      await this.ensureSession(clean, effectiveToken);
      const resp = await fetch(`${clean}/api/health`, {
        method: 'GET',
        headers: this.getHeaders(effectiveToken),
        credentials: 'include',
      });
      if (!resp.ok) {
        return { ok: false, message: `Health check HTTP ${resp.status}` };
      }
      const data = await resp.json();
      if (!data.render && data.render !== undefined) {
        return { ok: false, message: 'Server is online but render workers are disabled.' };
      }
      return { ok: true, message: `Connected (Workers: ${data.workers ?? 1})` };
    } catch (err) {
      return { ok: false, message: (err as Error).message || 'Connection failed' };
    }
  }

  async listJobs(baseUrl?: string, token?: string): Promise<CloudJobSummary[]> {
    const clean = this.cleanUrl(baseUrl || this.getSavedServerUrl());
    const effectiveToken = token !== undefined ? token : this.getSavedToken();
    await this.ensureSession(clean, effectiveToken);
    const resp = await fetch(`${clean}/api/render/jobs`, {
      method: 'GET',
      headers: this.getHeaders(effectiveToken),
      credentials: 'include',
    });
    if (!resp.ok) {
      throw new Error(`List jobs failed: HTTP ${resp.status}`);
    }
    const data = await resp.json();
    const arr = Array.isArray(data) ? data : data.jobs || [];
    return arr.map((item: Record<string, unknown>) => this.parseJobSummary(item));
  }

  async pollJob(baseUrl: string, token: string, jobId: string): Promise<CloudJobSummary> {
    const clean = this.cleanUrl(baseUrl);
    const resp = await fetch(`${clean}/api/render/jobs/${jobId}`, {
      method: 'GET',
      headers: this.getHeaders(token),
      credentials: 'include',
    });
    if (!resp.ok) {
      throw new Error(`Poll job failed: HTTP ${resp.status}`);
    }
    const data = await resp.json();
    return this.parseJobSummary(data, jobId);
  }

  async retryJob(baseUrl: string, token: string, jobId: string): Promise<void> {
    const clean = this.cleanUrl(baseUrl);
    await this.ensureSession(clean, token);
    const resp = await fetch(`${clean}/api/render/jobs/${jobId}/retry`, {
      method: 'POST',
      headers: this.getHeaders(token),
      body: '{}',
      credentials: 'include',
    });
    if (!resp.ok) {
      throw new Error(`Retry failed: HTTP ${resp.status}`);
    }
  }

  async deleteJob(baseUrl: string, token: string, jobId: string): Promise<void> {
    const clean = this.cleanUrl(baseUrl);
    await this.ensureSession(clean, token);
    const resp = await fetch(`${clean}/api/render/jobs/${jobId}`, {
      method: 'DELETE',
      headers: this.getHeaders(token),
      credentials: 'include',
    });
    if (!resp.ok && resp.status !== 404) {
      throw new Error(`Delete failed: HTTP ${resp.status}`);
    }
  }

  async downloadResultMp4(baseUrl: string, token: string, jobId: string): Promise<Blob> {
    const clean = this.cleanUrl(baseUrl);
    await this.ensureSession(clean, token);
    const resp = await fetch(`${clean}/api/render/jobs/${jobId}/result`, {
      method: 'GET',
      headers: this.getHeaders(token, false),
      credentials: 'include',
    });
    if (!resp.ok) {
      throw new Error(`Download failed: HTTP ${resp.status}`);
    }
    return await resp.blob();
  }

  private async sha256Hex(blob: Blob): Promise<string> {
    const buf = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  }

  private async resolveImageBlob(
    img: ImageAsset,
    idx: number,
    width: number,
    height: number
  ): Promise<Blob> {
    const stored = await mediaBlobStore.getBlob(img.id);
    if (stored) return stored;
    if (img.file) return img.file;
    if (img.dataUrl) {
      const res = await fetch(img.dataUrl);
      return await res.blob();
    }
    if (img.objectUrl) {
      const res = await fetch(img.objectUrl);
      return await res.blob();
    }

    // Rasterize sample slide to PNG
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawSampleSlideCard(ctx, width, height, img.sampleIndex ?? idx, img.name, 1);
    }
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode sample slide'))),
        'image/png'
      );
    });
  }

  private encodePcmToWavBlob(pcm: PcmBuffer): Blob {
    const numSamples = pcm.left.length;
    const buffer = new ArrayBuffer(44 + numSamples * 4);
    const view = new DataView(buffer);
    const writeString = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeString(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 4, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 2, true);
    view.setUint32(24, pcm.sampleRate, true);
    view.setUint32(28, pcm.sampleRate * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, numSamples * 4, true);
    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const l = Math.max(-1, Math.min(1, pcm.left[i]));
      const r = Math.max(-1, Math.min(1, pcm.right[i]));
      view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
      view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
      offset += 4;
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  private async lookupExistingAssets(
    cleanUrl: string,
    token: string,
    hashes: string[]
  ): Promise<Set<string>> {
    if (hashes.length === 0) return new Set();
    try {
      const resp = await fetch(`${cleanUrl}/api/assets/lookup`, {
        method: 'POST',
        headers: this.getHeaders(token),
        body: JSON.stringify({ hashes }),
        credentials: 'include',
      });
      if (!resp.ok) return new Set();
      const data = await resp.json();
      return new Set<string>(Array.isArray(data.existing) ? data.existing : []);
    } catch {
      return new Set();
    }
  }

  private async uploadAsset(cleanUrl: string, token: string, hash: string, blob: Blob): Promise<void> {
    const resp = await fetch(`${cleanUrl}/api/assets/${hash}`, {
      method: 'PUT',
      headers: {
        ...this.getHeaders(token, false),
        'Content-Type': 'application/octet-stream',
      },
      body: blob,
      credentials: 'include',
    });
    if (!resp.ok) {
      throw new Error(`Asset upload HTTP ${resp.status}`);
    }
  }

  async submitCloudRenderJob(
    baseUrl: string,
    token: string,
    projectTitle: string,
    width: number,
    height: number,
    fps: number,
    masterClockMs: number,
    style: ProjectStyle,
    snapshot: TimelineSnapshot,
    images: ImageAsset[],
    voiceAsset: AudioAsset | null | undefined,
    musicAsset: AudioAsset | null | undefined,
    onProgress: (pct: number, message: string) => void
  ): Promise<string> {
    const clean = this.cleanUrl(baseUrl);
    onProgress(3, 'Establishing cloud session...');
    await this.ensureSession(clean, token);

    const imagesById = new Map(images.map((i) => [i.id, i]));
    const assetRefs: Record<string, string> = {};
    const blobsByHash = new Map<string, { name: string; blob: Blob }>();

    const distinctImgIds = Array.from(new Set(snapshot.videoClips.map((c) => c.imgId)));
    for (let i = 0; i < distinctImgIds.length; i++) {
      const imgId = distinctImgIds[i];
      const img = imagesById.get(imgId);
      if (!img) continue;
      if (i % 20 === 0) {
        onProgress(5 + Math.round((i / Math.max(1, distinctImgIds.length)) * 15), `Hashing image ${i + 1}/${distinctImgIds.length}...`);
      }
      const blob = await this.resolveImageBlob(img, i, width, height);
      const hash = img.sha256 || (await this.sha256Hex(blob));
      assetRefs[`img_${imgId}`] = hash;
      blobsByHash.set(hash, { name: img.name, blob });
    }

    if (voiceAsset) {
      const vBlob = await mediaBlobStore.getBlob(voiceAsset.id);
      if (vBlob) {
        const hash = await this.sha256Hex(vBlob);
        assetRefs['voice'] = hash;
        blobsByHash.set(hash, { name: voiceAsset.name, blob: vBlob });
      }
    }

    if (musicAsset) {
      let mBlob = await mediaBlobStore.getBlob(musicAsset.id);
      if (!mBlob && musicAsset.builtInMusicId) {
        const pcm = synthesizeBuiltInMusic(musicAsset.builtInMusicId, 16);
        mBlob = this.encodePcmToWavBlob(pcm);
      }
      if (mBlob) {
        const hash = await this.sha256Hex(mBlob);
        assetRefs['music'] = hash;
        blobsByHash.set(hash, { name: musicAsset.name, blob: mBlob });
      }
    }

    onProgress(24, 'Checking cached assets on server...');
    const allHashes = Array.from(blobsByHash.keys());
    const existing = await this.lookupExistingAssets(clean, token, allHashes);
    const missing = Array.from(blobsByHash.entries()).filter(([h]) => !existing.has(h));

    for (let i = 0; i < missing.length; i++) {
      const [hash, item] = missing[i];
      const pct = 28 + Math.round((i / Math.max(1, missing.length)) * 48);
      onProgress(pct, `Uploading media ${i + 1}/${missing.length} (${item.name})...`);
      await this.uploadAsset(clean, token, hash, item.blob);
    }

    onProgress(80, 'Creating render job...');
    const createResp = await fetch(`${clean}/api/render/jobs`, {
      method: 'POST',
      headers: this.getHeaders(token),
      body: '{}',
      credentials: 'include',
    });

    if (!createResp.ok) {
      const err = await createResp.text();
      throw new Error(`Create job HTTP ${createResp.status}: ${err}`);
    }
    const createData = await createResp.json();
    const jobId = createData.id;
    if (!jobId) throw new Error('Server did not return job ID');

    onProgress(86, 'Uploading render specification...');
    const frameCount = computeFrameCount(masterClockMs, fps);
    const subStyle = style.subtitleStyle;
    const subFontPx = Math.max(
      14,
      Math.min(height * 0.14, Math.round(height * (subStyle.fontSizePct / 100)))
    );

    const spec = {
      width,
      height,
      fps,
      masterClockMs,
      frameCount,
      projectTitle: projectTitle || 'Untitled Documentary',
      motion: style.motion,
      fill: style.fill,
      showSubs: style.subs && !snapshot.mutes.subtitles,
      subtitleStyle: {
        fontFamily: subStyle.fontFamily,
        fontSize: subFontPx,
        fontWeight: subStyle.fontWeight.toString(),
        color: subStyle.textColor,
        highlightColor: subStyle.highlightColor,
        outlineColor: subStyle.outlineColor,
        outlineWidth: subStyle.outlineWidth,
        shadowColor: '#000000',
        shadowBlur: subStyle.shadowBlur,
        backgroundColor: subStyle.boxColor,
        backgroundOpacity: subStyle.boxEnabled ? subStyle.boxOpacity : 0,
        backgroundRadius: subStyle.boxRadius,
        position: subStyle.position,
        animation: subStyle.animation,
        wordHighlight: subStyle.wordHighlightMode,
      },
      mutes: snapshot.mutes,
      ducking: style.ducking,
      cues: snapshot.cues,
      voiceClips: snapshot.voiceClips,
      musicClips: snapshot.musicClips,
      sfxClips: snapshot.sfxClips,
      motionClips: snapshot.mutes.graphics ? [] : snapshot.motionClips,
      clips: snapshot.videoClips.map((vc) => ({
        id: vc.id,
        tMs: vc.startMs,
        endMs: vc.endMs,
        imgFile: `img_${vc.imgId}`,
        in: vc.in,
        out: vc.out,
        cameraMode: vc.cameraMode,
        cameraKeyframes: vc.cameraKeyframes,
        cameraShake: vc.cameraShake,
        adjustments: vc.adjustments,
      })),
      assetRefs,
    };

    const specResp = await fetch(`${clean}/api/render/jobs/${jobId}/spec`, {
      method: 'PUT',
      headers: this.getHeaders(token),
      body: JSON.stringify(spec),
      credentials: 'include',
    });

    if (!specResp.ok) {
      throw new Error(`Upload spec failed: HTTP ${specResp.status}`);
    }

    onProgress(94, 'Starting render workers...');
    const startResp = await fetch(`${clean}/api/render/jobs/${jobId}/start`, {
      method: 'POST',
      headers: this.getHeaders(token),
      body: '{}',
      credentials: 'include',
    });

    if (!startResp.ok) {
      throw new Error(`Start render failed: HTTP ${startResp.status}`);
    }

    onProgress(100, 'Cloud job queued on server.');
    return jobId;
  }

  private parseJobSummary(obj: Record<string, unknown>, fallbackId = ''): CloudJobSummary {
    const rawState = (obj.state as string) || (obj.status as string) || 'queued';
    const status = this.normalizeStatus(rawState);
    const rawProgress = typeof obj.progress === 'number' ? obj.progress : 0;
    const progressPct = rawProgress <= 1.0 ? Math.round(rawProgress * 100) : Math.round(rawProgress);

    return {
      id: (obj.id as string) || fallbackId,
      status,
      progress: status === 'done' ? 100 : Math.max(1, Math.min(99, progressPct)),
      message: (obj.message as string) || (obj.error as string) || '',
      projectTitle: (obj.title as string) || (obj.projectTitle as string) || 'Documentary',
      width: (obj.width as number) || 1280,
      height: (obj.height as number) || 720,
      fps: (obj.fps as number) || 30,
      durationMs: (obj.durationMs as number) || 0,
      size: (obj.size as number) || 0,
      createdAt: (obj.createdAt as number) || 0,
      completedAt: (obj.completedAt as number) || 0,
      etaSeconds: typeof obj.etaSeconds === 'number' ? Math.round(obj.etaSeconds) : null,
    };
  }

  private normalizeStatus(raw: string): string {
    const l = (raw || '').toLowerCase();
    if (l === 'uploading') return 'uploading';
    if (l === 'processing' || l === 'rendering') return 'rendering';
    if (l === 'completed' || l === 'done') return 'done';
    if (l === 'failed' || l === 'error') return 'failed';
    if (l === 'cancelled' || l === 'canceled') return 'cancelled';
    return 'queued';
  }

  private toArrayBufferFloat32(src: Float32Array): Float32Array<ArrayBuffer> {
    const copy = new Float32Array(new ArrayBuffer(src.length * 4));
    copy.set(src);
    return copy;
  }

  // Real on-device local render using MediaRecorder
  async renderLocalVideo(
    width: number,
    height: number,
    fps: number,
    masterClockMs: number,
    style: ProjectStyle,
    snapshot: TimelineSnapshot,
    images: ImageAsset[],
    imageElementProvider: (img: ImageAsset) => HTMLImageElement | HTMLCanvasElement | null,
    voicePcm: PcmBuffer | null,
    musicPcm: PcmBuffer | null,
    sfxMap: Record<string, PcmBuffer>,
    onProgress: (pct: number, message: string) => void,
    isCancelled?: () => boolean
  ): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not get 2D canvas context');

    onProgress(5, 'Preparing audio mix...');
    const mixed = mixMasterPcm(
      masterClockMs,
      voicePcm,
      musicPcm,
      snapshot.voiceClips,
      snapshot.musicClips,
      snapshot.sfxClips,
      snapshot.cues,
      sfxMap,
      snapshot.mutes,
      style.ducking
    );

    const audioCtx = getAudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    const audioBuf = audioCtx.createBuffer(2, mixed.left.length, mixed.sampleRate);
    audioBuf.copyToChannel(this.toArrayBufferFloat32(mixed.left), 0);
    audioBuf.copyToChannel(this.toArrayBufferFloat32(mixed.right), 1);
    const audioSource = audioCtx.createBufferSource();
    audioSource.buffer = audioBuf;
    audioSource.connect(dest);

    const canvasStream = canvas.captureStream(fps);
    const combinedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);

    const mimeType = MediaRecorder.isTypeSupported('video/mp4')
      ? 'video/mp4'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm';

    const recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: 6_000_000,
    });

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const imagesById = new Map(images.map((i) => [i.id, i]));
    const totalFrames = Math.max(1, Math.round((masterClockMs * fps) / 1000));
    const dt = 1000 / fps;

    return new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        try {
          audioSource.stop();
        } catch {
          // Ignored
        }
        resolve(new Blob(chunks, { type: mimeType }));
      };
      recorder.onerror = (e) => reject(e);

      recorder.start();
      audioSource.start();

      let currentFrame = 0;

      const renderStep = () => {
        if (isCancelled?.()) {
          recorder.stop();
          reject(new Error('Export cancelled'));
          return;
        }
        if (currentFrame >= totalFrames) {
          onProgress(98, 'Finalizing video container...');
          recorder.stop();
          return;
        }

        const tMs = Math.round(currentFrame * dt);
        drawCanvasFrame(
          ctx,
          width,
          height,
          tMs,
          snapshot.videoClips,
          imagesById,
          imageElementProvider,
          snapshot.mutes.graphics ? [] : snapshot.motionClips,
          snapshot.cues,
          style.motion,
          style.fill,
          style.subs && !snapshot.mutes.subtitles,
          style.subtitleStyle
        );

        currentFrame++;
        const pct = Math.round((currentFrame / totalFrames) * 95);
        if (currentFrame % 5 === 0 || currentFrame === totalFrames) {
          onProgress(pct, `Rendering frame ${currentFrame}/${totalFrames} (${pct}%)...`);
        }

        setTimeout(renderStep, 1000 / fps);
      };

      renderStep();
    });
  }
}

export const cloudRenderClient = new CloudRenderClient();
