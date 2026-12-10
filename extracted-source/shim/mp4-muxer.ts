// Minimal MP4 writer (H.264 + AAC) with the same API surface the app uses from mp4-muxer.
type Cfg = { target: ArrayBufferTarget; video: { width: number; height: number; frameRate?: number }; audio?: { numberOfChannels: number; sampleRate: number } };
export class ArrayBufferTarget { buffer: ArrayBuffer = new ArrayBuffer(0); }
type S = { data: Uint8Array; dts: number; dur: number; key: boolean };
const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const u8 = (...n: number[]) => new Uint8Array(n);
const u16 = (v: number) => u8((v >> 8) & 255, v & 255);
const u32 = (v: number) => u8((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
const box = (t: string, ...c: Uint8Array[]) => { const b = cat(...c); return cat(u32(8 + b.length), enc(t), b); };
const full = (t: string, ver: number, flags: number, ...c: Uint8Array[]) => box(t, u8(ver, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255), ...c);
const zeros = (n: number) => new Uint8Array(n);
const MATRIX = cat(u32(0x10000), zeros(12), u32(0x10000), zeros(12), u32(0x40000000));

export class Muxer {
  private v: S[] = []; private a: S[] = [];
  private vDesc: Uint8Array | null = null; private aDesc: Uint8Array | null = null;
  private vFirst = -1; private aFirst = -1; private vLast = 0; private aLast = 0;
  constructor(private cfg: Cfg & Record<string, unknown>) {}
  addVideoChunk(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) {
    const d = meta?.decoderConfig?.description; if (d && !this.vDesc) this.vDesc = new Uint8Array(d as ArrayBuffer).slice();
    const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
    if (this.vFirst < 0) this.vFirst = chunk.timestamp;
    this.v.push({ data, dts: Math.round(((chunk.timestamp - this.vFirst) * 90000) / 1e6), dur: 0, key: chunk.type === 'key' });
    this.vLast = chunk.duration ?? 0;
  }
  addAudioChunk(chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) {
    const d = meta?.decoderConfig?.description; if (d && !this.aDesc) this.aDesc = new Uint8Array(d as ArrayBuffer).slice();
    const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
    const sr = this.cfg.audio!.sampleRate;
    if (this.aFirst < 0) this.aFirst = chunk.timestamp;
    this.a.push({ data, dts: Math.round(((chunk.timestamp - this.aFirst) * sr) / 1e6), dur: 0, key: true });
    this.aLast = chunk.duration ? Math.round((chunk.duration * sr) / 1e6) : 1024;
  }
  private fix(s: S[], last: number) { s.forEach((x, i) => { x.dur = i + 1 < s.length ? s[i + 1].dts - x.dts : last; }); }
  finalize() {
    const fps = this.cfg.video.frameRate || 30, sr = this.cfg.audio?.sampleRate || 48000;
    if (!this.v.length) throw new Error('No video frames were encoded.');
    if (!this.vDesc) throw new Error('The encoder did not provide H.264 setup data.');
    this.fix(this.v, this.vLast ? Math.round((this.vLast * 90000) / 1e6) : Math.round(90000 / fps));
    const hasAudio = this.a.length > 0 && !!this.aDesc; if (hasAudio) this.fix(this.a, this.aLast);
    // interleave in one-second chunks
    type Ch = { track: 0 | 1; first: number; count: number };
    const chunks: Ch[] = []; const vPer = Math.max(1, Math.round(fps)), aPer = Math.max(1, Math.round(sr / 1024));
    for (let i = 0, j = 0; i < this.v.length || (hasAudio && j < this.a.length); i += vPer, j += aPer) {
      if (i < this.v.length) chunks.push({ track: 0, first: i, count: Math.min(vPer, this.v.length - i) });
      if (hasAudio && j < this.a.length) chunks.push({ track: 1, first: j, count: Math.min(aPer, this.a.length - j) });
    }
    const ftyp = box('ftyp', enc('isom'), u32(512), enc('isomiso2avc1mp41'));
    const build = (mdatStart: number) => {
      const offs: number[][] = [[], []]; let pos = mdatStart;
      for (const c of chunks) { offs[c.track].push(pos); const arr = c.track ? this.a : this.v; for (let k = 0; k < c.count; k++) pos += arr[c.first + k].data.length; }
      const vDurMs = Math.round(((this.v.at(-1)!.dts + this.v.at(-1)!.dur) * 1000) / 90000);
      const aDurMs = hasAudio ? Math.round(((this.a.at(-1)!.dts + this.a.at(-1)!.dur) * 1000) / sr) : 0;
      const trak = (id: number, s: S[], ts: number, durMs: number, kind: 'vide' | 'soun', stsd: Uint8Array, track: 0 | 1) => {
        const dur = s.reduce((n, x) => n + x.dur, 0);
        const per = chunks.filter((c) => c.track === track);
        const stsc: number[] = []; let prev = -1; per.forEach((c, i) => { if (c.count !== prev) { stsc.push(i + 1, c.count, 1); prev = c.count; } });
        const runs: number[] = []; s.forEach((x) => { if (runs.length && runs[runs.length - 1] === x.dur) runs[runs.length - 2]++; else runs.push(1, x.dur); });
        const stbl = box('stbl', stsd,
          full('stts', 0, 0, u32(runs.length / 2), ...runs.map(u32)),
          ...(kind === 'vide' ? [full('stss', 0, 0, u32(s.filter((x) => x.key).length), ...s.map((x, i) => (x.key ? u32(i + 1) : null)).filter(Boolean) as Uint8Array[])] : []),
          full('stsc', 0, 0, u32(stsc.length / 3), ...stsc.map(u32)),
          full('stsz', 0, 0, u32(0), u32(s.length), ...s.map((x) => u32(x.data.length))),
          full('stco', 0, 0, u32(offs[track].length), ...offs[track].map(u32)));
        const v = this.cfg.video;
        return box('trak',
          full('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(durMs), zeros(8), u16(0), u16(0), u16(kind === 'soun' ? 0x100 : 0), u16(0), MATRIX, u32(kind === 'vide' ? v.width << 16 : 0), u32(kind === 'vide' ? v.height << 16 : 0)),
          box('mdia', full('mdhd', 0, 0, u32(0), u32(0), u32(ts), u32(dur), u16(0x55c4), u16(0)),
            full('hdlr', 0, 0, u32(0), enc(kind), zeros(12), enc(kind === 'vide' ? 'VideoHandler\0' : 'SoundHandler\0')),
            box('minf', kind === 'vide' ? full('vmhd', 0, 1, zeros(8)) : full('smhd', 0, 0, zeros(4)),
              box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stbl)));
      };
      const v = this.cfg.video;
      const avc1 = box('avc1', zeros(6), u16(1), zeros(16), u16(v.width), u16(v.height), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(0x18), u16(0xffff), box('avcC', this.vDesc!));
      const stsdV = full('stsd', 0, 0, u32(1), avc1);
      const parts = [trak(1, this.v, 90000, vDurMs, 'vide', stsdV, 0)];
      if (hasAudio) {
        const asc = this.aDesc!, ch = this.cfg.audio!.numberOfChannels;
        const esds = full('esds', 0, 0, u8(3, 23 + asc.length, 0, 2, 0), u8(4, 15 + asc.length, 0x40, 0x15, 0, 0, 0), u32(192000), u32(192000), u8(5, asc.length), asc, u8(6, 1, 2));
        const mp4a = box('mp4a', zeros(6), u16(1), zeros(8), u16(ch), u16(16), u16(0), u16(0), u32(sr << 16), esds);
        parts.push(trak(2, this.a, sr, aDurMs, 'soun', full('stsd', 0, 0, u32(1), mp4a), 1));
      }
      const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(Math.max(vDurMs, aDurMs)), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(hasAudio ? 3 : 2));
      return box('moov', mvhd, ...parts);
    };
    const moovLen = build(0).length;
    const mdatStart = ftyp.length + moovLen + 8;
    const moov = build(mdatStart);
    let total = 0; for (const c of chunks) { const arr = c.track ? this.a : this.v; for (let k = 0; k < c.count; k++) total += arr[c.first + k].data.length; }
    const out = new Uint8Array(ftyp.length + moov.length + 8 + total); let p = 0;
    out.set(ftyp, p); p += ftyp.length; out.set(moov, p); p += moov.length; out.set(u32(8 + total), p); out.set(enc('mdat'), p + 4); p += 8;
    for (const c of chunks) { const arr = c.track ? this.a : this.v; for (let k = 0; k < c.count; k++) { out.set(arr[c.first + k].data, p); p += arr[c.first + k].data.length; } }
    this.cfg.target.buffer = out.buffer;
  }
}
